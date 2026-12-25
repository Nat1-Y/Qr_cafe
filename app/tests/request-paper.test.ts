import { describe, expect, it, vi } from 'vitest'
import { requestPaperBlocks } from '@/utils/receipt/request-paper'
import { itemsSoldBlocks } from '@/utils/receipt/items-sold-blocks'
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

  it('items sold from the owner: the same paper as the cashier prints', () => {
    const rows = [{ item: 'Macchiato', qty: 2, money: 60 }, { item: 'Tea', qty: 1, money: 25 }]
    const sold = {
      period: '25/12/2026',
      filter: 'All sections',
      sections: [
        { section: 'Coffee', rows, qty: 3, money: 85 },
        { section: 'Kitchen1', rows: [{ item: 'Shiro', qty: 1, money: 180 }], qty: 1, money: 180 },
      ],
      qty: 4,
      money: 265,
      orders: 1,
    }
    const paper = { title: 'Items sold', time: one.time, parts: [], sold }
    const lines = texts(paper)
    expect(lines).toEqual(expect.arrayContaining(['25/12/2026', 'Coffee', 'Macchiato|2|60.00', 'Total|3|85.00', 'All total|4|265.00']))
    const cashier = itemsSoldBlocks(sold, { periodLabel: sold.period, sectionLabel: sold.filter, sectionName: (k) => k }, 'x')
    expect(requestPaperBlocks(paper)).toHaveLength(cashier.length)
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
