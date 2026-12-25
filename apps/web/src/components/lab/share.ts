/** Hand a film to somebody else as a `.film.json` file. */
import type { FilmStock } from '@bromsilber/engine/types/film'

export const fileName = (film: FilmStock): string =>
  `${film.name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'film'}.film.json`

export const filmFile = (film: FilmStock): File => new File([JSON.stringify(film, null, 2)], fileName(film), { type: 'application/json' })

/** The system's share sheet where it takes files (phones), a download everywhere else. Says which it was. */
export async function shareFilm(film: FilmStock): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = filmFile(film)
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ files: [file], title: film.name })
      return 'shared'
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(file)
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'saved'
}
