/**
 * The sample scenes of `public/scenes` as pictures on the roll. A scene file holds scene light in floating point and goes onto the
 * roll as it is: the engine reads it with its whole range, which is what makes lamps glow on film.
 */
import { SCENE_IDS, sceneUrl, type SceneId } from '../../../../../tools/scenes/load.ts'

/** The night street first: its lamps and signs show halation, which no ordinary JPEG can. */
const PREFERRED: readonly SceneId[] = ['night', 'landscape', 'interior']

/** Where there is a finer version, it is the one people get to zoom into. */
const addressOf = (id: SceneId) => sceneUrl(id, { base: import.meta.env?.BASE_URL ?? '/', large: true })

/** The scene to offer, or nothing when the app was built without scenes. */
export async function findSample(): Promise<SceneId | undefined> {
  for (const id of [...PREFERRED, ...SCENE_IDS.filter(s => !PREFERRED.includes(s))]) {
    try {
      const response = await fetch(addressOf(id), { method: 'HEAD' })
      // A development server answers unknown addresses with the start page.
      if (response.ok && !response.headers.get('content-type')?.includes('text/html')) return id
    } catch {
      return undefined
    }
  }
  return undefined
}

export async function sceneFile(id: SceneId): Promise<File> {
  const response = await fetch(addressOf(id))
  if (!response.ok) throw new Error(`sample scene ${id}: HTTP ${response.status}`)
  return new File([await response.blob()], `sample-${id}.bin`)
}
