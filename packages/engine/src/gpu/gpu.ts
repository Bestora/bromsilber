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

/**
 * Thin helper around a GPUDevice: cached pipelines, pooled fields, constants uploaded once.
 * Works in browsers (window or worker) and in Node (Dawn).
 */
export class Gpu {
  readonly device: GPUDevice
  private pipelines = new Map<string, GPUComputePipeline>()
  private pool = new Map<string, GPUBuffer[]>()
  private constants = new WeakMap<object, GPUBuffer>()
  private garbage: GPUBuffer[] = []

  constructor(device: GPUDevice) {
    this.device = device
  }

  /** Uninitialised field from the pool. Give it back with `release` once its last reader is encoded. */
  field(width: number, height: number, channels: 1 | 4 = 4): Field {
    const size = Math.max(16, width * height * channels * 4)
    const buffer = this.pool.get(String(size))?.pop() ?? this.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
    return { buffer, width, height, channels }
  }

  release(...fields: (Field | undefined | null)[]): void {
    for (const f of fields) {
      if (!f) continue
      const key = String(f.buffer.size)
      const list = this.pool.get(key) ?? []
      if (!list.includes(f.buffer)) list.push(f.buffer)
      this.pool.set(key, list)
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
  }

  async read(field: Field): Promise<Float32Array> {
    return new Float32Array(await this.readBuffer(field.buffer, field.width * field.height * field.channels * 4))
  }

  async readBuffer(source: GPUBuffer, size = source.size): Promise<ArrayBuffer> {
    const staging = this.device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    const e = this.encoder()
    e.copyBufferToBuffer(source, 0, staging, 0, size)
    this.device.queue.submit([e.finish()])
    await staging.mapAsync(GPUMapMode.READ)
    const copy = staging.getMappedRange().slice(0)
    staging.destroy()
    return copy
  }

  /** Destroy pooled memory, e.g. when the app goes to the background. */
  trim(): void {
    for (const list of this.pool.values()) for (const b of list) b.destroy()
    this.pool.clear()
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
