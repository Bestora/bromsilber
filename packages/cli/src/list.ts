/** `bromsilber films | papers | scanners | developers | printers`. */
import { developers } from '@bromsilber/engine/film/developers'
import { films } from '@bromsilber/engine/film/library'
import { papers } from '@bromsilber/engine/print/papers'
import { scanners } from '@bromsilber/engine/scan/scanners'
import { PRINTERS } from '@bromsilber/printing/printers'
import { EXIT, table, usage, type Io } from './io.ts'
import { parse } from './options.ts'

interface Listing { head: string[]; rows: string[][]; json: unknown; note?: string }

export const LISTS: Record<string, () => Listing> = {
  films: () => ({
    head: ['ID', 'NAME', 'KIND', 'ISO', 'PROCESS', 'DATA'],
    rows: films.map(f => [f.id, f.name, f.kind, String(f.iso), f.process, f.origin]),
    json: films,
    note: 'DATA: fitted = to published measurements, derived = from a fitted film, designed = invented.',
  }),
  papers: () => ({
    head: ['ID', 'NAME', 'KIND', 'PROCESS', 'SURFACE'],
    rows: papers.map(p => [p.id, p.name, p.kind, p.process, p.surface]),
    json: papers.map(({ id, name, maker, description, kind, process, surface }) => ({ id, name, maker, description, kind, process, surface })),
  }),
  scanners: () => ({
    head: ['ID', 'NAME', 'DESCRIPTION'],
    rows: scanners.map(s => [s.id, s.name, s.description]),
    json: scanners.map(({ id, name, description, notes }) => ({ id, name, description, notes })),
  }),
  developers: () => ({
    head: ['ID', 'NAME', 'DESCRIPTION'],
    rows: developers.map(d => [d.id, d.name, d.description]),
    json: developers,
    note: 'Developers are for black and white film (--developer).',
  }),
  printers: () => ({
    head: ['ID', 'NAME', 'TECHNOLOGY', 'PAPER SIZES (mm)'],
    rows: PRINTERS.map(p => [p.id, p.name, p.technology, [...new Set(p.media.map(m => `${m.widthMm}×${m.heightMm}`))].join(', ')]),
    json: PRINTERS,
  }),
}

export function list(what: string, args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } })
  if (positionals.length) throw usage(`${what} takes no arguments besides --json`)
  const { head, rows, json, note } = LISTS[what]()
  if (values.json) io.out(JSON.stringify(json, null, 2))
  else {
    io.out(table(head, rows, io.width))
    if (note) io.err(note)
  }
  return EXIT.ok
}
