import { sampleBlackAndWhite, sampleNegative, sampleReversal } from '@bromsilber/engine/testing/sample-films'
import type { PaperStock } from '@bromsilber/engine/types/paper'
import type { Recipe } from '@bromsilber/engine/types/recipe'
import { describe, expect, it } from 'vitest'
import { deepMerge, defaultRecipe, equal, mergeRecipe, papersFor, pasteOnto, resetSection, seedFrom } from './recipe.ts'

const paper = (id: string, kind: PaperStock['kind'], layers = 3) => ({ schema: 'paper/1', id, name: id, kind, emulsions: Array(layers).fill({}) }) as unknown as PaperStock
const reversalPaper = { ...paper('ilfochrome', 'color-paper'), emulsions: [{ curve: [[-1, 2], [1, 0]] }] } as unknown as PaperStock
const papers = [reversalPaper, paper('ra4', 'color-paper'), paper('vc', 'bw-paper'), paper('cine', 'print-film')]
const instant = (id: string, format: string) => ({ ...sampleReversal, id, process: { ...sampleReversal.process, id: 'instant' }, packaging: { colors: [], format: format as never } })
const films = [sampleNegative, sampleBlackAndWhite, sampleReversal, { ...sampleNegative, id: 'cine', process: { ...sampleNegative.process, id: 'ECN-2' } },
  instant('sx', 'polaroid'), instant('pack', 'pack-film'), { ...sampleNegative, id: 'odd', packaging: { colors: [], format: 'no such size' as never } },
  { ...sampleBlackAndWhite, id: 'roll', packaging: { colors: [], format: '6x6' as const } }, { ...sampleNegative, id: 'super8', packaging: { colors: [], format: 'super-8' as const } }]
const context = { film: (id: string) => films.find(f => f.id === id), papers }
const merge = (r: Recipe, patch: Parameters<typeof mergeRecipe>[1]) => mergeRecipe(r, patch, context)

describe('default recipe', () => {
  it('scans colour negative, prints black and white, and opens slides as scans', () => {
    expect(defaultRecipe(sampleNegative, { papers }).output.mode).toBe('scan')
    expect(defaultRecipe(sampleBlackAndWhite, { papers }).output).toMatchObject({ mode: 'print', paperId: 'vc', grade: 2 })
    expect(defaultRecipe(sampleReversal, { papers }).output).toMatchObject({ mode: 'scan', inversion: 'profiled' })
    expect(defaultRecipe(films.find(f => f.id === 'sx')!, { papers }).output).toMatchObject({ mode: 'direct', view: 'lightbox' })
    expect(defaultRecipe(films[3], { papers }).output).toMatchObject({ mode: 'print', paperId: 'cine' })
    expect(defaultRecipe(sampleBlackAndWhite, { papers: [] }).output.mode).toBe('scan')
  })

  it('takes exposure from metering and time from the camera', () => {
    const recipe = defaultRecipe(sampleNegative, { ev: 0.71, exif: { shutterS: 0.5 }, seed: 9 })
    expect(recipe.exposure).toEqual({ ev: 2 / 3, white: 'corrected', shutterS: 0.5 })
    expect(recipe.seed).toBe(9)
    expect(defaultRecipe(sampleNegative).exposure).not.toHaveProperty('shutterS')
  })

  it('gives every photo its own, stable crystals', () => {
    expect(seedFrom('a')).toBe(seedFrom('a'))
    expect(seedFrom('a')).not.toBe(seedFrom('b'))
  })
})

describe('merging', () => {
  const base = defaultRecipe(sampleNegative, { papers })

  it('merges deeply, replaces arrays, removes with undefined and leaves the input alone', () => {
    const next = deepMerge(base, { exposure: { filterId: 'orange' }, output: { balance: [1, 0, 0] } } as never) as Recipe
    expect(next.exposure).toMatchObject({ ev: 0, filterId: 'orange' })
    expect((next.output as { balance: number[] }).balance).toEqual([1, 0, 0])
    expect(base.exposure).not.toHaveProperty('filterId')
    expect(deepMerge(next, { exposure: { filterId: undefined } }).exposure).not.toHaveProperty('filterId')
  })

  it('takes a cinema film to the cinema print and its partner material along in the darkroom', () => {
    const cine = merge(base, { filmId: 'cine' })
    expect(cine.output).toMatchObject({ mode: 'print', paperId: 'cine' })
    expect(merge(cine, { filmId: sampleNegative.id }).output.mode).toBe('scan')
    const darkroom = merge(base, { output: { mode: 'print', exposure: 0.5 } as never })
    expect(merge(darkroom, { filmId: 'cine' }).output).toMatchObject({ mode: 'print', paperId: 'cine', exposure: 0.5 })
    // A scan of a cinema negative was a deliberate choice: it stays.
    const scanned = merge(cine, { output: { mode: 'scan' } as never })
    expect(merge(scanned, { filmId: sampleNegative.id }).output.mode).toBe('scan')
  })

  it('gives instant film its own size, and small format to the film after it', () => {
    const of = (r: Recipe) => r.frame.format
    expect(of(defaultRecipe(films.find(f => f.id === 'sx')!, { papers }))).toBe('polaroid')
    const sx = merge(base, { filmId: 'sx' })
    expect(of(sx)).toBe('polaroid')
    expect(of(merge(sx, { filmId: 'pack' }))).toBe('pack-film')
    expect(of(merge(sx, { filmId: sampleNegative.id }))).toBe('35mm')
    // A size chosen by hand stays with ordinary film, and a film file with a size nobody knows counts as small format.
    expect(of(merge(merge(sx, { frame: { format: '4x5' } }), { filmId: sampleNegative.id }))).toBe('4x5')
    expect(of(merge(merge(base, { frame: { format: '6x6' } }), { filmId: 'odd' }))).toBe('6x6')
    expect(of(merge(sx, { filmId: 'odd' }))).toBe('35mm')
  })

  it('loads a film in the size it is mainly sold in, unless another one was chosen', () => {
    const of = (r: Recipe) => r.frame.format
    expect(of(defaultRecipe(films.find(f => f.id === 'roll')!, { papers }))).toBe('6x6')
    const roll = merge(base, { filmId: 'roll' })
    expect(of(roll)).toBe('6x6')
    expect(of(merge(roll, { filmId: 'super8' }))).toBe('super-8')
    expect(of(merge(roll, { filmId: sampleNegative.id }))).toBe('35mm')
    // Chosen for the film before: it stays, also for a film that is usually larger. Instant film has no other size.
    const chosen = merge(base, { frame: { format: '4x5' } })
    expect(of(merge(chosen, { filmId: 'roll' }))).toBe('4x5')
    expect(of(merge(chosen, { filmId: 'sx' }))).toBe('polaroid')
  })

  it('starts a new output mode from its defaults', () => {
    const next = merge(base, { output: { mode: 'print', exposure: 0.5 } as never })
    expect(next.output).toEqual({ mode: 'print', paperId: 'ra4', exposure: 0.5, filters: [0, 0, 0] })
  })

  it('moves to the usual output when the kind of film changes, and keeps the push', () => {
    const pushed = merge(base, { development: { pushStops: 1 } })
    const bw = merge(pushed, { filmId: sampleBlackAndWhite.id })
    expect(bw.output).toMatchObject({ mode: 'print', paperId: 'vc' })
    expect(bw.development).toMatchObject({ pushStops: 1, developerId: 'd-76', agitation: 'normal' })
    const back = merge(bw, { filmId: sampleNegative.id })
    expect(back.output.mode).toBe('scan')
    expect(back.development).not.toHaveProperty('developerId')
  })

  it('keeps output settings between films of the same kind', () => {
    const warm = merge(base, { output: { brightness: 1 } as never })
    const other = merge(warm, { filmId: 'cine' })
    expect(other.output).toMatchObject({ mode: 'scan', brightness: 1 })
  })

  it('never prints a negative on reversal paper', () => {
    expect(papersFor(sampleNegative, papers).map(p => p.id)).toEqual(['ra4', 'cine'])
  })

  it('never leaves a slide on paper', () => {
    const printed = merge(base, { output: { mode: 'print' } as never })
    expect(merge(printed, { filmId: sampleReversal.id }).output.mode).toBe('scan')
  })

  it('never shows a negative as it is because the slide before it lay on the light table', () => {
    const slide = merge(merge(base, { filmId: sampleReversal.id }), { output: { mode: 'direct' } as never })
    expect(slide.output.mode).toBe('direct')
    expect(merge(slide, { filmId: sampleNegative.id }).output.mode).toBe('scan')
    // Another slide stays where it is.
    expect(merge(slide, { filmId: 'sx' }).output.mode).toBe('direct')
  })
})

describe('reset and paste', () => {
  it('resets one section', () => {
    const base = defaultRecipe(sampleNegative, { papers })
    const changed = merge(base, { exposure: { ev: 2 }, development: { pushStops: 2 } })
    const reset = resetSection(changed, 'exposure', sampleNegative, { ev: 0.5, papers })
    expect(reset.exposure.ev).toBe(0.5)
    expect(reset.development.pushStops).toBe(2)
    expect(resetSection(changed, undefined, sampleNegative, { papers }).development.pushStops).toBe(0)
  })

  it('pastes the look but not what belongs to one picture', () => {
    const source = defaultRecipe(sampleBlackAndWhite, { papers, seed: 1, exif: { shutterS: 1 } })
    ;(source.output as { local?: unknown[] }).local = [{ shape: 'circle' }]
    source.frame = { format: '6x6', crop: { x: 0.1, y: 0, width: 0.5, height: 0.5 }, turns: 1 }
    const target = defaultRecipe(sampleNegative, { papers, seed: 2, exif: { shutterS: 0.01 } })
    const pasted = pasteOnto(target, source)
    expect(pasted).toMatchObject({ filmId: sampleBlackAndWhite.id, seed: 2, frame: { format: '6x6' }, exposure: { shutterS: 0.01 } })
    expect(pasted.frame).not.toHaveProperty('crop')
    expect(pasted.output).not.toHaveProperty('local')
  })

  it('leaves a picture its own dodging and burning, through a paste and a change of film', () => {
    const areas = [{ shape: 'circle' }]
    const source = defaultRecipe(sampleBlackAndWhite, { papers })
    const target = defaultRecipe(sampleBlackAndWhite, { papers })
    ;(target.output as { local?: unknown[] }).local = areas
    expect(pasteOnto(target, source).output).toMatchObject({ mode: 'print', local: areas })
    const cine = merge(target, { filmId: 'cine' })
    expect(cine.output).toMatchObject({ mode: 'print', paperId: 'cine', local: areas })
  })

  it('compares values, not objects', () => {
    expect(equal({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true)
    expect(equal({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(equal({ a: 1 }, { a: 2 })).toBe(false)
  })
})
