/** How long developing takes, learnt from the developments on this device. Times in seconds. */

export interface Sized {
  width?: number
  height?: number
}

/** Megapixels of the result; `maxSide` limits the longest side. A file not yet looked at counts as 12 MP, a common phone. */
export function megapixels({ width, height }: Sized, maxSide?: number): number {
  if (!width || !height) return 12
  const scale = maxSide ? Math.min(1, maxSide / Math.max(width, height)) : 1
  return (width * height * scale * scale) / 1e6
}

/** Running mean that follows a warming phone within a few photos. */
export const blend = (before: number | undefined, sample: number): number => (before === undefined ? sample : before * 0.6 + sample * 0.4)

export interface Waiting {
  megapixels: number
  /** 0..1 done of the one in the tray. */
  progress?: number
  /** Seconds it has been in the tray. */
  elapsed?: number
}

/** Seconds until the queue is empty, or undefined while nothing is known. The running one tells its own speed once it is far enough. */
export function secondsLeft(jobs: readonly Waiting[], perMegapixel: number | undefined): number | undefined {
  const running = jobs.find(j => (j.progress ?? 0) >= 0.15 && (j.elapsed ?? 0) >= 2)
  const rate = perMegapixel ?? (running ? running.elapsed! / (running.progress! * running.megapixels) : undefined)
  if (rate === undefined) return undefined
  return jobs.reduce((sum, job) => sum + job.megapixels * rate * (1 - (job.progress ?? 0)), 0)
}

/** Rounded the way a person would say it. */
export function roughly(seconds: number): { unit: 'seconds' | 'minutes' | 'hours'; value: number } {
  if (seconds < 55) return { unit: 'seconds', value: Math.max(5, Math.ceil(seconds / 5) * 5) }
  if (seconds < 3570) return { unit: 'minutes', value: Math.max(1, Math.round(seconds / 60)) }
  return { unit: 'hours', value: Math.round(seconds / 360) / 10 }
}
