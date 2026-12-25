/** Reader for Radiance RGBE pictures (.hdr), the format of the Poly Haven panoramas used for the sample scenes. */

export interface LinearImage {
  width: number
  height: number
  /** Linear RGB, interleaved, row by row from the top. */
  data: Float32Array
}

export function readRadiance(bytes: Uint8Array): LinearImage {
  let pos = 0
  const line = (): string => {
    const end = bytes.indexOf(10, pos)
    if (end < 0) throw new Error('radiance: unexpected end of header')
    const text = String.fromCharCode(...bytes.subarray(pos, end))
    pos = end + 1
    return text
  }
  if (!line().startsWith('#?')) throw new Error('radiance: not a Radiance picture')
  let exposure = 1
  for (let l = line(); l !== ''; l = line()) {
    if (l.startsWith('FORMAT=') && l !== 'FORMAT=32-bit_rle_rgbe') throw new Error(`radiance: unsupported ${l}`)
    // Pixel values were multiplied by EXPOSURE (cumulative); divide to get the radiance back.
    if (l.startsWith('EXPOSURE=')) exposure *= Number(l.slice(9))
  }
  const size = /^-Y (\d+) \+X (\d+)$/.exec(line())
  if (!size) throw new Error('radiance: unsupported orientation')
  const height = Number(size[1]), width = Number(size[2])
  const data = new Float32Array(width * height * 3)
  const scan = new Uint8Array(width * 4)
  for (let y = 0; y < height; y++) {
    if (bytes[pos] !== 2 || bytes[pos + 1] !== 2 || ((bytes[pos + 2]! << 8) | bytes[pos + 3]!) !== width) throw new Error('radiance: only run-length coded pictures are supported')
    pos += 4
    // Four planes (R, G, B, exponent), each a sequence of runs and literals.
    for (let c = 0; c < 4; c++) {
      for (let x = 0; x < width; ) {
        let n = bytes[pos++]!
        if (n > 128) {
          n -= 128
          const v = bytes[pos++]!
          while (n--) scan[c * width + x++] = v
        } else {
          if (n === 0 || pos + n > bytes.length) throw new Error('radiance: corrupt scanline')
          while (n--) scan[c * width + x++] = bytes[pos++]!
        }
      }
    }
    for (let x = 0; x < width; x++) {
      const e = scan[3 * width + x]!
      if (!e) continue
      const f = 2 ** (e - 136) / exposure
      const o = (y * width + x) * 3
      data[o] = (scan[x]! + 0.5) * f
      data[o + 1] = (scan[width + x]! + 0.5) * f
      data[o + 2] = (scan[2 * width + x]! + 0.5) * f
    }
  }
  return { width, height, data }
}
