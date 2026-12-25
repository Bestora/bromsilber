/**
 * Vue tells the boundary where an error happened: a phrase in development, a link ending in `runtime-<code>` in builds.
 * Only a failed setup or render leaves a hole on screen; a failed click or watcher leaves the interface usable.
 */
export function breaksTheView(info: string): boolean {
  return /^(setup function|render function)$/.test(info) || /#runtime-[01]$/.test(info)
}

/** Cancelled work is not a fault. */
export function isCancelled(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError'
}

/** The sentence an error carries, for a message to people. */
export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.stack?.includes(error.message) ? error.stack : `${error.name}: ${error.message}\n${error.stack ?? ''}`.trim()
  return String(error)
}
