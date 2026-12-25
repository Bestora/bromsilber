/** Why a file could not be opened, in words for the person who chose it. */
export type DecodeErrorCode = 'damaged' | 'unsupported-camera' | 'unsupported-format' | 'memory' | 'timeout' | 'worker'

const MESSAGES: Record<DecodeErrorCode, string> = {
  damaged: 'This file is damaged',
  'unsupported-camera': 'This camera is not supported yet',
  'unsupported-format': 'This kind of file cannot be opened',
  memory: 'There is not enough memory to open this picture',
  timeout: 'Opening this picture took too long',
  worker: 'The decoder stopped unexpectedly',
}

export class DecodeError extends Error {
  readonly code: DecodeErrorCode
  /** What the failing part reported, for bug reports. */
  readonly detail: string

  constructor(code: DecodeErrorCode, detail = '', options?: ErrorOptions) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code], options)
    this.name = 'DecodeError'
    this.code = code
    this.detail = detail
  }
}

/**
 * What to tell someone whose HEIC photo cannot be read (most browsers cannot: only Safari does). The decoder puts the
 * English text into `DecodeError.detail`; an interface can show the one in its own language.
 */
export const HEIC_HELP: Record<'en' | 'de', string> = {
  en: 'This browser cannot open HEIC/HEIF photos; of the common ones only Safari can (or this file is damaged). Let the phone save JPEG or RAW instead. iPhone: Settings > Camera > Formats > “Most Compatible” for JPEG, or turn on Apple ProRAW there (Pro models). Android: turn off “HEIF” or “high efficiency pictures” in the camera settings, or turn on RAW. Photos you already have can be exported as JPEG on the phone.',
  de: 'Dieser Browser kann HEIC/HEIF-Fotos nicht öffnen; von den verbreiteten kann das nur Safari (oder die Datei ist beschädigt). Lass das Handy stattdessen JPEG oder RAW speichern. iPhone: Einstellungen > Kamera > Formate > „Maximale Kompatibilität“ für JPEG, oder dort Apple ProRAW einschalten (Pro-Modelle). Android: in den Kameraeinstellungen „HEIF“ bzw. „hocheffiziente Bilder“ ausschalten oder RAW einschalten. Vorhandene Fotos lassen sich auf dem Handy als JPEG exportieren.',
}
