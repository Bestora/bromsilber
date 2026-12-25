/** WGSL snippets shared by all stages. Put them in front of a shader: `${COMMON}${SHADER}`. */
export const COMMON = /* wgsl */ `
const LN10 = 2.302585093;
const TAU = 6.283185307;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn hash2(a: u32, b: u32) -> u32 { return pcg(pcg(0x9e3779b9u ^ a) ^ b); }
fn hash3(a: u32, b: u32, c: u32) -> u32 { return pcg(hash2(a, b) ^ c); }
fn hash4(a: u32, b: u32, c: u32, d: u32) -> u32 { return pcg(hash3(a, b, c) ^ d); }
/** Uniform number in (0, 1), never 0 or 1. */
fn unit(h: u32) -> f32 { return (f32(h >> 9u) + 0.5) / 8388608.0; }
/** Standard normal number from two hashes. */
fn normal(h: u32) -> f32 {
  let r = sqrt(-2.0 * log(unit(h)));
  return r * cos(TAU * unit(pcg(h ^ 0x5bd1e995u)));
}
fn log10f(x: f32) -> f32 { return log(x) / LN10; }
fn log10v(x: vec4f) -> vec4f { return log(x) / LN10; }
fn exp10v(x: vec4f) -> vec4f { return exp(x * LN10); }
`

/** Workgroup count for a field with @workgroup_size(8, 8). */
export const groups8 = (width: number, height: number): [number, number] => [Math.ceil(width / 8), Math.ceil(height / 8)]
