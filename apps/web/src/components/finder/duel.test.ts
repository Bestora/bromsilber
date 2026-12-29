import { describe, expect, it } from 'vitest'
import { builtInFilms } from '../../stores/data.ts'
import { createDuel, MAX_ANSWERS, MIN_ANSWERS, VISIBLE, type Answer, type Contender } from './duel.ts'
import { contenders, STARTS, type Group } from './looks.ts'

type Duel = ReturnType<typeof createDuel>

/** Somebody who knows a favourite only when it is on the screen. `chooses`: true when the champion is the better one. */
function play(duel: Duel, start: string, chooses: (champion: string, challenger: string) => boolean) {
  const answers: Answer[] = []
  const pairs: [string, string][] = []
  let champion = start
  while (!duel.settled(champion, answers)) {
    const challenger = duel.challenger(champion, answers)!
    pairs.push([champion, challenger])
    if (chooses(champion, challenger)) answers.push({ better: champion, worse: challenger })
    else {
      answers.push({ better: challenger, worse: champion })
      champion = challenger
    }
  }
  return { champion, answers, pairs }
}

/** Films on a line, one unit apart. */
const line = (n: number): Contender[] => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, look: [i] }))

describe('better like this, or like this?', () => {
  it('walks towards the favourite', () => {
    const duel = createDuel(line(60))
    const { champion, answers } = play(duel, 'f5', (a, b) => duel.distance('f48', a) <= duel.distance('f48', b))
    expect(duel.distance('f48', champion)).toBeLessThan(VISIBLE)
    expect(answers.length).toBeLessThanOrEqual(MAX_ANSWERS)
  })

  it('asks the same again after the same answers, and never shows a film twice as a newcomer', () => {
    const duel = createDuel(line(60))
    const once = play(duel, 'f20', (a, b) => duel.distance('f33', a) <= duel.distance('f33', b))
    const again = play(createDuel(line(60)), 'f20', (a, b) => duel.distance('f33', a) <= duel.distance('f33', b))
    expect(again).toEqual(once)
    const newcomers = once.pairs.map(([, challenger]) => challenger)
    expect(new Set(newcomers).size).toBe(newcomers.length)
  })

  it('shows only pictures that can be told apart', () => {
    const duel = createDuel(line(60))
    for (const [a, b] of play(duel, 'f0', () => false).pairs) expect(duel.distance(a, b)).toBeGreaterThanOrEqual(VISIBLE)
  })

  it('learns from "no difference" that the favourite lies between the two', () => {
    const duel = createDuel(line(41))
    const likely = duel.likely([{ same: ['f10', 'f30'] }])
    expect(likely.indexOf(Math.max(...likely))).toBe(20)
    expect(likely[20]).toBeGreaterThan(3 * likely[0]!)
  })

  it('comes to an end when everything looks the same', () => {
    const duel = createDuel(line(4))
    expect(duel.challenger('f0', [])).toBeUndefined()
    expect(duel.settled('f0', [])).toBe(true)
    expect(duel.favourites([], 3, 'f0')).toEqual(['f3'])
  })
})

describe('with the real films', () => {
  it.each(['colour', 'bw'] as Group[])('%s: finds the favourite of nearly everybody within nine questions', group => {
    const field = contenders(builtInFilms, group, () => false)
    const duel = createDuel(field)
    let asked = 0
    const missed: number[] = []
    // Every fourth film is somebody's favourite.
    const people = field.filter((_, i) => i % 4 === 0).map(c => c.id)
    for (const favourite of people) {
      const { champion, answers } = play(duel, STARTS[group], (a, b) => duel.distance(favourite, a) <= duel.distance(favourite, b))
      expect(answers.length).toBeGreaterThanOrEqual(MIN_ANSWERS)
      expect(answers.length).toBeLessThanOrEqual(MAX_ANSWERS)
      asked += answers.length
      missed.push(Math.min(...[champion, ...duel.favourites(answers, 3, champion)].map(id => duel.distance(favourite, id))))
    }
    missed.sort((a, b) => a - b)
    expect(asked / people.length).toBeLessThan(8)
    // Among the four at the end is one that cannot be told from the favourite at a glance, for nine people of ten.
    expect(missed[Math.floor(people.length * 0.9)]).toBeLessThan(VISIBLE)
    expect(missed[Math.floor(people.length / 2)]).toBeLessThan(2.5)
  })
})
