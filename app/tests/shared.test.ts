import { describe, expect, it } from 'vitest'
import { formatETB, humanize, orderPlaceLabel } from '@/lib/format'
import { orderPlaceLabel as utilsOrderPlaceLabel } from '@/lib/utils'
import { menuUnitPrice, orderTotal } from '@/lib/ordering/order-line'

describe('till money and labels (shared with web)', () => {
  it('formats money the same as the web app', () => {
    expect(formatETB(18420)).toBe('18,420 ETB')
    expect(formatETB('517.5')).toBe('517.50 ETB')
    expect(formatETB(undefined)).toBe('0 ETB')
  })
  it('has the same labels as the web app', () => {
    expect(humanize('cbe_birr')).toBe('CBE Birr')
    expect(humanize('admin.sign_in')).toBe('Platform admin signed in')
  })
  it('names the order place the same from both imports', () => {
    for (const o of [{ table_number: 3 }, { meta: { no_table: true } }, {}]) {
      expect(utilsOrderPlaceLabel(o)).toBe(orderPlaceLabel(o))
    }
    expect(orderPlaceLabel({ meta: { no_table: true } })).toBe('No table')
  })
})

describe('till cart total', () => {
  // The cashier screen shows orderTotal(...).toFixed(2); this is the old
  // formula it replaced, so the screen must show exactly the same text.
  type Item = { price: string; quantity: number }
  const oldTotal = (items: Item[]) =>
    items.reduce((sum, item) => sum + parseFloat(item.price) * item.quantity, 0).toFixed(2)
  const newTotal = (items: Item[]) =>
    orderTotal(items.map((i) => ({ unit_price: menuUnitPrice(i.price), quantity: i.quantity }))).toFixed(2)

  const cases: Item[][] = [
    [],
    [{ price: '45.50', quantity: 3 }],
    [{ price: '0.10', quantity: 3 }, { price: '60', quantity: 2 }],
    [{ price: '12.49', quantity: 7 }, { price: '100.005', quantity: 1 }],
  ]
  it.each(cases)('matches the old formula (case %#)', (...items) => {
    expect(newTotal(items)).toBe(oldTotal(items))
  })
})
