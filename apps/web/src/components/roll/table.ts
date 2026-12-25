/** How the person has set up the light table: kept while the app is open, so that coming back from the darkroom changes nothing. */
import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import type { SaveProblem } from '../../contracts.ts'
import { local } from '../../stores/services.ts'

export type TableMode = 'strips' | 'prints'

const MODE_KEY = 'bromsilber.roll.mode'

export const useTable = defineStore('roll-table', () => {
  const mode = ref<TableMode>(local.get(MODE_KEY) === 'prints' ? 'prints' : 'strips')
  watch(mode, value => local.set(MODE_KEY, value), { flush: 'sync' })

  const selected = shallowRef<Set<string>>(new Set())
  /** Selection mode on touch screens: a tap marks instead of opening. */
  const selecting = ref(false)
  /** Frame number whose recipe was copied here, for the messages. */
  const copiedFrom = ref<string>()
  const scroll = ref(0)
  /** The warning about saving that the person has put away. */
  const closedNotice = ref<SaveProblem>()

  function clear(): void {
    selected.value = new Set()
    selecting.value = false
  }

  return { mode, selected, selecting, copiedFrom, scroll, closedNotice, clear }
})
