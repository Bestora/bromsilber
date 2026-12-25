import { describe, expect, it } from 'vitest'
import { inkOn } from './theme.ts'

describe('ink on a film box colour', () => {
  it('picks what reads', () => {
    expect(inkOn('#ffcc00')).toBe('#000000')
    expect(inkOn('#fff')).toBe('#000000')
    expect(inkOn('#1b3a2f')).toBe('#ffffff')
    expect(inkOn('rebeccapurple')).toBeUndefined()
  })
})
