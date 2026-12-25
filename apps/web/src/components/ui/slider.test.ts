import { describe, expect, it } from 'vitest'
import { decimalsOf, fieldScale, filled, keyValue, nearestIndex, parseNumber, snap } from './slider.ts'

describe('snap', () => {
  it('keeps thirds of a stop exact enough to reach zero and the ends', () => {
    let value = -3
    for (let i = 0; i < 9; i++) value = snap(value + 1 / 3, -3, 3, 1 / 3)
    expect(value).toBe(0)
    expect(snap(2.9, -3, 3, 1 / 3)).toBe(3)
  })
  it('counts from zero in bipolar ranges and from min otherwise', () => {
    expect(snap(0.1, -2.5, 4, 1)).toBe(0)
    expect(snap(-9, -2.5, 4, 1)).toBe(-2.5)
    expect(snap(5.9, 1, 15, 2)).toBe(5)
  })
  it('clamps without a step', () => expect(snap(7, 0, 5, 0)).toBe(5))
})

describe('filled', () => {
  it('starts at zero when the range has both signs', () => expect(filled(-1, -2, 2)).toEqual({ from: 0.25, to: 0.5 }))
  it('starts at the left otherwise', () => expect(filled(5, 0, 10)).toEqual({ from: 0, to: 0.5 }))
})

describe('keyValue', () => {
  it('moves by one step, by ten with shift', () => {
    expect(keyValue('ArrowRight', false, 0, -5, 5, 0.1)).toBe(0.1)
    expect(keyValue('ArrowLeft', true, 0, -5, 5, 0.1)).toBe(-1)
    expect(keyValue('End', false, 0, -5, 5, 0.1)).toBe(5)
    expect(keyValue('a', false, 0, -5, 5, 0.1)).toBeUndefined()
  })
})

describe('parseNumber', () => {
  it.each([
    ['1,5', 1.5], ['-0.3', -0.3], ['−⅔', -2 / 3], ['+1⅓', 4 / 3], ['1 1/3', 4 / 3], ['1/250', 0.004], ['2/3', 2 / 3],
    ['6.5 µm', 6.5], ['20 °C', 20], ['.5', 0.5], ['+2 stops', 2], ['1/125 s', 0.008],
  ])('reads %s', (text, value) => expect(parseNumber(text)).toBeCloseTo(value, 10))
  it.each(['', 'abc', '1..2', '--1', '1/0', 'µm', '1 2'])('rejects "%s"', text => expect(parseNumber(text)).toBeUndefined())
})

describe('decimalsOf', () => {
  it('matches the step', () => expect([1, 0.5, 0.1, 0.01, 1 / 3].map(decimalsOf)).toEqual([0, 1, 1, 2, 2]))
})

describe('fieldScale', () => {
  it('reads typed numbers as percent when the readout shows percent', () => {
    expect(fieldScale(v => `${Math.round(v * 100)}%`, 0.6, 1)).toBe(100)
    expect(fieldScale(v => `${Math.round(v * 100)} %`, -1, 0)).toBe(100)
  })
  it('leaves other readouts alone', () => {
    expect(fieldScale(v => `${v}`, 0, 100)).toBe(1)
    expect(fieldScale(v => `${v}%`, 0, 100)).toBe(1)
    expect(fieldScale(v => `1/${Math.round(1 / v)} s`, 0.001, 0.5)).toBe(1)
  })
})

describe('nearestIndex', () => {
  it('finds a third of a stop that was computed another way', () => expect(nearestIndex([0, 1 / 3, 2 / 3], 0.667)).toBe(2))
  it('finds words exactly and falls back to the first', () => {
    expect(nearestIndex(['a', 'b'], 'b')).toBe(1)
    expect(nearestIndex(['a', 'b'], 'c')).toBe(0)
  })
})
