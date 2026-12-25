import { describe, expect, it } from 'vitest'
import de from '../locales/de/platform.json' with { type: 'json' }
import en from '../locales/en/platform.json' with { type: 'json' }
import { ANSWERS, chooseNotice, NOTICE_TEXT, type Situation } from './notice.ts'

const quiet: Situation = { needRefresh: false, developing: false, installWay: 'prompt', installSnoozed: false, photos: 1, view: 'roll' }
const say = (change: Partial<Situation>) => chooseNotice({ ...quiet, ...change })

describe('what the system says', () => {
  it('offers to install on the roll, once there is a picture, unless told not to', () => {
    expect(say({})).toBe('install')
    expect(say({ installWay: 'ios' })).toBe('ios')
    for (const change of [{ photos: 0 }, { view: 'darkroom' }, { view: 'lab' }, { installSnoozed: true }, { installWay: 'none' }] as const)
      expect(say(change), JSON.stringify(change)).toBeUndefined()
  })

  it('announces a new version anywhere, ahead of the offer', () => {
    expect(say({ needRefresh: true, view: 'darkroom', photos: 0 })).toBe('update')
    expect(say({ needRefresh: true, developing: true })).toBe('update-busy')
  })

  it('puts waiting first while a picture develops', () => {
    expect(ANSWERS.update[0]).toMatchObject({ says: 'accept', kind: 'primary' })
    expect(ANSWERS['update-busy'][0]).toMatchObject({ says: 'later', kind: 'primary' })
  })

  it('has every sentence and button in both languages', () => {
    const keys = [...Object.values(NOTICE_TEXT), ...Object.values(ANSWERS).flat().map(a => a.text), 'platform.notice']
    for (const key of keys) {
      expect(en, key).toHaveProperty([key])
      expect(de, key).toHaveProperty([key])
    }
    expect(Object.keys(de)).toEqual(Object.keys(en))
  })
})
