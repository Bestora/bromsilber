/** WebGPU in Node: Dawn from the npm package `webgpu`. */
import { requestGpu, type Gpu } from '@bromsilber/engine/gpu/gpu'
import { CliError, EXIT, messageOf } from './io.ts'

export interface NodeGpu {
  gpu: Gpu
  adapter: string
  /** Throws if the device has reported an error since the last call: the pixels of that work cannot be trusted. */
  check(): void
}

/** Dawn crashes when the instance is garbage collected while its device is in use, so it lives as long as the process. */
const instances: unknown[] = []
let shared: Promise<NodeGpu> | undefined

async function open(): Promise<NodeGpu> {
  try {
    const { create, globals } = await import('webgpu')
    Object.assign(globalThis, globals)
    const instance = create([])
    instances.push(instance)
    const gpu = await requestGpu(instance as unknown as GPU)
    let failure: string | undefined
    gpu.device.addEventListener('uncapturederror', e => { failure ??= (e as GPUUncapturedErrorEvent).error.message })
    const info = (await (instance as unknown as GPU).requestAdapter())?.info
    return {
      gpu,
      adapter: info?.description || [info?.vendor, info?.architecture].filter(Boolean).join(' ') || 'unknown adapter',
      check() {
        const message = failure
        failure = undefined
        if (message) throw new CliError(`The graphics device failed: ${message}`)
      },
    }
  } catch (error) {
    throw new CliError(
      `No WebGPU device: ${messageOf(error)}. A graphics driver with Vulkan, Metal or Direct3D 12 is needed (without a GPU: Mesa's lavapipe).`,
      EXIT.noGpu,
    )
  }
}

export const nodeGpu = (): Promise<NodeGpu> => (shared ??= open())
