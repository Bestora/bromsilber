/** "Choose the file again": the way out when the original of a frame is gone. Call from a click. */
import { pickFiles } from '../components/shell/pickFiles.ts'
import { useToasts } from '../components/ui/useToasts.ts'
import type { RollStore } from '../contracts.ts'

export function chooseOriginal(roll: Pick<RollStore, 'replaceOriginal'>, id: string): void {
  pickFiles(([file]) => {
    roll.replaceOriginal(id, file).catch(error => useToasts().show({ text: error instanceof Error ? error.message : String(error) }))
  })
}
