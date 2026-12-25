import { describe, expect, it } from 'vitest'
import { stemOf } from '../../stores/pairing.ts'
import { planImport } from './import.ts'

const jpeg = [0xff, 0xd8, 0xff, 0xe1]
const tiff = [0x49, 0x49, 0x2a, 0x00]
const file = (name: string, bytes: number[] = jpeg, type = '') => new File([new Uint8Array(bytes)], name, { type })
const names = (files: File[]) => files.map(f => f.name)

describe('planImport', () => {
  it('takes pictures in camera order', async () => {
    const plan = await planImport([file('IMG_10.CR3', [0, 0, 0, 24, 102, 116, 121, 112, 99, 114, 120, 32]), file('IMG_9.dng', tiff), file('scan.tif', tiff)])
    expect(names(plan.pictures)).toEqual(['IMG_9.dng', 'IMG_10.CR3', 'scan.tif'])
    expect(plan.rejected).toEqual([])
  })
  it('says why a file is not taken', async () => {
    const plan = await planImport([file('clip.MOV'), file('notes.pdf'), file('empty.nef', []), file('broken.jpg', [0, 0, 0, 0]), file('IMG_1.HEIC', [0, 0, 0, 24])])
    expect(Object.fromEntries(plan.rejected.map(r => [r.name, r.reason]))).toEqual({
      'clip.MOV': 'video', 'notes.pdf': 'unsupported', 'empty.nef': 'empty', 'broken.jpg': 'damaged', 'IMG_1.HEIC': 'heic',
    })
    expect(plan.pictures).toEqual([])
  })
  it('passes over side files of a folder without a word', async () => {
    const plan = await planImport([file('IMG_1.xmp'), file('.DS_Store'), file('package.json'), file('my.film.json'), file('IMG_1.dng', tiff)], { folder: true })
    expect(plan.rejected).toEqual([])
    expect(names(plan.films)).toEqual(['my.film.json'])
    expect(names(plan.pictures)).toEqual(['IMG_1.dng'])
  })
  it('takes the RAW of a RAW + JPEG pair, also the way Pixel names them', async () => {
    const plan = await planImport([file('PXL_1.RAW-01.COVER.jpg'), file('PXL_1.RAW-02.ORIGINAL.dng', tiff), file('DSC_2.JPG'), file('DSC_2.NEF', tiff), file('other.jpg')])
    expect(names(plan.pictures)).toEqual(['DSC_2.NEF', 'other.jpg', 'PXL_1.RAW-02.ORIGINAL.dng'])
    expect(names(plan.twins)).toEqual(['DSC_2.JPG', 'PXL_1.RAW-01.COVER.jpg'])
    expect(stemOf('PXL_1.RAW-01.MP.COVER.jpg')).toBe('pxl_1')
  })
  it('accepts HEIC where the browser can read it', async () => {
    expect((await planImport([file('IMG_1.heic', [0, 0, 0, 24])], { heic: true })).pictures).toHaveLength(1)
  })
})
