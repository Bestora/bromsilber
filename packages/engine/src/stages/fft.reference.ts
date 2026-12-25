/**
 * CPU reference of FftStage: the discrete Fourier transform written as the plain sum, in double precision.
 * A field is width·height·4 and holds two complex numbers per pixel. Not normalised in either direction.
 */
export function dftReference(data: ArrayLike<number>, width: number, height: number, inverse = false): Float64Array {
  const along = (src: ArrayLike<number>, n: number, lines: number, index: (line: number, k: number) => number) => {
    const out = new Float64Array(width * height * 4)
    const cos = Float64Array.from({ length: n }, (_, k) => Math.cos((2 * Math.PI * k) / n))
    const sin = Float64Array.from({ length: n }, (_, k) => (inverse ? 1 : -1) * Math.sin((2 * Math.PI * k) / n))
    const re = new Float64Array(n)
    const im = new Float64Array(n)
    for (let line = 0; line < lines; line++) {
      for (let pair = 0; pair < 4; pair += 2) {
        for (let x = 0; x < n; x++) {
          re[x] = src[index(line, x) * 4 + pair]
          im[x] = src[index(line, x) * 4 + pair + 1]
        }
        for (let f = 0; f < n; f++) {
          let a = 0, b = 0
          for (let x = 0, k = 0; x < n; x++) {
            a += re[x] * cos[k] - im[x] * sin[k]
            b += re[x] * sin[k] + im[x] * cos[k]
            k += f
            if (k >= n) k -= n
          }
          out[index(line, f) * 4 + pair] = a
          out[index(line, f) * 4 + pair + 1] = b
        }
      }
    }
    return out
  }
  const rows = along(data, width, height, (y, x) => y * width + x)
  return along(rows, height, width, (x, y) => y * width + x)
}
