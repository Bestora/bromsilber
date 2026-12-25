/** Histograms of a field for metering and display. */
import type { MeterStage as Meter } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { groups8 } from '../gpu/wgsl.ts'
import { HISTOGRAM } from './meter.reference.ts'

const BINS_PER_STOP = HISTOGRAM.bins / (HISTOGRAM.log2Max - HISTOGRAM.log2Min)
const BYTES = HISTOGRAM.bins * 4 * 4

const SHADER = /* wgsl */ `
struct Params { width: u32, height: u32, channels: u32 }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> field: array<f32>;
@group(0) @binding(2) var<storage, read_write> counts: array<atomic<u32>, ${HISTOGRAM.bins * 4}>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.width || id.y >= params.height) { return; }
  let first = (id.y * params.width + id.x) * params.channels;
  for (var c = 0u; c < params.channels; c++) {
    let value = field[first + c];
    var bin = 0u;
    // log2 is undefined for 0 and below: those count as darkest.
    if (value > 0.0) { bin = u32(clamp((log2(value) - ${HISTOGRAM.log2Min}.0) * ${BINS_PER_STOP}.0, 0.0, ${HISTOGRAM.bins - 1}.0)); }
    atomicAdd(&counts[bin * 4u + c], 1u);
  }
}
`

export class MeterStage implements Meter {
  private gpu: Gpu

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  /** 256-bin histogram of log2(value) between −12 and +4 per channel, layout [bin·4 + channel]. */
  async histogram(field: Field): Promise<Uint32Array> {
    const { gpu } = this
    const counts = gpu.field(HISTOGRAM.bins, 1, 4)
    const encoder = gpu.encoder()
    encoder.clearBuffer(counts.buffer)
    const params = gpu.uniform([['u32', field.width], ['u32', field.height], ['u32', field.channels]])
    gpu.compute(encoder, SHADER, [params, field, counts], groups8(field.width, field.height))
    gpu.submit(encoder)
    const out = new Uint32Array(await gpu.readBuffer(counts.buffer, BYTES))
    gpu.release(counts)
    return out
  }
}
