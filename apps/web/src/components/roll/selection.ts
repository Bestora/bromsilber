/** Which frames are marked. Every function returns a new set. `order` is the order on the table. */

export function toggle(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected)
  if (!next.delete(id)) next.add(id)
  return next
}

/** Shift click: everything from the anchor to here, added to what was marked before the range began. */
export function range(order: readonly string[], anchor: string | undefined, to: string, before: ReadonlySet<string>): Set<string> {
  const end = order.indexOf(to)
  const start = anchor === undefined ? end : order.indexOf(anchor)
  if (end < 0) return new Set(before)
  const from = start < 0 ? end : start
  const next = new Set(before)
  for (let i = Math.min(from, end); i <= Math.max(from, end); i++) next.add(order[i])
  return next
}

/** Drops photos that are gone. Returns the same set when nothing changed. */
export function prune(selected: Set<string>, order: readonly string[]): Set<string> {
  const exists = new Set(order)
  const next = [...selected].filter(id => exists.has(id))
  return next.length === selected.size ? selected : new Set(next)
}

/** "12", and "12/2" for the second development of the same frame. */
export function frameNames(photos: readonly { id: string; frame: number }[]): Map<string, string> {
  const seen = new Map<number, number>()
  const names = new Map<string, string>()
  for (const { id, frame } of photos) {
    const count = (seen.get(frame) ?? 0) + 1
    seen.set(frame, count)
    names.set(id, count === 1 ? String(frame) : `${frame}/${count}`)
  }
  return names
}
