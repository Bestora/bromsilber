/**
 * HDR photos of phones: the gain map is found and applied, and anything broken leaves the photo as it was. The files are built
 * here; their "pictures" hold only a name in a comment segment, and the decoder of the test hands out the pixels for it.
 */
import { describe, expect, it } from 'vitest'
import { decode } from '../src/decode.ts'
import { findGainMap } from '../src/gainmap.ts'
import type { ImageDecoder, Pixels } from '../src/bitmap.ts'

const bytes = (text: string) => [...text].map((c) => c.charCodeAt(0))
const u16 = (v: number) => [(v >> 8) & 255, v & 255]
const u32 = (v: number) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]
const segment = (marker: number, payload: number[]) => [0xff, marker, ...u16(payload.length + 2), ...payload]
const xmp = (text: string) => segment(0xe1, bytes(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>${text}</x:xmpmeta>`))
// The frame header is what makes a file count as a picture; its size is not looked at here.
const jpeg = (name: string, ...segments: number[][]) => [0xff, 0xd8, ...segments.flat(), ...segment(0xfe, bytes(name)), ...segment(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]), 0xff, 0xda, 0, 2, 0xff, 0xd9]

/** The index of the Multi-Picture Format for one image behind the first; `offset` counts from its TIFF header. */
const mpf = (offset: number, length: number) =>
  segment(0xe2, [...bytes('MPF\0MM'), 0, 42, ...u32(8), 0, 1, ...u16(0xb002), 0, 7, ...u32(32), ...u32(26), ...u32(0),
    ...u32(0x030000), ...u32(0), ...u32(0), 0, 0, 0, 0, ...u32(0), ...u32(length), ...u32(offset), 0, 0, 0, 0])

/** A photo with its map behind it, listed in the MPF index. */
function withMap(map: number[], ...own: number[][]): Uint8Array {
  const build = (offset: number) => jpeg('photo', ...own, mpf(offset, map.length))
  const length = build(0).length
  // The TIFF header of the index lies 8 bytes behind the start of its segment.
  const header = 2 + own.flat().length + 8
  return Uint8Array.from([...build(length - header), ...map])
}

const hdrgm = (attributes: string, elements = '') => `<rdf:Description xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" hdrgm:Version="1.0" ${attributes}>${elements}</rdf:Description>`
const ULTRA = hdrgm('hdrgm:GainMapMin="0" hdrgm:GainMapMax="3" hdrgm:HDRCapacityMin="0" hdrgm:HDRCapacityMax="3" hdrgm:OffsetSDR="0" hdrgm:OffsetHDR="0"')
const ultraMap = (text = ULTRA) => jpeg('map', xmp(text))

const grey = (width: number, height: number, values: number[]): Pixels => ({ width, height, channels: 3, data: Uint8Array.from(values.flatMap((v) => [v, v, v])) })

/** Hands out `photo` or `map`, by the comment in the file. */
function decoder(photo: Pixels, map: Pixels, seen: number[] = []): ImageDecoder {
  return async (file) => {
    seen.push(file.length)
    return String.fromCharCode(...file).includes('map\xff') ? map : photo
  }
}

/** A row at night: a lamp, a wall in its light (sRGB code 188, 0.5029 linear), and darkness. The map boosts the lamp fully, the rest not at all. */
const NIGHT = 40
const row = (...first: number[]): Pixels => grey(NIGHT, 1, [...first, ...Array<number>(NIGHT - first.length).fill(0)])
const PHOTO = row(255, 188)
const MAP = row(255)
const values = (source: { data: Uint16Array | Float32Array; white: number[] }) => Array.from(source.data, (v) => v / source.white[0])

describe('gain maps', () => {
  it('reads Ultra HDR: white stays the white of the photo, light lies above it', async () => {
    const file = withMap(ultraMap())
    const seen: number[] = []
    const source = await decode(file, { decodeImage: decoder(PHOTO, MAP, seen) })
    expect(source.headroom).toBeCloseTo(8, 6)
    expect(source.highlightsRestored).toBe(true)
    const [lamp, , , wall] = values(source)
    expect(lamp).toBeCloseTo(8, 3)
    expect(wall).toBeCloseTo(0.5029, 3)
    // What the estimate of light sources said about the photo itself, before anything was raised.
    expect(source.lampsAsShown).toBe(6)
    // The decoder got the photo alone, so it cannot have applied the map itself.
    expect(seen[0]).toBe(findGainMap(file)!.start)
  })

  it('leaves a photo by day as the phone shows it: the map would only bleach the sky', async () => {
    const source = await decode(withMap(ultraMap()), { decodeImage: decoder(grey(4, 1, [255, 188, 120, 120]), grey(4, 1, [255, 255, 0, 0])) })
    expect(source.headroom).toBeUndefined()
    expect(source.lampsAsShown).toBeUndefined()
    expect(Math.max(...source.data)).toBe(65535)
  })

  it('gives a grey map and a map with colours the same result where their channels agree', async () => {
    const coloured: Pixels = { ...row(), data: Uint8Array.from([255, 128, ...Array<number>(3 * NIGHT - 2).fill(0)]) }
    const source = await decode(withMap(ultraMap()), { decodeImage: decoder(PHOTO, coloured) })
    const [r, g, b] = values(source)
    expect([r, g, b].map((v) => Math.log2(v))).toEqual([expect.closeTo(3, 2), expect.closeTo((3 * 128) / 255, 2), expect.closeTo(0, 2)])
  })

  it('takes the defaults of the specification, per channel values and gamma', async () => {
    const text = hdrgm('hdrgm:HDRCapacityMax="2" hdrgm:Gamma="2"', '<hdrgm:GainMapMax><rdf:Seq><rdf:li>2</rdf:li><rdf:li>1</rdf:li><rdf:li>0</rdf:li></rdf:Seq></hdrgm:GainMapMax>')
    const source = await decode(withMap(ultraMap(text)), { decodeImage: decoder(PHOTO, row(64)) })
    // hdr = (1 + 1/64) · 2^(max · √(64/255)) − 1/64
    const hdr = (max: number) => (65 / 64) * 2 ** (max * Math.sqrt(64 / 255)) - 1 / 64
    expect(source.headroom).toBeCloseTo((65 / 64) * 4 - 1 / 64, 6)
    values(source).slice(0, 3).forEach((v, c) => expect(v).toBeCloseTo(hdr([2, 1, 0][c]), 3))
  })

  it('finds the map through the XMP container directory when there is no MPF index', async () => {
    const map = ultraMap()
    const directory = xmp(`<Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg"/><Container:Item Item:Semantic="GainMap" Item:Length="${map.length}"/>`)
    const source = await decode(Uint8Array.from([...jpeg('photo', directory), ...map]), { decodeImage: decoder(PHOTO, MAP) })
    expect(source.headroom).toBeCloseTo(8, 6)
  })

  it('reads the binary block of ISO 21496-1', async () => {
    const fraction = (n: number, d = 1) => [...u32(n >>> 0), ...u32(d)]
    const block = [0, 0, 0, 0, 0x40, ...fraction(0), ...fraction(5, 2), ...fraction(0), ...fraction(5, 2), ...fraction(1), ...fraction(0), ...fraction(0)]
    const map = jpeg('map', segment(0xe2, [...bytes('urn:iso:std:iso:ts:21496:-1\0'), ...block]))
    const source = await decode(withMap(map), { decodeImage: decoder(PHOTO, MAP) })
    expect(source.headroom).toBeCloseTo(2 ** 2.5, 6)
    expect(values(source)[0]).toBeCloseTo(2 ** 2.5, 3)
  })

  it('reads the map of an iPhone with the headroom from the maker note', async () => {
    // Maker note: tags 0x21 = 1 and 0x30 = 0, so 3 stops by Apple's formula.
    const note = [...bytes('Apple iOS\0'), 0, 1, ...bytes('MM'), 0, 2, 0, 0x21, 0, 10, ...u32(1), ...u32(40), 0, 0x30, 0, 10, ...u32(1), ...u32(48), ...u32(1), ...u32(1), ...u32(0), ...u32(1)]
    // IFD0 → ExifIFD (at 26) → MakerNote (at 44).
    const tiff = [...bytes('MM'), 0, 42, ...u32(8), 0, 1, ...u16(0x8769), 0, 4, ...u32(1), ...u32(26), ...u32(0), 0, 1, ...u16(0x927c), 0, 7, ...u32(note.length), ...u32(44), ...u32(0), ...note]
    const map = jpeg('map', xmp('<rdf:Description apdi:AuxiliaryImageType="urn:com:apple:photo:2020:aux:hdrgainmap" HDRGainMap:HDRGainMapVersion="65536"/>'))
    const source = await decode(withMap(map, segment(0xe1, [...bytes('Exif\0\0'), ...tiff])), { decodeImage: decoder(PHOTO, MAP) })
    expect(source.headroom).toBeCloseTo(8, 4)
  })

  // Orientation 6: the photo is stored 4 wide, 2 high, and shown turned a quarter clockwise.
  const orientation6 = segment(0xe1, [...bytes('Exif\0\0MM'), 0, 42, ...u32(8), 0, 1, ...u16(274), 0, 3, ...u32(1), 0, 6, 0, 0, ...u32(0)])
  const corner = grey(4, 2, [255, 0, 0, 0, 0, 0, 0, 0])

  it.each([
    ['turned by the decoder', grey(2, 4, Array<number>(8).fill(60)), 1, 1],
    ['turned later by the engine', grey(4, 2, Array<number>(8).fill(60)), undefined, 0],
  ])('lays the map on a photo %s', async (_, photo, orientation, brightest) => {
    const source = await decode(withMap(ultraMap(), orientation6), { decodeImage: decoder({ ...photo, orientation }, corner) })
    const green = values(source).filter((_, i) => i % 3 === 1)
    // The stored top left corner is shown top right.
    expect(green.indexOf(Math.max(...green))).toBe(brightest)
    // Code 60 is 0.0452 of white, and the map raises it by three stops.
    expect(green[brightest]).toBeCloseTo(8 * 0.0452, 3)
  })

  it.each([
    ['without GainMapMax', ultraMap(hdrgm('hdrgm:HDRCapacityMax="3"')), MAP],
    ['with a number that is none', ultraMap(hdrgm('hdrgm:GainMapMax="much" hdrgm:HDRCapacityMax="3"')), MAP],
    ['with the HDR picture as its base', ultraMap(hdrgm('hdrgm:GainMapMax="3" hdrgm:HDRCapacityMax="3" hdrgm:BaseRenditionIsHDR="True"')), MAP],
    ['with 40 stops', ultraMap(hdrgm('hdrgm:GainMapMax="40" hdrgm:HDRCapacityMax="40"')), MAP],
    ['with a cut ISO block', jpeg('map', segment(0xe2, [...bytes('urn:iso:std:iso:ts:21496:-1\0'), 0, 0, 0, 0, 0x40, 0, 0])), MAP],
    ['without metadata', jpeg('map'), MAP],
    ['cut off', ultraMap().slice(0, 30), MAP],
    ['of another shape', ultraMap(), grey(1, 2, [255, 255])],
  ])('reads a photo with a map %s as before', async (_, map, pixels) => {
    const source = await decode(withMap(map), { decodeImage: decoder(PHOTO, pixels) })
    expect(source.headroom).toBeUndefined()
    expect(source.highlightsRestored).toBeUndefined()
    expect(source.white[0]).toBe(65535)
    expect(source.data[0]).toBe(65535)
  })

  it('reads the photo when the decoder cannot read the map', async () => {
    const source = await decode(withMap(ultraMap()), {
      decodeImage: async (file) => {
        if (String.fromCharCode(...file).includes('map\xff')) throw new Error('no')
        return PHOTO
      },
    })
    expect(source.headroom).toBeUndefined()
    expect(source.data[0]).toBe(65535)
  })
})
