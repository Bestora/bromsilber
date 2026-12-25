// Turns the bytes of an uncompressed or inflated tile into samples: TIFF bit packing and float formats,
// with the predictors of TIFF and DNG.

export interface SampleLayout {
  /** Samples per row (pixels × samples per pixel). */
  rowSamples: number
  rows: number
  bits: number
  float: boolean
  littleEndian: boolean
  /** 1 none, 2 / 34892 / 34893 horizontal difference (×1, ×2, ×4), 3 / 34894 / 34895 the same for floats. */
  predictor: number
  samplesPerPixel: number
}

/** Each row starts on a byte boundary. */
export function rowBytes(layout: SampleLayout): number {
  return Math.ceil((layout.rowSamples * layout.bits) / 8)
}

const PREDICTOR_FACTOR: Record<number, number> = { 1: 0, 2: 1, 3: 1, 34892: 2, 34893: 4, 34894: 2, 34895: 4 }

export function unpack(bytes: Uint8Array, layout: SampleLayout): Uint16Array | Float32Array {
  const { rowSamples, rows, bits, float, littleEndian, predictor } = layout
  const factor = PREDICTOR_FACTOR[predictor]
  const floatPredictor = predictor === 3 || predictor === 34894 || predictor === 34895
  if (factor === undefined || (factor && floatPredictor !== float)) throw new Error(`DNG: predictor ${predictor} is not supported for this data`)
  if (float ? ![16, 24, 32].includes(bits) : !(bits >= 1 && bits <= 16)) throw new Error(`DNG: ${bits} bit ${float ? 'float' : 'integer'} samples`)
  const perRow = rowBytes(layout)
  if (bytes.length < perRow * rows) throw new Error('DNG: tile or strip is too short')
  const stride = factor * layout.samplesPerPixel

  if (float) return unpackFloat(bytes, layout, perRow, stride)

  const out = new Uint16Array(rowSamples * rows)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let y = 0; y < rows; y++) {
    const at = y * perRow
    const row = out.subarray(y * rowSamples, (y + 1) * rowSamples)
    if (bits === 16) for (let x = 0; x < rowSamples; x++) row[x] = view.getUint16(at + 2 * x, littleEndian)
    else if (bits === 8) row.set(bytes.subarray(at, at + rowSamples))
    else {
      // Other depths are a big-endian bit stream, independent of the byte order of the file.
      let buffer = 0
      let count = 0
      for (let x = 0, p = at; x < rowSamples; x++) {
        while (count < bits) {
          buffer = (buffer << 8) | bytes[p++]
          count += 8
        }
        count -= bits
        row[x] = (buffer >>> count) & ((1 << bits) - 1)
      }
    }
    if (stride) for (let x = stride; x < rowSamples; x++) row[x] = (row[x] + row[x - stride]) & ((1 << bits) - 1)
  }
  return out
}

/**
 * With the floating point predictor a row is stored as byte planes (all most significant bytes first) and
 * differenced byte by byte; without it the values are stored in the byte order of the file.
 */
function unpackFloat(bytes: Uint8Array, layout: SampleLayout, perRow: number, stride: number): Float32Array {
  const { rowSamples, rows, bits, littleEndian } = layout
  const size = bits / 8
  const out = new Float32Array(rowSamples * rows)
  const word = new DataView(new ArrayBuffer(4))
  for (let y = 0; y < rows; y++) {
    // A copy, because the differences are summed in place and `bytes` may be the file itself.
    const row = new Uint8Array(bytes.subarray(y * perRow, (y + 1) * perRow))
    if (stride) for (let i = stride; i < row.length; i++) row[i] += row[i - stride]
    for (let x = 0; x < rowSamples; x++) {
      let v = 0
      for (let b = 0; b < size; b++) {
        const byte = stride ? row[b * rowSamples + x] : row[x * size + (littleEndian ? size - 1 - b : b)]
        v = v * 256 + byte
      }
      if (bits === 32) {
        word.setUint32(0, v)
        out[y * rowSamples + x] = word.getFloat32(0)
      } else out[y * rowSamples + x] = bits === 16 ? smallFloat(v, 5, 10) : smallFloat(v, 7, 16)
    }
  }
  return out
}

/** IEEE 754 style half (5 + 10 bits) and the 24 bit format of DNG (7 + 16 bits). */
function smallFloat(v: number, exponentBits: number, mantissaBits: number): number {
  const sign = v >>> (exponentBits + mantissaBits) ? -1 : 1
  const top = (1 << exponentBits) - 1
  const exponent = (v >>> mantissaBits) & top
  const mantissa = v & ((1 << mantissaBits) - 1)
  if (exponent === top) return mantissa ? NaN : sign * Infinity
  const scale = 2 ** ((exponent || 1) - (top >> 1) - mantissaBits)
  return sign * (exponent ? mantissa + (1 << mantissaBits) : mantissa) * scale
}
