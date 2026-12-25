import { describe, expect, it, vi } from 'vitest'
import { requestPaperBlocks } from '@/utils/receipt/request-paper'
import type { Paper } from '@/lib/shared/paper'

// The real one reads the local database.
vi.mock('@/lib/tenant-brand', () => ({ brandName: () => 'Buna' }))

const whisky = { name: 'Black Label', quantity: 85, unit: 'shot', big_unit: 'bottle', per_big: 40, asked: 120 }
const one: Paper = {
  title: 'Item request',
  time: '2026-12-25T09:00:00Z',
  parts: [{ number: 12, time: '2026-12-25T09:00:00Z', info: [{ label: 'From store', value: 'Bar 2' }], items: [whisky], note: 'Hurry' }],
  sign: ['Given by', 'Taken by'],
}
const texts = (p: Paper) => requestPaperBlocks(p).flatMap((b) => ('text' in b ? [b.text] : 'cells' in b ? [b.cells.join('|')] : []))

describe('request paper', () => {
  it('one request: number on top, items very big, bottles and shots, lines to sign', () => {
    const lines = texts(one)
    expect(lines).toContain('የእቃ ጥያቄ #12')
    expect(lines).toContain('የሚሰጠው ስቶር: Bar 2')
    expect(lines).toContain('Black Label|2 ጠርሙስ + 5 ሻት')
    expect(lines).toContain('የተጠየቀው 3 ጠርሙስ')
    expect(lines.filter((l) => l.includes('____'))).toHaveLength(2)
    expect(requestPaperBlocks(one).find((b) => b.kind === 'row')).toMatchObject({ bigCells: [0, 1] })
  })

  it('a list: every request under its own number, and long names are never cut', () => {
    const long = 'Johnnie Walker Double Black 12 years'
    const lines = texts({
      title: 'Requests',
      time: one.time,
      parts: [
        { ...one.parts[0], title: 'Item request' },
        { number: 13, title: 'Purchase request', info: [], items: [{ name: long, quantity: 2, unit: 'bottle' }] },
      ],
    })
    expect(lines).toContain('የእቃ ጥያቄ #12')
    expect(lines).toContain('የግዢ ጥያቄ #13')
    expect(lines).toContain(long)
    expect(lines).toContain('|2 ጠርሙስ')
  })
})
