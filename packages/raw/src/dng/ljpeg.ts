// Lossless JPEG (ITU T.81 process 14, SOF3), the usual DNG compression. One interleaved scan, up to four
// components, 2 to 16 bit, predictors 1 to 7, point transform and restart intervals.

export interface LosslessJpeg {
  width: number
  height: number
  components: number
  precision: number
  /** width · height · components samples, interleaved. */
  samples: Uint16Array
}

interface Huffman {
  /** Indexed by the next `bits` bits of the stream: code length << 8 | magnitude category; 0 = invalid. */
  lookup: Uint16Array
  bits: number
}

const fail = (why: string): never => {
  throw new Error(`lossless JPEG: ${why}`)
}

export function decodeLosslessJpeg(data: Uint8Array, maxSamples = 1 << 28): LosslessJpeg {
  if (data[0] !== 0xff || data[1] !== 0xd8) fail('no SOI marker')
  const tables: (Huffman | undefined)[] = []
  let frame: { precision: number; height: number; width: number; ids: number[] } | undefined
  let restartInterval = 0
  let pos = 2

  while (pos + 4 <= data.length) {
    if (data[pos] !== 0xff) fail('marker expected')
    const marker = data[pos + 1]
    if (marker === 0xff) {
      pos++
      continue
    }
    const length = (data[pos + 2] << 8) | data[pos + 3]
    const body = data.subarray(pos + 4, pos + 2 + length)
    if (length < 2 || body.length !== length - 2) fail('truncated header')
    pos += 2 + length

    if (marker === 0xc3) {
      const count = body[5]
      if (body.length < 6 + count * 3 || count < 1 || count > 4) fail('bad frame header')
      for (let i = 0; i < count; i++) if (body[7 + i * 3] !== 0x11) fail('subsampled components')
      frame = {
        precision: body[0],
        height: (body[1] << 8) | body[2],
        width: (body[3] << 8) | body[4],
        ids: Array.from({ length: count }, (_, i) => body[6 + i * 3]),
      }
    } else if (marker === 0xc4) {
      for (let i = 0; i + 17 <= body.length; ) i = readHuffman(body, i, tables)
    } else if (marker === 0xdd) {
      restartInterval = (body[0] << 8) | body[1]
    } else if (marker === 0xda) {
      if (!frame) return fail('scan before frame header')
      const { precision, width, height, ids } = frame
      const count = body[0]
      if (count !== ids.length || body.length < 4 + 2 * count) fail('only one interleaved scan is supported')
      const huffman = ids.map((id, i) => (body[1 + 2 * i] === id && tables[body[2 + 2 * i] >> 4]) || fail('missing Huffman table'))
      const predictor = body[1 + 2 * count]
      const pointTransform = body[3 + 2 * count] & 15
      if (predictor < 1 || predictor > 7 || precision < 2 || precision > 16 || pointTransform >= precision) fail('unsupported scan')
      const total = width * height * count
      if (!(total > 0 && total <= maxSamples)) fail('bad size')
      // Every sample takes at least one bit; a frame header alone must not get memory and time for millions of them.
      if (total > (data.length - pos) * 8) fail('truncated data')
      const samples = decodeScan(data, pos, { width, height, huffman, predictor, restartInterval, initial: 1 << (precision - pointTransform - 1) })
      if (pointTransform) for (let i = 0; i < samples.length; i++) samples[i] <<= pointTransform
      return { width, height, components: count, precision, samples }
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8 && marker !== 0xcc) {
      fail(`not a lossless Huffman JPEG (SOF${marker - 0xc0})`)
    }
  }
  return fail('no scan')
}

/** Reads one table of a DHT segment into `tables` and returns the position of the next one. */
function readHuffman(body: Uint8Array, at: number, tables: (Huffman | undefined)[]): number {
  const id = body[at] & 15
  const counts = body.subarray(at + 1, at + 17)
  let symbol = at + 17
  let bits = 16
  while (bits > 1 && counts[bits - 1] === 0) bits--
  const lookup = new Uint16Array(1 << bits)
  let code = 0
  for (let length = 1; length <= bits; length++) {
    for (let i = 0; i < counts[length - 1]; i++) {
      const category = body[symbol++]
      if (symbol > body.length || category > 16 || code >= 1 << length) fail('bad Huffman table')
      lookup.fill((length << 8) | category, code << (bits - length), (code + 1) << (bits - length))
      code++
    }
    code <<= 1
  }
  if (body[at] >> 4 === 0) tables[id] = { lookup, bits }
  return symbol
}

interface Scan {
  width: number
  height: number
  huffman: Huffman[]
  predictor: number
  restartInterval: number
  /** Prediction of the first sample, 2^(precision − point transform − 1). */
  initial: number
}

/** Removes the stuffing bytes and restart markers once, so that reading bits needs no special cases. */
function destuff(data: Uint8Array, start: number): { bytes: Uint8Array; ends: number[] } {
  // Eight spare bytes let the look-ahead read past the last code.
  const bytes = new Uint8Array(data.length - start + 8)
  const ends: number[] = []
  let n = 0
  for (let p = start; p < data.length; ) {
    let marker = data.indexOf(0xff, p)
    if (marker < 0) marker = data.length
    bytes.set(data.subarray(p, marker), n)
    n += marker - p
    const next = data[marker + 1]
    if (next === 0) {
      bytes[n++] = 0xff
      p = marker + 2
    } else if (next >= 0xd0 && next <= 0xd7) {
      ends.push(n)
      p = marker + 2
    } else if (next === 0xff) p = marker + 1
    else break
  }
  ends.push(n)
  return { bytes, ends }
}

function decodeScan(data: Uint8Array, start: number, scan: Scan): Uint16Array {
  const { width, height, huffman, predictor, restartInterval, initial } = scan
  const components = huffman.length
  const rowLength = width * components
  const out = new Uint16Array(rowLength * height)
  const { bytes, ends } = destuff(data, start)

  let bit = 0
  let segment = 0
  /** The next 32 bits of the stream, of which at least 25 are valid. */
  const peek = () => {
    const at = bit >>> 3
    return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) << (bit & 7)
  }
  const difference = (table: Huffman): number => {
    const entry = table.lookup[peek() >>> (32 - table.bits)]
    if (entry === 0) fail('invalid Huffman code')
    bit += entry >> 8
    const category = entry & 0xff
    if (category === 0) return 0
    // Category 16 stands for 32768 and has no extra bits.
    if (category === 16) return 32768
    const value = peek() >>> (32 - category)
    bit += category
    return value < 1 << (category - 1) ? value - (1 << category) + 1 : value
  }
  const checkLength = () => {
    if (bit > ends[segment] * 8) fail('truncated data')
  }

  let toRestart = restartInterval
  // After the start and after each restart marker the line is predicted from the left only.
  let firstLine = true
  let segmentStart = 0
  let i = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (restartInterval) {
        if (toRestart === 0) {
          checkLength()
          if (segment + 1 >= ends.length) fail('missing restart marker')
          bit = ends[segment++] * 8
          toRestart = restartInterval
          firstLine = true
          segmentStart = i
        }
        toRestart--
      }
      for (let c = 0; c < components; c++, i++) {
        let prediction: number
        if (firstLine) prediction = i - components < segmentStart ? initial : out[i - components]
        else if (x === 0) prediction = out[i - rowLength]
        else if (predictor === 1) prediction = out[i - components]
        else {
          const a = out[i - components]
          const b = out[i - rowLength]
          const d = out[i - rowLength - components]
          switch (predictor) {
            case 2: prediction = b; break
            case 3: prediction = d; break
            case 4: prediction = a + b - d; break
            case 5: prediction = a + ((b - d) >> 1); break
            case 6: prediction = b + ((a - d) >> 1); break
            default: prediction = (a + b) >> 1
          }
        }
        // Differences are modulo 2^16.
        out[i] = prediction + difference(huffman[c])
      }
    }
    firstLine = false
  }
  checkLength()
  return out
}
