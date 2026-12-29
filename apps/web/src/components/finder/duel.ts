/**
 * "Better like this, or like this?" An optician finds the right glasses with that question, and it finds a film as well. Every film
 * is a point: the colours it gives a test chart. Somebody who prefers one picture to another has a favourite that lies nearer to the
 * first one. Each answer therefore shifts what is likely, and the next question is the one whose answer tells the most.
 *
 * No Vue, no DOM, no chance: the same answers always lead to the same questions, so that the next pictures can be made in advance.
 */

export interface Contender {
  id: string
  /** Where the film stands, in units of a colour difference that the eye just notices without looking for it (CIELAB ΔE). */
  look: ArrayLike<number>
  /** How likely it is before anything was asked; 1 for an ordinary film. */
  prior?: number
}

export type Answer =
  | { better: string; worse: string }
  /** No difference seen, or no preference: the favourite lies about halfway. */
  | { better?: undefined; same: [string, string] }

/** How unsure people are: at this distance from the middle between two films, three of four choose the nearer one. */
const DOUBT = 2.5
/** Pictures that differ by less look the same at a glance. */
export const VISIBLE = 5.5
/** Films this near to each other are the same choice. */
const NEAR = 5
/** Nearer than this, one of the two is enough. */
const TWINS = 2.5
/** Never fewer questions, or it feels like a guess; never more without being asked to. */
export const MIN_ANSWERS = 5
export const MAX_ANSWERS = 9

const chance = (margin: number) => 1 / (1 + Math.exp(-1.1 * margin / DOUBT))
const entropy = (p: number) => (p <= 0 || p >= 1 ? 0 : -p * Math.log2(p) - (1 - p) * Math.log2(1 - p))

export function createDuel(contenders: readonly Contender[]) {
  const index = new Map(contenders.map((c, i) => [c.id, i]))
  const n = contenders.length
  const square = contenders.map(a => Float64Array.from(contenders, b => {
    let sum = 0
    for (let i = 0; i < a.look.length; i++) sum += (a.look[i]! - b.look[i]!) ** 2
    return sum
  }))
  const distance = (a: number, b: number) => Math.sqrt(square[a]![b]!)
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

  /** Share of the likelihood that lies around a film. */
  const around = (weight: Float64Array, k: number) => weight.reduce((s, w, i) => s + (distance(i, k) <= NEAR ? w : 0), 0)

  const seenIn = (answers: readonly Answer[]) =>
    new Set(answers.flatMap(a => (a.better === undefined ? a.same : [a.better, a.worse])))

  /**
   * Who meets the champion next: the film whose answer tells the most, among those that look different and may well be liked.
   * Undefined when nothing is left to ask.
   */
  function challenger(champion: string, answers: readonly Answer[]): string | undefined {
    const weight = likely(answers), seen = seenIn(answers), c = index.get(champion)!
    const most = Math.max(...weight)
    let best: string | undefined, value = 0
    for (let x = 0; x < n; x++) {
      const id = contenders[x]!.id
      if (x === c || seen.has(id) || distance(c, x) < VISIBLE) continue
      let mean = 0, rest = 0
      for (let k = 0; k < n; k++) {
        const p = chance(margin(k, c, x))
        mean += weight[k]! * p
        rest += weight[k]! * entropy(p)
      }
      const told = (entropy(mean) - rest) * (0.1 + 0.9 * Math.sqrt(weight[x]! / most))
      if (told > value) [best, value] = [id, told]
    }
    return value > 0.004 ? best : undefined
  }

  /** The most likely favourites, each clearly different from those before it. */
  function favourites(answers: readonly Answer[], count: number, first?: string): string[] {
    const weight = likely(answers)
    const order = contenders.map((_, k) => k).sort((a, b) => around(weight, b) * 0.5 + weight[b]! - (around(weight, a) * 0.5 + weight[a]!))
    const chosen = first === undefined ? [] : [index.get(first)!]
    for (const k of order) {
      if (chosen.length >= count + (first === undefined ? 0 : 1)) break
      if (chosen.every(other => distance(other, k) >= TWINS)) chosen.push(k)
    }
    return chosen.slice(first === undefined ? 0 : 1).map(k => contenders[k]!.id)
  }

  /** The test is over: enough answers, and the champion stands where the favourite is most likely. */
  function settled(champion: string, answers: readonly Answer[]): boolean {
    if (answers.length >= MAX_ANSWERS || challenger(champion, answers) === undefined) return true
    return answers.length >= MIN_ANSWERS && around(likely(answers), index.get(champion)!) >= 0.5
  }

  return { likely, challenger, favourites, settled, distance: (a: string, b: string) => distance(index.get(a)!, index.get(b)!), has: (id: string) => index.has(id) }
}
