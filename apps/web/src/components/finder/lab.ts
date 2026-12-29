/** CIELAB (D65) of 8 bit sRGB. */
export function labOf(r: number, g: number, b: number): [number, number, number] {
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const [R, G, B] = [linear(r), linear(g), linear(b)]
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047), y = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B)
  return [116 * y - 16, 500 * (x - y), 200 * (y - f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883))]
}
