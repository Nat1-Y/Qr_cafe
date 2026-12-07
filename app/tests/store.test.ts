import { describe, expect, it } from 'vitest'
import {
  countLow,
  keptAt,
  minAt,
  overallMin,
  placeStats,
  qtyAt,
  toPlace,
  totalQty,
  type StockItemLike,
  type StorePlace,
} from '@/components/store/store-stock'
import { isStorePath, placeTones, qtyText, stockStatus, storePalette } from '@/components/store/store-theme'
import { moveSlip, stockListRows } from '@/utils/receipt/store-receipts'

const main: StorePlace = { id: 'main', name: 'Main store', is_default: true }
const kitchen: StorePlace = { id: 'kit', name: 'Kitchen' }

const sugar: StockItemLike = {
  id: 's',
  name: 'Sugar',
  base_unit: 'g',
  unit: 'kg bag',
  pieces_per_unit: 1000,
  min_quantity: 5000,
  stock_by_location: [
    { location_id: 'main', quantity: 1500 },
    { location_id: 'kit', quantity: '2300' },
  ],
}
const milk: StockItemLike = {
  id: 'm',
  name: 'Milk',
  base_unit: 'l',
  min_quantity_mode: 'per_location',
  stock_by_location: [
    { location_id: 'main', quantity: 10, min_quantity: 4 },
    { location_id: 'kit', quantity: 1, min_quantity: 2 },
  ],
}
// No locations yet: it belongs to the main store.
const cups: StockItemLike = { id: 'c', name: 'Cups', min_quantity: 0 }

describe('Store stock sums', () => {
  it('reads amounts per place and in total', () => {
    expect(qtyAt(sugar, 'kit')).toBe(2300)
    expect(qtyAt(sugar, 'nowhere')).toBe(0)
    expect(totalQty(sugar)).toBe(3800)
    expect(totalQty(cups)).toBe(0)
  })

  it('uses the right warning level', () => {
    expect(overallMin(sugar)).toBe(5000)
    expect(overallMin(milk)).toBe(6)
    expect(minAt(sugar, main)).toBe(5000)
    expect(minAt(sugar, kitchen)).toBe(0)
    expect(minAt(milk, kitchen)).toBe(2)
  })

  it('counts items running low', () => {
    expect(countLow([sugar, milk, cups])).toBe(1)
  })

  it('puts items with no places in the main store', () => {
    expect(keptAt(cups, main)).toBe(true)
    expect(keptAt(cups, kitchen)).toBe(false)
    expect(keptAt(sugar, kitchen)).toBe(true)
  })

  it('adds up each place', () => {
    const stats = placeStats([main, kitchen], [sugar, milk, cups])
    expect(stats.main).toEqual({ totalItems: 3, inStock: 2, lowStock: 1 })
    expect(stats.kit).toEqual({ totalItems: 2, inStock: 2, lowStock: 1 })
  })

  it('maps a location from the inventory screens', () => {
    expect(toPlace({ id: 1, name: 'Bar', type: 'retail', is_default: false, active: true })).toEqual({
      id: 1,
      name: 'Bar',
      slug: undefined,
      kind: 'retail',
      is_default: false,
      active: true,
    })
  })
})

describe('Store look', () => {
  it('keeps each place colour when a new place is added', () => {
    const before = placeTones([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
    const after = placeTones([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }])
    expect(after.a).toBe(before.a)
    expect(after.b).toBe(before.b)
    expect(after.c).toBe(before.c)
  })

  it('gives different colours while there are enough', () => {
    const ids = storePalette.map((_, i) => ({ id: `place-${i}` }))
    const used = new Set(Object.values(placeTones(ids)))
    expect(used.size).toBe(storePalette.length)
  })

  it('names the stock status', () => {
    expect(stockStatus(0, 5)).toBe('empty')
    expect(stockStatus(2, 5)).toBe('low')
    expect(stockStatus(9, 5)).toBe('ok')
    expect(stockStatus(2, 0)).toBe('ok')
  })

  it('writes amounts short', () => {
    expect(qtyText(2.5)).toBe('2.5')
    expect(qtyText(1 / 3)).toBe('0.33')
    expect(qtyText(Number.NaN)).toBe('0')
  })

  it('knows the Store pages', () => {
    expect(isStorePath('/dashboard/store')).toBe(true)
    expect(isStorePath('/dashboard/inventory/history')).toBe(true)
    expect(isStorePath('/dashboard/orders')).toBe(false)
  })
})

describe('Store slips', () => {
  it('lists the same items as the screen, A to Z', () => {
    const rows = stockListRows(main, [sugar, milk, cups])
    expect(rows.map((r) => r.name)).toEqual(['Cups', 'Milk', 'Sugar'])
    expect(rows[2]).toEqual({ name: 'Sugar', amount: '1500 g', packs: '1.50 kg bag' })
    expect(rows[0]).toEqual({ name: 'Cups', amount: '0 pcs', packs: '—' })
    expect(stockListRows(kitchen, [sugar, milk, cups]).map((r) => r.name)).toEqual(['Milk', 'Sugar'])
  })

  it('matches places when ids are numbers on one side', () => {
    const item: StockItemLike = { id: 1, name: 'Tea', stock_by_location: [{ location_id: 7, quantity: 3 }] }
    expect(stockListRows({ id: '7', name: 'Bar' }, [item])[0].amount).toBe('3 pcs')
  })

  it('prints one copy for each place, with what is there now', () => {
    const slip = moveSlip(
      { id: 'x', from_location_id: 'main', to_location_id: 'kit', items: [{ inventory_item_id: 's', quantity: 500 }] },
      [sugar],
      [main, kitchen],
    )
    expect(slip.from).toBe('Main store')
    expect(slip.to).toBe('Kitchen')
    expect(slip.copies.map((c) => c.title)).toEqual(['Copy for Main store', 'Copy for Kitchen'])
    expect(slip.copies[0].rows[0]).toEqual({ name: 'Sugar', moved: '500 g (0.50 kg bag)', balance: '1500 g (1.50 kg bag)' })
    expect(slip.copies[1].rows[0].balance).toBe('2300 g (2.30 kg bag)')
  })

  it('uses names the server sends when the item or place is unknown', () => {
    const slip = moveSlip(
      {
        from_location_name: 'Back room',
        to_location_name: 'Bar',
        items: [{ inventory_item_id: 'gone', quantity: 2, item_name: 'Old beans' }],
      },
      [],
    )
    expect(slip.copies[0].title).toBe('Copy for Back room')
    expect(slip.copies[1].rows[0]).toEqual({ name: 'Old beans', moved: '2 pcs', balance: '0 pcs' })
  })
})
