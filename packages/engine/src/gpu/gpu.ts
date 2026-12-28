import type { Mat3 } from '../types/common.ts'

/** A 2D array of f32 in a storage buffer, row by row. channels 1: array<f32>; channels 4: array<vec4f> (one component per lane or RGBA). */
export interface Field {
  readonly buffer: GPUBuffer
  readonly width: number
  readonly height: number
  readonly channels: 1 | 4
}

export type UniformEntry =
  | ['f32' | 'u32' | 'i32', number]
  | ['vec2f' | 'vec3f' | 'vec4f' | 'vec2u' | 'vec4u' | 'vec2i' | 'vec4i', ArrayLike<number>]
  | ['mat3x3f', Mat3]

const SIZES: Record<string, [align: number, words: number]> = {
  f32: [1, 1], u32: [1, 1], i32: [1, 1], vec2f: [2, 2], vec2u: [2, 2], vec2i: [2, 2], vec3f: [4, 3], vec4f: [4, 4], vec4u: [4, 4], vec4i: [4, 4], mat3x3f: [4, 12],
}

/** Lay out values like a WGSL uniform struct with the same member order. mat3x3f takes a row-major matrix. */
export function packUniform(entries: UniformEntry[]): ArrayBuffer {
  let at = 0
  const offsets = entries.map(([type]) => {
    const [align, words] = SIZES[type]
    at = Math.ceil(at / align) * align
    const o = at
    at += words
    return o
  })
  const buffer = new ArrayBuffer(Math.max(16, Math.ceil(at / 4) * 16))
  const f = new Float32Array(buffer)
  const u = new Uint32Array(buffer)
  const s = new Int32Array(buffer)
  entries.forEach(([type, value], i) => {
    const o = offsets[i]
    if (type === 'mat3x3f') {
      const m = value as Mat3
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) f[o + c * 4 + r] = m[r * 3 + c]
      return
    }
    const view = type.endsWith('u') || type === 'u32' ? u : type.endsWith('i') || type === 'i32' ? s : f
    if (typeof value === 'number') view[o] = value
    else for (let k = 0; k < SIZES[type][1]; k++) view[o + k] = (value as ArrayLike<number>)[k]
  })
  return buffer
}

/** The graphics processor refused an allocation or a command. Whatever was computed since is not to be used. */
export class GpuError extends Error {
  constructor(failure: GPUError) {
    super(failure.constructor.name === 'GPUOutOfMemoryError' ? `Not enough memory: ${failure.message}` : failure.message)
  }
}

/**
 * Released fields are kept for reuse up to this much memory. Sizes follow the window and the zoom, so most of them are never
 * asked for again; this is enough to drag a slider without allocating, and little enough for a phone.
 */
export const IDLE_BYTES = 256 * 2 ** 20

/**
 * Thin helper around a GPUDevice: cached pipelines, pooled fields, constants uploaded once.
 * Works in browsers (window or worker) and in Node (Dawn).
 */
export class Gpu {
  readonly device: GPUDevice
  private pipelines = new Map<string, GPUComputePipeline>()
  private pool = new Map<number, GPUBuffer[]>()
  /** What is in the pool, longest unused first. */
  private idle = new Set<GPUBuffer>()
  private idleBytes = 0
  private constants = new WeakMap<object, GPUBuffer>()
  private garbage: GPUBuffer[] = []
  /** WebGPU reports a failed allocation or command on the side: the work goes on and its results are all zeros. */
  private failure: GPUError | undefined
  private latest: GPUError | undefined
  /** How many there were. Sessions share this object: the read that is told of a failure may not be the one it spoiled. */
  failures = 0

  constructor(device: GPUDevice) {
    this.device = device
    device.addEventListener?.('uncapturederror', event => {
      this.failures++
      this.latest = (event as GPUUncapturedErrorEvent).error
      this.failure ??= this.latest
    })
  }

  /** Uninitialised field from the pool. Give it back with `release` once its last reader is encoded. */
  field(width: number, height: number, channels: 1 | 4 = 4): Field {
    const size = Math.max(16, width * height * channels * 4)
    let buffer = this.pool.get(size)?.pop()
    if (buffer) this.forget(buffer)
    else buffer = this.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
    return { buffer, width, height, channels }
  }

  release(...fields: (Field | undefined | null)[]): void {
    for (const f of fields) {
      if (!f || this.idle.has(f.buffer)) continue
      const size = f.buffer.size
      const list = this.pool.get(size) ?? []
      list.push(f.buffer)
      this.pool.set(size, list)
      this.idle.add(f.buffer)
      this.idleBytes += size
    }
  }

  /** New field with the given data (never from the pool, safe while an encoder is open). */
  upload(data: Float32Array, width: number, height: number, channels: 1 | 4 = 4): Field {
    if (data.length !== width * height * channels) throw new Error(`upload: ${data.length} values for ${width}×${height}×${channels}`)
    return { buffer: this.create(data, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST), width, height, channels }
  }

  /** Read-only storage buffer for a typed array. Uploaded once per array object: do not change the array afterwards. */
  constant(data: Float32Array | Uint32Array | Int32Array): GPUBuffer {
    let b = this.constants.get(data)
    if (!b) this.constants.set(data, (b = this.create(data, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)))
    return b
  }

  /** Uniform buffer for one submit; destroyed by `submit`. */
  uniform(entries: UniformEntry[]): GPUBuffer {
    const b = this.create(new Uint8Array(packUniform(entries)), GPUBufferUsage.UNIFORM)
    this.garbage.push(b)
    return b
  }

  /** Storage buffer for one submit; destroyed by `submit`. */
  temporary(data: Float32Array | Uint32Array | Uint16Array): GPUBuffer {
    const b = this.create(data, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)
    this.garbage.push(b)
    return b
  }

  pipeline(code: string, entryPoint = 'main'): GPUComputePipeline {
    const key = entryPoint + '\n' + code
    let p = this.pipelines.get(key)
    if (!p) {
      const module = this.device.createShaderModule({ code })
      this.pipelines.set(key, (p = this.device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint } })))
    }
    return p
  }

  /**
   * One compute pass. Bindings go to @group(0) @binding(0..n) in order; the shader must use every one of them
   * (automatic layouts drop unused bindings). At most 8 storage buffers.
   */
  compute(encoder: GPUCommandEncoder, code: string, bindings: (GPUBuffer | Field)[], workgroups: [number, number?, number?], entryPoint = 'main'): void {
    const pipeline = this.pipeline(code, entryPoint)
    const group = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: bindings.map((b, binding) => ({ binding, resource: { buffer: 'channels' in b ? b.buffer : b } })),
    })
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(workgroups[0], workgroups[1] ?? 1, workgroups[2] ?? 1)
    pass.end()
  }

  encoder(): GPUCommandEncoder {
    return this.device.createCommandEncoder()
  }

  submit(encoder: GPUCommandEncoder): void {
    this.device.queue.submit([encoder.finish()])
    const old = this.garbage
    this.garbage = []
    // Destroying after submit is allowed: the queue keeps the memory until the work is done.
    for (const b of old) b.destroy()
    // Only now: a field may be released while the commands that use it are still being recorded.
    for (const b of this.idle) {
      if (this.idleBytes <= IDLE_BYTES) break
      const list = this.pool.get(b.size)!
      list.splice(list.indexOf(b), 1)
      if (!list.length) this.pool.delete(b.size)
      this.forget(b)
      b.destroy()
    }
  }

  async read(field: Field): Promise<Float32Array> {
    return new Float32Array(await this.readBuffer(field.buffer, field.width * field.height * field.channels * 4))
  }

  async readBuffer(source: GPUBuffer, size = source.size): Promise<ArrayBuffer> {
    const staging = this.device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    const e = this.encoder()
    e.copyBufferToBuffer(source, 0, staging, 0, size)
    this.device.queue.submit([e.finish()])
    try {
      await staging.mapAsync(GPUMapMode.READ).catch(error => {
        this.check()
        throw error
      })
      this.check()
      return staging.getMappedRange().slice(0)
    } finally {
      // Also after a failure: a large picture's staging buffer is memory a phone is short of.
      staging.destroy()
    }
  }

  /** Throw what went wrong since the last check, instead of handing out a black picture. */
  private check(): void {
    const { failure } = this
    if (!failure) return
    this.failure = undefined
    // Buffers made meanwhile may not exist: upload constants and fields again.
    this.constants = new WeakMap()
    this.trim()
    throw new GpuError(failure)
  }

  /** Throws if anything failed since `failures` was this, whoever has been told of it already. */
  soundSince(failures: number): void {
    if (this.failures !== failures) throw new GpuError(this.latest!)
  }

  /** Destroy pooled memory, e.g. when the app goes to the background. */
  trim(): void {
    for (const b of this.idle) b.destroy()
    this.pool.clear()
    this.idle.clear()
    this.idleBytes = 0
  }

  private forget(buffer: GPUBuffer): void {
    this.idle.delete(buffer)
    this.idleBytes -= buffer.size
  }

  private create(data: ArrayBufferView, usage: GPUBufferUsageFlags): GPUBuffer {
    const buffer = this.device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage, mappedAtCreation: true })
    new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    buffer.unmap()
    return buffer
  }
}

/** Ask for the device with the largest buffers the adapter offers. */
export async function requestGpu(gpu: GPU | undefined = globalThis.navigator?.gpu): Promise<Gpu> {
  if (!gpu) throw new Error('WebGPU is not available in this browser')
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new Error('No WebGPU adapter found')
  const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits
  return new Gpu(await adapter.requestDevice({ requiredLimits: { maxBufferSize, maxStorageBufferBindingSize } }))
}
