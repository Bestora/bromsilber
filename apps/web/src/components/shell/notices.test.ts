import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadNotices, NOTICES_FILE } from './notices.ts'

const shipped = fileURLToPath(new URL(`../../../public/${NOTICES_FILE}`, import.meta.url))

describe('licence notices', () => {
  it('ship with the app and say where the source of LibRaw is', () => {
    expect(existsSync(shipped)).toBe(true)
    expect(readFileSync(shipped, 'utf8')).toContain('github.com/LibRaw/LibRaw/archive')
  })

  it('are shown in the About dialog: a file nobody can find tells nobody', () => {
    const dialog = readFileSync(new URL('./AboutDialog.vue', import.meta.url), 'utf8')
    expect(dialog).toContain('loadNotices(import.meta.env.BASE_URL)')
    // Read when opened, and shown.
    expect(dialog).toMatch(/<details[^>]*@toggle="readNotices">[\s\S]*\{\{ notices \}\}[\s\S]*<\/details>/)
  })

  it('are read from the folder the app is served from', async () => {
    const asked: string[] = []
    const text = await loadNotices('/bromsilber/', async address => (asked.push(address), new Response('terms')))
    expect(asked).toEqual(['/bromsilber/THIRD_PARTY.txt'])
    expect(text).toBe('terms')
    await expect(loadNotices('/', async () => new Response('', { status: 404 }))).rejects.toThrow('404')
  })
})
