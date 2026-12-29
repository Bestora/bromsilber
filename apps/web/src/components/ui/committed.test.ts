// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { vCommitted } from './committed.ts'

function field() {
  const name = ref('Duo 100'), result = ref(0)
  const commit = (event: Event) => {
    const typed = (event.target as HTMLInputElement).value.trim()
    if (typed) name.value = typed.slice(0, 12)
  }
  const wrapper = mount(defineComponent({
    directives: { committed: vCommitted },
    setup: () => ({ name, result, commit }),
    template: '<p>{{ result }}</p><input v-committed="name" type="text" @change="commit">',
  }))
  return { name, result, input: wrapper.get('input'), element: wrapper.get('input').element }
}

describe('a text field that is taken over when somebody is done', () => {
  it('keeps the letters typed so far when something else on the page changes', async () => {
    const { result, element } = field()
    expect(element.value).toBe('Duo 100')
    element.value = 'Test emul'
    result.value++
    await nextTick()
    expect(element.value).toBe('Test emul')
  })

  it('takes a new value from outside, such as another film or an undo', async () => {
    const { name, element } = field()
    element.value = 'Test emul'
    name.value = 'Portra 400'
    await nextTick()
    expect(element.value).toBe('Portra 400')
  })

  it('shows what was taken over: trimmed, limited, or the old value', async () => {
    const { name, input, element } = field()
    element.value = '  Test emulsion 7 '
    await input.trigger('change')
    await nextTick()
    expect([name.value, element.value]).toEqual(['Test emulsio', 'Test emulsio'])
    element.value = '   '
    await input.trigger('change')
    await nextTick()
    expect([name.value, element.value]).toEqual(['Test emulsio', 'Test emulsio'])
  })
})
