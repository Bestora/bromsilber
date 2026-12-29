import { nextTick, type Directive } from 'vue'

type Field = HTMLInputElement | HTMLTextAreaElement
type Value = string | number | undefined

const text = (value: Value) => (value === undefined ? '' : String(value))
const current = new WeakMap<Field, string>()

function write(field: Field, value: Value) {
  current.set(field, text(value))
  field.value = text(value)
}

/**
 * `v-committed="value"`, for a text field whose value is taken over on `change`, when somebody is done with it.
 *
 * Vue writes a bound `:value` back into the field whenever anything else in the component changes, say because a result has come in, and
 * the letters typed so far are gone. This writes only when the value itself has changed, and once more after `change`, so that the field
 * then shows what was taken over: trimmed, limited, or the old value when the new one was refused.
 */
export const vCommitted: Directive<Field, Value> = {
  beforeMount(field, { value }) {
    write(field, value)
    field.addEventListener('change', () => void nextTick(() => (field.value = current.get(field) ?? '')))
  },
  updated(field, { value, oldValue }) {
    if (value !== oldValue) write(field, value)
  },
}
