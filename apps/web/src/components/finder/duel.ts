/**
 * "Better like this, or like this?" An optician finds the right glasses with that question, and it finds a film as well. Every film
 * is a point: the colours it gives the photo. Somebody who prefers one picture to another has a favourite that lies nearer to the first
 * one. Each answer therefore shifts what is likely, and the next question is the one whose answer tells the most, among those where
 * anybody sees the difference at a glance.
 *
 * No Vue, no DOM, no chance: the same answers always lead to the same questions, so that the next pictures can be made in advance.
 */

export interface Contender {
  id: string
  /** What makes a picture look like this film: seen by everybody, and not to be had from another film. In units of a colour difference (CIELAB ΔE). */
  look: ArrayLike<number>
  /** What else tells films apart. It counts for what is likely but is no reason to show two pictures side by side. */
  feel?: ArrayLike<number>
  /** How likely it is before anything was asked; 1 for an ordinary film. */
  prior?: number
}

export type Answer =
  | { better: string; worse: string }
  /** No difference seen, or no preference: the favourite lies about halfway. */
  | { better?: undefined; same: [string, string] }

/** How unsure people are: at this distance from the middle between two films, three of four choose the nearer one. */
const DOUBT = 2.5
/** Never fewer questions while there is something to ask, or it feels like a guess; never more without being asked to. */
export const MIN_ANSWERS = 4
export const MAX_ANSWERS = 8
/** The favourite may still look clearly different from the best film so far with this probability when the test ends. */
const RISK = 0.15

const chance = (margin: number) => 1 / (1 + Math.exp(-1.1 * margin / DOUBT))
const entropy = (p: number) => (p <= 0 || p >= 1 ? 0 : -p * Math.log2(p) - (1 - p) * Math.log2(1 - p))

/**
 * `wish`: how much two pictures should differ to be shown side by side. A photo in fog, or one that is nearly black, gives no film the chance:
 * there it is close to what one pair in ten reaches.
 */
export function createDuel(contenders: readonly Contender[], wish: number) {
  const index = new Map(contenders.map((c, i) => [c.id, i]))
  const n = contenders.length
  const between = (of: (c: Contender) => ArrayLike<number>) => contenders.map(a => Float64Array.from(contenders, b => {
    const p = of(a), q = of(b)
    let sum = 0
    for (let i = 0; i < p.length; i++) sum += (p[i]! - q[i]!) ** 2
    return sum
  }))
  const seen = between(c => c.look)
  const felt = between(c => c.feel ?? [])
  const square = seen.map((row, a) => row.map((v, b) => v + felt[a]![b]!))
  /** How different two pictures look. */
  const sight = (a: number, b: number) => Math.sqrt(seen[a]![b]!)
  const distance = (a: number, b: number) => Math.sqrt(square[a]![b]!)
  const pairs = seen.flatMap((row, a) => Array.from(row.subarray(0, a), Math.sqrt)).sort((a, b) => a - b)
  const visible = Math.min(wish, 0.9 * (pairs[Math.floor(0.9 * pairs.length)] ?? wish))
  /** How far film k lies on a's side of the middle between a and b. */
  const margin = (k: number, a: number, b: number) => (square[k]![b]! - square[k]![a]!) / (2 * Math.max(1e-6, distance(a, b)))

  /** How likely every film is the favourite after these answers. */
  function likely(answers: readonly Answer[]): Float64Array {
    const weight = Float64Array.from(contenders, c => c.prior ?? 1)
    for (const answer of answers) {
      const [a, b] = answer.better === undefined ? answer.same.map(id => index.get(id)!) as [number, number] : [index.get(answer.better)!, index.get(answer.worse)!]
      for (let k = 0; k < n; k++) {
        const m = margin(k, a, b)
        weight[k]! *= answer.better === undefined ? 0.15 + Math.exp(-0.5 * (m / DOUBT) ** 2) : chance(m)
      }
    }
    const total = weight.reduce((s, w) => s + w, 0)
    return weight.map(w => w / total)
  }

  /** How much the answer to this question would tell, in bits. */
  function told(weight: Float64Array, a: number, b: number): number {
    let mean = 0, rest = 0
    for (let k = 0; k < n; k++) {
      const p = chance(margin(k, a, b))
      mean += weight[k]! * p
      rest += weight[k]! * entropy(p)
    }
    return entropy(mean) - rest
  }

  const shown = (answers: readonly Answer[]) => new Set(answers.flatMap(a => (a.better === undefined ? a.same : [a.better, a.worse])))

  /** The first question: two films that stand for opposite tastes, and that people have heard of if there is a choice. */
  function opening(): [string, string] | undefined {
    const weight = likely([])
    const most = Math.max(...weight)
    // Going through all pairs with everybody's taste takes a phone too long: one film stands for all that look like it.
    const some: number[] = []
    for (const k of contenders.map((_, i) => i).sort((a, b) => weight[b]! - weight[a]! || a - b)) if (some.every(other => sight(other, k) > visible / 3)) some.push(k)
    let best: [string, string] | undefined, value = 0
    for (const a of some) for (const b of some) {
      if (b >= a || sight(a, b) < 1.3 * visible) continue
      const v = told(weight, a, b) * Math.sqrt(Math.sqrt((weight[a]! / most) * (weight[b]! / most)))
      if (v > value) [best, value] = [[contenders[a]!.id, contenders[b]!.id], v]
    }
    return best
  }

  /**
   * Who meets the champion next: the film whose answer tells the most, among those that look clearly different and may well be liked.
   * Undefined when nothing is left to ask.
   */
  function challenger(champion: string, answers: readonly Answer[]): string | undefined {
    const weight = likely(answers), out = shown(answers), c = index.get(champion)!
    const most = Math.max(...weight)
    let best: string | undefined, value = 0.004
    for (let x = 0; x < n; x++) {
      const id = contenders[x]!.id
      if (x === c || out.has(id) || sight(c, x) < visible) continue
      const v = told(weight, c, x) * (0.1 + 0.9 * Math.sqrt(weight[x]! / most))
      if (v > value) [best, value] = [id, v]
    }
    return best
  }

  /**
   * What to choose from at the end, after `first`. Questions with clear answers leave many films possible: these stand for all of them, because each
   * one brings what is likely nearest to a film that is there already. The likelier of two that do this equally well is the better known one.
   */
  function favourites(answers: readonly Answer[], count: number, first?: string): string[] {
    const weight = likely(answers)
    const most = Math.max(...weight)
    const chosen: number[] = []
    const gap = square.map(row => Math.sqrt(Math.max(...row)))
    const choose = (x: number) => {
      chosen.push(x)
      for (let k = 0; k < n; k++) gap[k] = Math.min(gap[k]!, distance(k, x))
    }
    if (first !== undefined) choose(index.get(first)!)
    const before = chosen.length
    while (chosen.length < Math.min(n, before + count)) {
      let best = -1, value = -1
      for (let x = 0; x < n; x++) {
        if (chosen.includes(x)) continue
        const gain = weight.reduce((sum, w, k) => sum + w * Math.max(0, gap[k]! - distance(k, x)), 0) * (1 + 0.5 * Math.sqrt(weight[x]! / most))
        if (gain > value) [best, value] = [x, gain]
      }
      choose(best)
    }
    return chosen.slice(before).map(k => contenders[k]!.id)
  }

  /** The test is over: hardly anybody with these answers would like a film better that looks clearly different from the champion. */
  function settled(champion: string, answers: readonly Answer[]): boolean {
    if (answers.length >= MAX_ANSWERS || (answers.length && challenger(champion, answers) === undefined)) return true
    if (answers.length < MIN_ANSWERS) return false
    const c = index.get(champion)!
    return likely(answers).reduce((risk, w, k) => risk + (sight(k, c) >= 0.8 * visible ? w : 0), 0) < RISK
  }

  return {
    opening, likely, challenger, favourites, settled,
    /** What pictures differ by at least on this photo. */
    visible,
    /** How different the pictures of two films look. */
    difference: (a: string, b: string) => sight(index.get(a)!, index.get(b)!),
    has: (id: string) => index.has(id),
  }
}
