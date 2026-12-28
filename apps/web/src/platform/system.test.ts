// Wake lock, features, install offer and menu commands.
import { describe, expect, it, vi } from 'vitest'
import { runCommand } from './commands.ts'
import { systemOf } from './features.ts'
import { installWay, snoozedAt } from './install.ts'
import { busyWorking, keepAwake, wakeKeeper } from './wake-lock.ts'

describe('wake lock', () => {
  it('tells that work is going on until the last one lets go, so that an update waits', () => {
    const first = keepAwake()
    const second = keepAwake()
    first()
    expect(busyWorking.value).toBe(true)
    second()
    expect(busyWorking.value).toBe(false)
  })

  it('is held while anyone needs it and asked again when the page returns', async () => {
    const release = vi.fn(async () => {})
    const request = vi.fn(async () => ({ release }))
    let back = () => {}
    const keeper = wakeKeeper({ request, visible: () => true, onVisible: listener => (back = listener) })
    const first = keeper.keepAwake()
    const second = keeper.keepAwake()
    expect(request).toHaveBeenCalledTimes(1)
    back()
    expect(request).toHaveBeenCalledTimes(2)
    first()
    first() // letting go twice counts once
    await Promise.resolve()
    expect(release).not.toHaveBeenCalled()
    second()
    await new Promise(resolve => setTimeout(resolve))
    expect(release).toHaveBeenCalledOnce()
    back()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('carries on where the browser has none or refuses', () => {
    wakeKeeper({ visible: () => true, onVisible: () => {} }).keepAwake()()
    wakeKeeper({ request: () => Promise.reject(new Error('low battery')), visible: () => true, onVisible: () => {} }).keepAwake()()
  })
})

describe('devices', () => {
  it('knows an iPad that calls itself a Mac', () => {
    expect(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios')
    expect(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('mac')
    expect(systemOf('Mozilla/5.0 (Linux; Android 16)')).toBe('android')
  })

  it('offers installing only where there is a way', () => {
    expect(installWay({ canPrompt: true, installed: false, system: 'android' })).toBe('prompt')
    expect(installWay({ canPrompt: false, installed: false, system: 'ios' })).toBe('ios')
    expect(installWay({ canPrompt: false, installed: false, system: 'linux' })).toBe('none')
    expect(installWay({ canPrompt: true, installed: true, system: 'android' })).toBe('none')
    expect(snoozedAt(null, 1000)).toBe(false)
    expect(snoozedAt('0', 31 * 24 * 3600 * 1000)).toBe(false)
    expect(snoozedAt('0', 1000)).toBe(true)
  })
})

describe('menu commands', () => {
  const state = () => ({ darkroom: { view: 'roll' as const, station: 'film' as const }, settings: { theme: 'auto' as const } })
  const page = { documentElement: { dataset: { theme: 'safelight' } } } as unknown as Document

  it('moves between places and switches the light', () => {
    const targets = state()
    runCommand('develop', targets, page)
    expect(targets.darkroom).toEqual({ view: 'darkroom', station: 'develop' })
    runCommand('lab', targets, page)
    expect(targets.darkroom.view).toBe('lab')
    runCommand('safelight', targets, page)
    expect(targets.settings.theme).toBe('grey-card')
  })
})
