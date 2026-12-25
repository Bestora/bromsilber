/** The correction table as text, so that a calibration is a small JSON file. */

export function encodeTable(values: Uint16Array): string {
  let binary = ''
  for (let i = 0; i < values.length; i++) binary += String.fromCharCode(values[i] & 255, values[i] >> 8)
  return btoa(binary)
}

export function decodeTable(table: { size: number; data: string }): Uint16Array {
  let binary = ''
  try {
    binary = atob(table.data)
  } catch {
    // Not base64: the length test below reports it.
  }
  if (!Number.isInteger(table.size) || table.size < 2 || binary.length !== table.size ** 3 * 6) {
    throw new Error('printer calibration: the correction table is damaged')
  }
  const values = new Uint16Array(table.size ** 3 * 3)
  for (let i = 0; i < values.length; i++) values[i] = binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8)
  return values
}
