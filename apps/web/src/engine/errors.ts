/** Errors cross the worker boundary as a code and a technical detail; the sentence for people is made on this side. */
import { Said, type MessageKey } from '../stores/text.ts'

export type ErrorCode = 'noWebgpu' | 'noAdapter' | 'damaged' | 'unsupportedCamera' | 'unsupportedFile' | 'memory' | 'lost' | 'lostForGood' | 'noPhoto' | 'film' | 'unknown'

export class EngineError extends Said {
  readonly code: ErrorCode
  readonly detail: string
  constructor(code: ErrorCode, detail = '', name = '') {
    super(code as MessageKey, { detail, name })
    this.name = 'EngineError'
    this.code = code
    this.detail = detail
  }
}

export function classify(detail: string): ErrorCode {
  if (/webgpu is not available/i.test(detail)) return 'noWebgpu'
  if (/no webgpu adapter/i.test(detail)) return 'noAdapter'
  if (/out of memory|not enough memory|allocation failed|exceeds the (max|limit)/i.test(detail)) return 'memory'
  if (/device (is )?lost/i.test(detail)) return 'lost'
  return 'unknown'
}

/** The decoder's reasons (`DecodeError.code` of @bromsilber/raw) as ours. */
export function decodeCode(reason: string | undefined): ErrorCode {
  if (reason === 'memory') return 'memory'
  if (reason === 'unsupported-camera') return 'unsupportedCamera'
  if (reason === 'unsupported-format') return 'unsupportedFile'
  return reason === 'damaged' ? 'damaged' : 'unknown'
}

export const isAbort = (error: unknown): boolean => (error as { name?: string } | undefined)?.name === 'AbortError'
export const abortError = (): DOMException => new DOMException('Aborted', 'AbortError')
