/** `node:util` parseArgs with the number formats people type, and errors in words. */
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util'
import { messageOf, usage } from './io.ts'

export type Values = Record<string, string | boolean | undefined>

export function parse(args: string[], options: ParseArgsOptionsConfig): { values: Values; positionals: string[] } {
  // parseArgs refuses "--ev -1" as ambiguous; a number is never an option, so glue it to its name.
  const glued: string[] = []
  for (let i = 0; i < args.length; i++) {
    const name = args[i].startsWith('--') ? args[i].slice(2) : ''
    if (options[name]?.type === 'string' && /^-\.?\d/.test(args[i + 1] ?? '')) glued.push(`${args[i]}=${args[++i]}`)
    else glued.push(args[i])
  }
  try {
    const { values, positionals } = parseArgs({ args: glued, options, allowPositionals: true, strict: true })
    return { values: values as Values, positionals }
  } catch (error) {
    throw usage(messageOf(error).split('. To specify')[0])
  }
}

export const text = (values: Values, name: string): string | undefined => values[name] as string | undefined

/** The number behind `--name`, inside `min`..`max`; undefined if the option is not given. */
export function number(values: Values, name: string, min: number, max: number, integer = false): number | undefined {
  const given = text(values, name)
  if (given === undefined) return undefined
  const value = Number(given)
  if (given.trim() === '' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw usage(`--${name} takes ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}, not "${given}"`)
  }
  return value
}

export function choice<T extends string>(values: Values, name: string, allowed: readonly T[]): T | undefined {
  const given = text(values, name)
  if (given === undefined) return undefined
  if (!allowed.includes(given as T)) throw usage(`--${name} takes ${allowed.join(', ')}, not "${given}"`)
  return given as T
}

/** "unknown film x" with the ids that look like it. */
export function unknown(what: string, id: string, ids: readonly string[], list: string) {
  const parts = id.toLowerCase().split(/[^a-z0-9]+/).filter(p => p.length > 1)
  const score = (candidate: string) => parts.filter(p => candidate.includes(p)).length
  const best = Math.max(0, ...ids.map(score))
  // Short names first: "portra" means Portra 160 before 160NC.
  const close = best > 0 ? ids.filter(c => score(c) === best).sort((a, b) => a.length - b.length).slice(0, 5) : []
  return usage(`Unknown ${what} "${id}".${close.length ? ` Did you mean ${close.join(', ')}?` : ''} \`bromsilber ${list}\` lists them.`)
}
