// The licences of what ships with the app ask that whoever gets it is told the terms, and for LibRaw where its source
// is. THIRD_PARTY.txt says so; it is part of the app (and of the offline copy), and the About dialog shows it.

export const NOTICES_FILE = 'THIRD_PARTY.txt'

export async function loadNotices(base: string, load: (address: string) => Promise<Response> = address => fetch(address)): Promise<string> {
  const response = await load(`${base}${NOTICES_FILE}`)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}
