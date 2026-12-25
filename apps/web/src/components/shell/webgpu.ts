/** Which advice to show when there is no WebGPU. Each value has a text `shell.gpu.advice.<value>`. */
export type Advice =
  | 'insecure' | 'inApp' | 'ios' | 'safariMac' | 'firefoxWindows' | 'firefoxMac' | 'firefoxOther'
  | 'chromeAndroid' | 'chromeLinux' | 'chrome' | 'other'

export interface Browser {
  userAgent: string
  /** `false` on plain http, where browsers hide WebGPU. */
  secureContext: boolean
  /** iPads call themselves Macs; touch points give them away. */
  maxTouchPoints?: number
}

export function adviceFor({ userAgent: ua, secureContext, maxTouchPoints = 0 }: Browser): Advice {
  if (!secureContext) return 'insecure'
  if (/Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|; wv\)/.test(ua)) return 'inApp'
  // Every browser on iPhone and iPad is Safari underneath.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return 'ios'
  if (/Firefox\//.test(ua)) return /Windows/.test(ua) ? 'firefoxWindows' : /Macintosh/.test(ua) ? 'firefoxMac' : 'firefoxOther'
  if (/Chrome\/|Chromium\//.test(ua)) return /Android/.test(ua) ? 'chromeAndroid' : /Linux/.test(ua) ? 'chromeLinux' : 'chrome'
  if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return 'safariMac'
  return 'other'
}

/**
 * Only a missing graphics processor takes over the whole screen. A worker that failed to load or a crash is shown where
 * the picture would be, and must not tell people that their browser is at fault.
 */
export function gpuIsMissing(error: unknown, pageHasGpu: boolean): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === 'noWebgpu' || code === 'noAdapter' || !pageHasGpu
}
