import type { SourceExif } from '../../../engine/src/types/image.ts'
import { ascii, numbers, type Ifd, type Tiff } from './tiff.ts'

/** TIFF/EP writers put the EXIF tags into IFD0 instead of an ExifIFD, so both are searched. */
export function readExif(tiff: Tiff, ifd0: Ifd): SourceExif {
  const places = ifd0.exif ? [ifd0.exif, ifd0] : [ifd0]
  const text = (tag: number) => places.map((ifd) => ascii(tiff, ifd, tag)).find((v) => v !== undefined)
  const positive = (tag: number) => places.map((ifd) => numbers(tiff, ifd, tag, 8)?.[0]).find((v) => v !== undefined && v > 0 && Number.isFinite(v))

  // ISOSpeedRatings saturates at 65535; the true value is then in ISOSpeed or RecommendedExposureIndex.
  let iso = positive(34855)
  if (iso === undefined || iso === 65535) iso = positive(34867) ?? positive(34866) ?? iso
  const apex = positive(37378)

  const exif: SourceExif = {
    make: text(271),
    model: text(272),
    lens: text(42036),
    iso,
    shutterS: positive(33434),
    aperture: positive(33437) ?? (apex === undefined ? undefined : Math.SQRT2 ** apex),
    focalLengthMm: positive(37386),
    takenAt: isoDate(text(36867) ?? text(306), text(36881)),
  }
  for (const key of Object.keys(exif) as (keyof SourceExif)[]) if (exif[key] === undefined) delete exif[key]
  return exif
}

/** "2024:04:15 06:34:00" plus an optional "+02:00" → ISO 8601. */
function isoDate(date: string | undefined, zone: string | undefined): string | undefined {
  const m = date?.match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/)
  if (!m || m[1] === '0000') return undefined
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}${zone && /^[+-]\d\d:\d\d$/.test(zone) ? zone : ''}`
}
