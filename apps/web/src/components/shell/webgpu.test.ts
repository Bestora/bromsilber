import { describe, expect, it } from 'vitest'
import { adviceFor, gpuIsMissing } from './webgpu.ts'

const ua = (userAgent: string, extra: Partial<Parameters<typeof adviceFor>[0]> = {}) => adviceFor({ userAgent, secureContext: true, ...extra })
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'

describe('WebGPU advice', () => {
  it('names the browser and system', () => {
    expect(ua(mac)).toBe('safariMac')
    expect(ua(mac, { maxTouchPoints: 5 })).toBe('ios')
    expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1')).toBe('ios')
    expect(ua('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36')).toBe('chromeAndroid')
    expect(ua('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')).toBe('chromeLinux')
    expect(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0')).toBe('firefoxWindows')
  })
  it('puts the reason that blocks everything first', () => {
    expect(ua(mac, { secureContext: false })).toBe('insecure')
    expect(ua('Mozilla/5.0 (iPhone) Instagram 300.0')).toBe('inApp')
  })
})

describe('when the engine does not start', () => {
  it('blames the browser only for a missing graphics processor', () => {
    expect(gpuIsMissing({ code: 'noAdapter' }, true)).toBe(true)
    expect(gpuIsMissing({ code: 'unknown' }, true)).toBe(false)
    expect(gpuIsMissing(new Error('worker failed'), false)).toBe(true)
  })
})
