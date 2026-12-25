/** Where a command writes to, its errors and exit codes, and how numbers and tables are spelled. */
export interface Io {
  /** Results: paths of written files, tables. */
  out(text: string): void
  /** Everything else: notes, warnings, errors. */
  err(text: string): void
  /** Overwrites the progress line; missing when there is no terminal. An empty text clears it. */
  progress?(text: string): void
  /** Columns of the terminal; tables are not cut without one. */
  width?: number
}

export const EXIT = { ok: 0, failed: 1, usage: 2, noGpu: 3, interrupted: 130 } as const

/** An error that is explained to the person, without a stack trace. */
export class CliError extends Error {
  readonly exitCode: number
  constructor(message: string, exitCode: number = EXIT.failed) {
    super(message)
    this.exitCode = exitCode
  }
}

export const usage = (message: string): CliError => new CliError(message, EXIT.usage)

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** 1234567 → "1.23 M". */
export function large(value: number): string {
  for (const [unit, size] of [['T', 1e12], ['G', 1e9], ['M', 1e6], ['k', 1e3]] as const) {
    if (value >= size) return `${(value / size).toPrecision(3)} ${unit}`
  }
  return String(Math.round(value))
}

/** Seconds → "4.2 s", "3 min 20 s". */
export function duration(seconds: number): string {
  if (seconds < 10) return `${seconds.toFixed(1)} s`
  const whole = Math.round(seconds)
  if (whole < 60) return `${whole} s`
  const minutes = Math.floor(whole / 60)
  if (minutes < 60) return `${minutes} min ${whole % 60} s`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

export function progressLine(done: number, total: number, crystals: number, seconds: number): string {
  const share = total ? done / total : 0
  const bar = '#'.repeat(Math.round(20 * share)).padEnd(20, '-')
  const left = share > 0 ? `${duration((seconds * (1 - share)) / share)} left` : ''
  const rate = share > 0 && seconds > 0 ? `${large((crystals * share) / seconds)} crystals/s` : `${large(crystals)} crystals`
  return `[${bar}] ${String(Math.round(100 * share)).padStart(3)} %  ${rate}  ${left}`
}

/** Columns padded to their longest cell. The last column is cut to the terminal width. */
export function table(head: string[], rows: string[][], width?: number): string {
  const all = [head, ...rows]
  const widths = head.map((_, i) => Math.max(...all.map(row => row[i].length)))
  return all
    .map(row => {
      const line = row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i]))).join('  ')
      return width && line.length > width ? `${line.slice(0, width - 1)}…` : line
    })
    .join('\n')
}
