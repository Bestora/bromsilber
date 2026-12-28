// The page that is printed: nothing but the picture, at an exact size. No Electron here, so it can be tested.

const mm = value => `${Math.round(value * 1000) / 1000}mm`

/** Checks what came from the window before any of it reaches the printer. */
export function checkJob(job) {
  const { data, mimeType, widthMm, heightMm, printWidthMm = widthMm, printHeightMm = heightMm, printTopMm } = job ?? {}
  if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) throw new Error('No picture to print.')
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') throw new Error('Only JPEG and PNG pictures can be printed.')
  for (const size of [widthMm, heightMm, printWidthMm, printHeightMm]) {
    if (!Number.isFinite(size) || size < 1 || size > 3000) throw new Error('The paper size must be between 1 mm and 3 m.')
  }
  if (printTopMm !== undefined && !(Number.isFinite(printTopMm) && printTopMm >= 0 && printTopMm < heightMm)) throw new Error('The margin must lie on the paper.')
  return { data, mimeType, widthMm, heightMm, printWidthMm, printHeightMm, printTopMm }
}

/** A landscape picture on a portrait sheet (or the other way round) turns the page. */
export const needsTurn = (paper, picture) =>
  picture.width !== picture.height && paper.widthMm !== paper.heightMm && (picture.width > picture.height) !== (paper.widthMm > paper.heightMm)

/** Options for webContents.print: the paper as the driver knows it, turned by the landscape switch. */
export const printOptions = (job, turn) => ({
  silent: false,
  printBackground: true,
  color: true,
  margins: { marginType: 'none' },
  scaleFactor: 100,
  landscape: turn,
  // Microns.
  pageSize: { width: Math.round(job.widthMm * 1000), height: Math.round(job.heightMm * 1000) },
})

export function printDocument(job, turn) {
  let { widthMm: width, heightMm: height, printWidthMm: printWidth, printHeightMm: printHeight } = job
  // Centred, unless the paper feed needs more room at one end.
  let x = (job.widthMm - job.printWidthMm) / 2
  let y = job.printTopMm ?? (job.heightMm - job.printHeightMm) / 2
  if (turn) [width, height, printWidth, printHeight, x, y] = [height, width, printHeight, printWidth, y, x]
  return `<!doctype html><html><head><meta charset="utf-8"><title>bromsilber print</title><style>
@page { size: ${mm(width)} ${mm(height)}; margin: 0 }
html, body { margin: 0; padding: 0; width: ${mm(width)}; height: ${mm(height)}; overflow: hidden }
img { position: absolute; left: ${mm(x)}; top: ${mm(y)}; width: ${mm(printWidth)}; height: ${mm(printHeight)}; object-fit: contain; -webkit-print-color-adjust: exact; print-color-adjust: exact }
</style></head><body><img alt="" src="picture"></body></html>`
}
