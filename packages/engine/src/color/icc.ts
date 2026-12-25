/** ICC version 4 matrix/TRC display profiles (ICC.1:2022) for the output spaces, to embed in exported pictures. */
import type { OutputSpace } from '../types/image.ts'
import { D50_XYZ, SPACES } from './spaces.ts'

/** Big-endian byte writer. */
class Bytes {
  readonly data: number[] = []
  u16(v: number): this { this.data.push((v >>> 8) & 255, v & 255); return this }
  u32(v: number): this { return this.u16(v >>> 16).u16(v & 0xffff) }
  /** s15Fixed16Number */
  fixed(...v: number[]): this { for (const x of v) this.u32(Math.round(x * 65536) >>> 0); return this }
  text(s: string): this { for (const c of s) this.data.push(c.charCodeAt(0)); return this }
  zeros(n: number): this { for (let i = 0; i < n; i++) this.data.push(0); return this }
}

/** A tag element starts with its type signature and four reserved bytes. */
const element = (type: string) => new Bytes().text(type).zeros(4)

/** multiLocalizedUnicodeType with a single en-US record (ASCII only). */
function localized(text: string): number[] {
  const b = element('mluc').u32(1).u32(12).text('enUS').u32(text.length * 2).u32(28)
  for (const c of text) b.u16(c.charCodeAt(0))
  return b.data
}

const xyzType = (v: ArrayLike<number>) => element('XYZ ').fixed(v[0], v[1], v[2]).data

export function iccProfile(space: OutputSpace): Uint8Array {
  const { name, trc, toXyzD50: m, adaptation } = SPACES[space]
  // parametricCurveType, function 3: exactly the form of TransferCurve.
  const curve = element('para').u16(3).u16(0).fixed(trc.g, trc.a, trc.b, trc.c, trc.d).data
  const tags: [string, number[]][] = [
    ['desc', localized(name)],
    ['cprt', localized('No copyright, use freely (CC0)')],
    ['wtpt', xyzType(D50_XYZ)],
    ['chad', element('sf32').fixed(...adaptation).data],
    ['rXYZ', xyzType([m[0], m[3], m[6]])],
    ['gXYZ', xyzType([m[1], m[4], m[7]])],
    ['bXYZ', xyzType([m[2], m[5], m[8]])],
    ['rTRC', curve],
    ['gTRC', curve],
    ['bTRC', curve],
  ]

  // Tag data follows the header (128 bytes) and the tag table, each element on a 4-byte boundary; equal elements are stored once.
  const table = new Bytes().u32(tags.length)
  const body = new Bytes()
  const offsets = new Map<number[], number>()
  const start = 128 + 4 + 12 * tags.length
  for (const [signature, data] of tags) {
    let offset = offsets.get(data)
    if (offset === undefined) {
      offsets.set(data, (offset = start + body.data.length))
      body.data.push(...data)
      body.zeros((4 - (data.length % 4)) % 4)
    }
    table.text(signature).u32(offset).u32(data.length)
  }

  const header = new Bytes()
    .u32(start + body.data.length).u32(0).u32(0x04300000).text('mntr').text('RGB ').text('XYZ ')
    .u16(2026).u16(1).u16(1).u16(0).u16(0).u16(0) // fixed date: the same space always gives the same bytes
    .text('acsp').zeros(28) // platform, flags, manufacturer, model, attributes, rendering intent
    .fixed(...D50_XYZ)
    .zeros(48) // creator, profile id (optional), reserved
  return Uint8Array.from([...header.data, ...table.data, ...body.data])
}
