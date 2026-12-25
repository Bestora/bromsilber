import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pwaOptions, webManifest } from './manifest.ts'

const inPublic = (file: string) => fileURLToPath(new URL(`../../public/${file}`, import.meta.url))

describe('manifest', () => {
  const manifest = webManifest('/bromsilber/')

  it('has icons that exist at the size they claim', () => {
    for (const icon of manifest.icons!) {
      expect(existsSync(inPublic(icon.src)), icon.src).toBe(true)
      if (icon.type !== 'image/png') continue
      // Width and height sit at bytes 16 and 20 of a PNG.
      const header = readFileSync(inPublic(icon.src))
      expect(`${header.readUInt32BE(16)}x${header.readUInt32BE(20)}`).toBe(icon.sizes)
    }
    expect(manifest.icons!.map(icon => icon.purpose)).toEqual(expect.arrayContaining(['any', 'maskable', 'monochrome']))
  })

  it('works from a folder: every address is relative', () => {
    const addresses = [manifest.start_url, manifest.scope, manifest.share_target!.action, manifest.file_handlers![0].action, ...manifest.icons!.map(i => i.src)]
    for (const address of addresses) expect(address).not.toMatch(/^(\/|https?:)/)
    expect(manifest.id).toBe('/bromsilber/')
  })

  it('navigates the open window on a launch: focusing it alone would lose shared files', () => {
    expect([manifest.launch_handler!.client_mode].flat()[0]).toBe('navigate-existing')
  })

  it('precaches WebAssembly and large data', () => {
    const options = pwaOptions('/').injectManifest!
    expect(options.globPatterns![0]).toContain('wasm')
    expect(options.maximumFileSizeToCacheInBytes).toBeGreaterThan(16 * 1024 * 1024)
  })
})
