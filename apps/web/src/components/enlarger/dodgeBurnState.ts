/** Shared between the list in the panel and the outlines on the picture. */
import { reactive } from 'vue'

export const dodgeBurn = reactive({
  /** Index in `output.local`. */
  selected: -1,
  /** Are the outlines drawn on the picture? */
  outlines: true,
})
