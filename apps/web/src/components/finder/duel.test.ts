import { describe, expect, it } from 'vitest'
import { builtInFilms } from '../../stores/data.ts'
import { createDuel, MAX_ANSWERS, MIN_ANSWERS, type Answer, type Contender } from './duel.ts'
import { contenders, WISH, type Group } from './looks.ts'

type Duel = ReturnType<typeof createDuel>

/** Somebody who knows a favourite only when it is on the screen. `chooses`: true when the first of two is the better one. */
function play(duel: Duel, chooses: (first: string, second: string) => boolean) {
  const answers: Answer[] = []
  const pairs: [string, string][] = []
  let champion = ''
  const ask = (a: string, b: string) => {
    pairs.push([a, b])
    const [better, worse] = chooses(a, b) ? [a, b] : [b, a]
    answers.push({ better, worse })
    champion = better
  }
  ask(...duel.opening()!)
  while (!duel.settled(champion, answers)) ask(champion, duel.challenger(champion, answers)!)
  return { champion, answers, pairs }
}
const likes = (duel: Duel, favourite: string) => (a: string, b: string) => duel.difference(favourite, a) <= duel.difference(favourite, b)

/** Films on a line, one unit apart. */
const line = (n: number): Contender[] => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, look: [i] }))

describe('better like this, or like this?', () => {
  it('begins with two opposite tastes and walks towards the favourite', () => {
    const duel = createDuel(line(60), 6)
    expect(duel.difference(...duel.opening()!)).toBeGreaterThan(8)
    for (const favourite of ['f3', 'f31', 'f58']) {
      const { champion, answers } = play(duel, likes(duel, favourite))
      expect(duel.difference(favourite, champion), favourite).toBeLessThan(6)
      expect(answers.length).toBeLessThanOrEqual(MAX_ANSWERS)
    }
  })

  it('asks the same again after the same answers, and never shows a film twice as a newcomer', () => {
    const [once, again] = [0, 1].map(() => { const duel = createDuel(line(60), 6); return play(duel, likes(duel, 'f33')) }) as [ReturnType<typeof play>, ReturnType<typeof play>]
    expect(again).toEqual(once)
    const newcomers = [once.pairs[0]![0], ...once.pairs.map(([, newcomer]) => newcomer)]
    expect(new Set(newcomers).size).toBe(newcomers.length)
  })

  it('shows only pictures that look clearly different', () => {
    const duel = createDuel(line(60), 6)
    expect(duel.visible).toBe(6)
    for (const favourite of ['f0', 'f20', 'f40', 'f59']) for (const [a, b] of play(duel, likes(duel, favourite)).pairs) expect(duel.difference(a, b)).toBeGreaterThanOrEqual(6)
  })

  it('does not take for a difference what only a large picture shows, such as grain', () => {
    const grainy = line(30).map((film, i) => ({ ...film, look: [i % 2 ? 0 : i], feel: [i % 2 ? i : 0] }))
    const duel = createDuel(grainy, 6)
    for (const [a, b] of play(duel, () => true).pairs) expect(duel.difference(a, b)).toBeGreaterThanOrEqual(6)
    expect(duel.difference('f1', 'f29')).toBe(0)
  })

  it('makes do with less on a photo in fog', () => {
    const fog = createDuel(line(60).map((film, i) => ({ ...film, look: [i / 20] })), 10)
    expect(fog.visible).toBeLessThan(2.5)
    expect(fog.opening()).toBeDefined()
    // Nothing at all to compare.
    const dark = createDuel(line(9).map(film => ({ ...film, look: [0] })), 10)
    expect(dark.opening()).toBeUndefined()
    expect(dark.settled('f0', [{ better: 'f0', worse: 'f1' }])).toBe(true)
  })

  it('learns from "no difference" that the favourite lies between the two', () => {
    const duel = createDuel(line(41), 6)
    const likely = duel.likely([{ same: ['f10', 'f30'] }])
    expect(likely.indexOf(Math.max(...likely))).toBe(20)
    expect(likely[20]).toBeGreaterThan(3 * likely[0]!)
  })

  it('ends with films that stand for all that are still possible', () => {
    const duel = createDuel(line(60), 6)
    const { champion, answers } = play(duel, likes(duel, 'f33'))
    const finalists = [champion, ...duel.favourites(answers, 5, champion)]
    expect(new Set(finalists).size).toBe(6)
    // Everybody who gives the same answers finds something that looks the same as what they like.
    const likely = duel.likely(answers)
    const same = line(60).filter(({ id }) => play(duel, likes(duel, id)).champion === champion)
    expect(same.length).toBeGreaterThan(6)
    for (const { id } of same) expect(Math.min(...finalists.map(other => duel.difference(id, other))), id).toBeLessThan(4)
    expect(likely.indexOf(Math.max(...likely))).toBeGreaterThan(20)
    // Never more than there are.
    expect(duel.favourites(answers, 99, champion)).toHaveLength(59)
  })
})

describe('with the real films', () => {
  it.each(['colour', 'bw'] as Group[])('%s: clearly different pictures, and the favourite of nearly everybody', group => {
    const field = contenders(builtInFilms, group, () => false)
    const duel = createDuel(field, WISH[group])
    const missed: number[] = []
    // Every fourth film is somebody's favourite.
    const people = field.filter((_, i) => i % 4 === 0).map(c => c.id)
    for (const favourite of people) {
      const { champion, answers, pairs } = play(duel, likes(duel, favourite))
      expect(answers.length).toBeGreaterThanOrEqual(Math.min(MIN_ANSWERS, 2))
      expect(answers.length).toBeLessThanOrEqual(MAX_ANSWERS)
      for (const [a, b] of pairs) expect(duel.difference(a, b), `${a} beside ${b}`).toBeGreaterThanOrEqual(duel.visible)
      missed.push(Math.min(...[champion, ...duel.favourites(answers, 5, champion)].map(id => duel.difference(favourite, id))))
    }
    missed.sort((a, b) => a - b)
    expect(duel.visible).toBeGreaterThan(group === 'bw' ? 7 : 10)
    // Up to 5 or so pictures look the same. One of the six at the end does that for nearly everybody, even here, where no photo says which colours
    // matter; on four real photos it was 1.9 for half of the people and 3.6 for nine in ten.
    expect(missed[Math.floor(people.length * 0.9)]).toBeLessThan(6)
    expect(missed[Math.floor(people.length / 2)]).toBeLessThan(3)
  })
})
