/**
 * zlib decompression with the platform's own inflater (browsers, workers and Node). Stops after `length` bytes:
 * some writers leave junk behind the stream, which the strict web API would report as an error.
 */
export async function inflate(data: Uint8Array, length: number): Promise<Uint8Array> {
  // Deflate cannot pack tighter than about 1032 : 1: a header that asks for more gets no memory.
  if (length / 1032 > data.length) throw new Error('truncated deflate data')
  const stream = new DecompressionStream('deflate')
  const writer = stream.writable.getWriter()
  // Errors surface on the reading side.
  writer.write(new Uint8Array(data)).catch(() => {})
  writer.close().catch(() => {})
  const reader = stream.readable.getReader()
  const out = new Uint8Array(length)
  let n = 0
  try {
    while (n < length) {
      const { done, value } = await reader.read()
      if (done) break
      const part = value.subarray(0, length - n)
      out.set(part, n)
      n += part.length
    }
  } catch (cause) {
    throw new Error('corrupt deflate data', { cause })
  } finally {
    reader.cancel().catch(() => {})
  }
  if (n < length) throw new Error('truncated deflate data')
  return out
}
