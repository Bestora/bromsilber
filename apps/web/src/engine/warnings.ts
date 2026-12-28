/**
 * The RAW decoder reports in English sentences. Here they become codes, which the interface can say in the person's language and
 * which can be saved with the photo.
 */
import type { PhotoWarning } from '../contracts.ts'

const PATTERNS: [RegExp, PhotoWarning][] = [
  [/no colour profile for this camera/i, 'noProfile'],
  [/colour profile in this file is broken/i, 'brokenProfile'],
  [/colour profile of this picture cannot be read/i, 'pictureProfile'],
  [/matrices in this file are only those of sRGB/i, 'standInProfile'],
  [/file is incomplete/i, 'incomplete'],
  [/irregular data/i, 'irregular'],
  [/shading correction|GainMap/i, 'shading'],
  [/WarpRectilinear/i, 'distortion'],
  [/OpcodeList/i, 'correction'],
  [/ActiveArea|DefaultCrop/i, 'crop'],
]

/** Each kind once, in the order it was reported; `undefined` when there is nothing to say. */
export function warningCodes(warnings: readonly string[]): PhotoWarning[] | undefined {
  const codes = new Set(warnings.map(text => PATTERNS.find(([pattern]) => pattern.test(text))?.[1] ?? 'other'))
  return codes.size ? [...codes] : undefined
}
