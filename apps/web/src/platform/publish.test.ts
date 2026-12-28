// What goes public: the things about the repository that a build or a reader relies on, kept true.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript without types
import { CSP as desktopCsp } from '../../../desktop/src/assets.js'
import { CSP, headTags, pwaOptions, SOCIAL_IMAGE } from './manifest.ts'

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
const json = (path: string) => JSON.parse(read(path))

describe('documentation', () => {
  it('runs the command line from the checkout: "npx bromsilber" elsewhere asks the npm registry for a stranger', () => {
    // The package is not published. Whoever takes the name would run code for everybody who copies the line.
    const blocks = read('README.md').match(/```sh\n[\s\S]*?```/g) ?? []
    expect(blocks.filter(block => /npx (?!--no)bromsilber/.test(block))).toEqual([])
    expect(blocks.join('')).toContain('node packages/cli/src/bin.ts develop')
    expect(read('packages/cli/README.md')).not.toMatch(/npx (?!--no)bromsilber/)
  })

  it('names commands as anybody can type them, not with variables of the machine they were written on', () => {
    const docs = ['README.md', 'CONTRIBUTING.md', 'docs/INSTALL.md', 'docs/ARCHITECTURE.md', 'data/datasheets/README.md', 'packages/cli/README.md']
    for (const file of docs) expect(read(file).match(/\$(PY|SP|OUT|RAWS)\b.*/)?.[0], file).toBeUndefined()
  })

  it('promises HEIC only where it can be read: Android and desktop Chrome refuse it (stores/pairing.ts)', () => {
    for (const file of ['README.md', 'CHANGELOG.md']) {
      const promises = read(file).split('\n').filter(line => line.includes('HEIC'))
      expect(promises.filter(line => !/Safari|Apple/.test(line)), file).toEqual([])
    }
  })

  it('asks for a Node that runs the TypeScript sources as they are', () => {
    // `node tools/…ts` and the command line need type stripping without a flag: 22.18.
    expect(json('package.json').engines.node).toBe(json('packages/cli/package.json').engines.node)
  })
})

interface Tag { tag: string; attrs: Record<string, string>; injectTo: string }
const built = (command: 'build' | 'serve', site?: string): Tag[] => {
  const plugin = headTags(site) as unknown as { configResolved(c: object): void; transformIndexHtml(html: string): Tag[] }
  plugin.configResolved({ base: '/bromsilber/', command })
  return plugin.transformIndexHtml(read('apps/web/index.html'))
}
const policy = (tags: Tag[]) => tags.find(t => t.attrs['http-equiv'] === 'Content-Security-Policy')

describe('the published page', () => {
  it('carries the content security policy of the desktop program, ahead of everything, but not in development', () => {
    expect(CSP).toBe(desktopCsp)
    expect(policy(built('build'))).toMatchObject({ injectTo: 'head-prepend', attrs: { content: CSP } })
    expect(policy(built('serve'))).toBeUndefined()
  })

  it('shows title, text and picture when somebody shares the link', () => {
    const page = read('apps/web/index.html')
    for (const tag of ['og:title', 'og:description', 'og:type', 'twitter:card']) expect(page).toContain(tag)
    const image = built('build', 'https://bestora.github.io/bromsilber').find(t => t.attrs.property === 'og:image')
    expect(image!.attrs.content).toBe('https://bestora.github.io/bromsilber/social.jpg')
    // Without knowing the address there is nothing right to say: a relative one is ignored.
    expect(built('build').some(t => t.attrs.property === 'og:image')).toBe(false)
    expect(read('.github/workflows/ci.yml')).toContain('SITE_URL: ${{ steps.pages.outputs.base_url }}')
  })

  it('has that picture at the size it claims, and keeps it out of the offline copy', () => {
    const jpeg = readFileSync(new URL(`../../public/${SOCIAL_IMAGE.file}`, import.meta.url))
    // The frame header (baseline or progressive) holds height and width.
    let at = 2
    while (jpeg[at + 1]! < 0xc0 || jpeg[at + 1]! > 0xc2) at += 2 + jpeg.readUInt16BE(at + 2)
    expect([jpeg.readUInt16BE(at + 7), jpeg.readUInt16BE(at + 5)]).toEqual([SOCIAL_IMAGE.width, SOCIAL_IMAGE.height])
    expect(pwaOptions('/').injectManifest!.globIgnores).toContain(SOCIAL_IMAGE.file)
  })
})

describe('workflows', () => {
  it('name actions by commit: a tag can be moved under a job that may publish', () => {
    for (const file of ['ci.yml', 'release.yml']) {
      const used = read(`.github/workflows/${file}`).match(/uses: .*/g)!
      expect(used.filter(line => !/uses: [\w./-]+@[0-9a-f]{40} # v\d/.test(line)), file).toEqual([])
    }
  })
})
