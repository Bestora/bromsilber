// What happens to files from outside: photos go on the roll, films on the shelf, anything else is named.
import type { LibraryStore, RollStore, ViewName } from '../contracts.ts'
import { kindOf } from './formats.ts'
import type { IncomingBatch } from './incoming.ts'

export interface Destinations {
  roll: Pick<RollStore, 'add' | 'open'>
  library: Pick<LibraryStore, 'importFilm' | 'film'>
  darkroom: { view: ViewName }
  /** A message from `platform.json`. */
  say: (key: string, values?: Record<string, string | number>) => void
  /** A message that already is a sentence, e.g. why a film file was refused. */
  report: (text: string) => void
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function routeIncoming(batch: IncomingBatch, { roll, library, darkroom, say, report }: Destinations): Promise<void> {
  if (batch.problem) say(batch.problem === 'empty' ? 'platform.incoming.emptyShare' : 'platform.incoming.failedShare')

  const photos: File[] = []
  const strangers: File[] = []
  for (const file of batch.files) {
    const kind = kindOf(file)
    if (kind === 'raw' || kind === 'image') photos.push(file)
    else if (kind === 'unsupported') strangers.push(file)
    else {
      try {
        const id = await library.importFilm(file)
        say('platform.incoming.filmAdded', { name: library.film(id)?.name ?? file.name })
      } catch (error) {
        // The library says which file and what is wrong with it.
        report(reason(error))
      }
    }
  }

  if (strangers.length === 1) say('platform.incoming.unsupported', { name: strangers[0].name })
  else if (strangers.length > 1) say('platform.incoming.unsupportedMany', { count: strangers.length })

  let ids: string[] = []
  try {
    if (photos.length) ids = await roll.add(photos)
  } catch (error) {
    report(reason(error))
  }
  // Refused files too: trying them again at every start would help nobody.
  batch.kept?.()

  try {
    // One picture: straight into the darkroom. Several: look at them on the light table first.
    if (ids.length === 1) {
      await roll.open(ids[0])
      darkroom.view = 'darkroom'
    } else if (ids.length > 1) darkroom.view = 'roll'
  } catch (error) {
    report(reason(error))
  }
}
