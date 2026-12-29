import { describe, expect, it } from 'vitest'
import { difference, impression, opposite, type Trait } from './difference.ts'

const picture = (...colours: [number, number, number][]) => impression(Uint8ClampedArray.from(colours.flatMap(c => [...c, 255])))
const plain = picture([60, 60, 60], [120, 120, 120], [180, 180, 180])

describe('what sets two pictures apart, in words', () => {
  it.each<[string, [number, number, number][], Trait]>([
    ['more light', [[90, 90, 90], [150, 150, 150], [210, 210, 210]], 'brighter'],
    ['less light', [[35, 35, 35], [90, 90, 90], [145, 145, 145]], 'darker'],
    ['black and white instead of greys', [[10, 10, 10], [120, 120, 120], [235, 235, 235]], 'harder'],
    ['greys only', [[100, 100, 100], [120, 120, 120], [140, 140, 140]], 'softer'],
  ])('%s: %s', (_, colours, word) => {
    expect(difference(picture(...colours), plain)[0]).toBe(word)
    expect(difference(plain, picture(...colours))[0]).toBe(opposite(word))
  })

  it('names the colour a picture leans to', () => {
    const warm = picture([70, 60, 40], [132, 120, 90], [192, 180, 145]), blue = picture([52, 60, 80], [108, 120, 150], [168, 180, 210])
    expect(difference(warm, blue)).toContain('warmer')
    expect(difference(blue, warm)).toContain('cooler')
    expect(difference(picture([72, 55, 66], [135, 114, 127], [195, 174, 187]), plain)).toContain('pinker')
    expect(difference(picture([200, 40, 40], [40, 160, 60], [40, 60, 200]), picture([140, 100, 100], [100, 130, 105], [100, 105, 140]))).toContain('richer')
  })

  it('speaks of brightness last: everybody sees it, and can set it for every film', () => {
    const darkAndWarm = picture([44, 30, 10], [95, 75, 45], [150, 125, 88])
    expect(difference(darkAndWarm, plain).sort()).toEqual(['richer', 'warmer'])
    // With one thing else to say there is room for it.
    expect(difference(picture([10, 10, 10], [80, 80, 80], [170, 170, 170]), plain)).toEqual(['harder', 'darker'])
  })

  it('says two things at most, and nothing about two pictures that are the same', () => {
    expect(difference(plain, plain)).toEqual([])
    expect(difference(picture([200, 60, 20], [250, 200, 120], [90, 30, 10]), plain).length).toBe(2)
  })

  it('has an opposite for every word', () => {
    for (const word of ['brighter', 'harder', 'richer', 'warmer', 'pinker'] as Trait[]) {
      expect(opposite(word)).not.toBe(word)
      expect(opposite(opposite(word))).toBe(word)
    }
  })
})
