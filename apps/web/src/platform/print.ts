// Printing a finished picture on a given paper. The desktop shell prints natively with the exact page size; the
// browser uses its print dialog (packages/printing/src/browser-print.ts).
import { printPage, type PrintMedium } from '@bromsilber/printing/browser-print'
import { desktopBridge } from './desktop.ts'

export type { PrintMedium }

/** Resolves once the dialog is up (browser) or the job is sent (desktop); false when cancelled in the desktop dialog. */
export async function printPicture(blob: Blob, medium: PrintMedium): Promise<boolean> {
  const desktop = desktopBridge()
  if (!desktop) {
    await printPage(blob, medium)
    return true
  }
  const { widthMm, heightMm, printWidthMm, printHeightMm, printTopMm } = medium
  return desktop.print({ data: await blob.arrayBuffer(), mimeType: blob.type, widthMm, heightMm, printWidthMm, printHeightMm, printTopMm })
}
