/** Everything the lab needs from the rest of the app, handed in by the view (and by the playground with stand-ins). */
import type { FilmCurves, FilmIssue } from '@bromsilber/engine/contracts'
import type { FilmStock } from '@bromsilber/engine/types/film'

export type Scene = 'portrait' | 'night' | 'landscape' | 'chart' | 'current'

export interface LabServices {
  /** Built-in and own films to start from. */
  films: () => FilmStock[]
  validate(film: FilmStock): FilmIssue[]
  curves(film: FilmStock): Promise<FilmCurves>
  sample(film: FilmStock, options: { scene: Scene; width: number; height: number }): Promise<ImageBitmap | undefined>
  /** Is this a film the user saved (and may replace by saving again)? */
  isOwn(id: string): boolean
  /** Saves an own film and returns its id. */
  save(film: FilmStock): Promise<string>
  /** Reads a `.film.json` file, validated, and returns the film. */
  open(file: File): Promise<FilmStock>
  /** Is there an open photo that the test picture can show? */
  hasPhoto(): boolean
  /** Put a saved film on the open photo and go there. */
  useOnPhoto?(id: string): void
  close(): void
}
