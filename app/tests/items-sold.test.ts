import { describe, expect, it } from 'vitest'
import { daysOf, itemsSold } from '@/lib/items-sold'
import { sectionFinder } from '@/lib/sections'

const find = sectionFinder(new Map([['m-tea', 'coffee']]))
const today = { from: '2026-12-23', to: '2026-12-23' }
const at = '2026-12-23T09:00:00'

const order = (id: string, extra: any = {}) => ({
  id,
  status: 'pending',
  payment_status: 'pending',
  created_at: at,
  items: [
    { name: 'Macchiato', main_category: 'Coffee', quantity: 2, subtotal: 60 },
    { name: 'Tea', menu_item_id: 'm-tea', quantity: 1, unit_price: 25 },
    { name: 'Shiro', main_category: 'kitchen1', quantity: 1, subtotal: 180 },
  ],
  ...extra,
})
const sectionPay = (orderId: string, department: string, amount: number) => ({
  id: `p-${orderId}-${department}`, order_id: orderId, amount, status: 'paid', meta: { scope: 'department', department },
})

describe('items sold', () => {
  it('counts a whole paid order, by section', () => {
    const r = itemsSold([order('o1', { payment_status: 'paid' })], [], find, today)
    expect(r.orders).toBe(1)
    expect(r.qty).toBe(4)
    expect(r.money).toBe(265)
    const coffee = r.sections.find((s) => s.section === 'coffee')!
    expect(coffee.rows.map((x) => [x.item, x.qty, x.money])).toEqual([['Macchiato', 2, 60], ['Tea', 1, 25]])
  })

  it('counts a section paid on its own, not the open sections', () => {
    const r = itemsSold([order('o1')], [sectionPay('o1', 'coffee', 85)], find, today)
    expect(r.sections.map((s) => s.section)).toEqual(['coffee'])
    expect(r.money).toBe(85)
  })

  it('leaves out unpaid, cancelled and other-day orders', () => {
    const r = itemsSold(
      [order('o1'), order('o2', { status: 'cancelled', payment_status: 'paid' }), order('o3', { payment_status: 'paid', created_at: '2026-12-22T09:00:00' })],
      [],
      find,
      today,
    )
    expect(r.orders).toBe(0)
    expect(r.sections).toEqual([])
  })

  it('shows one section only when picked', () => {
    const r = itemsSold([order('o1', { payment_status: 'paid' })], [], find, today, 'kitchen1')
    expect(r.sections.map((s) => s.section)).toEqual(['kitchen1'])
    expect(r.money).toBe(180)
  })

  it('shows one item only when asked', () => {
    const r = itemsSold([order('o1', { payment_status: 'paid' })], [], find, today, 'all', { only: (n) => n === 'Tea' })
    expect(r.sections.flatMap((s) => s.rows.map((x) => x.item))).toEqual(['Tea'])
    expect([r.qty, r.money, r.orders]).toEqual([1, 25, 1])
  })

  it('lists an item under its menu section of today, but keeps the section it was paid in', () => {
    // Coffee was moved to Bar2 on the menu after this order.
    const now = (it: any) => (find(it) === 'coffee' ? 'bar2' : find(it))
    const r = itemsSold([order('o1')], [sectionPay('o1', 'coffee', 85)], find, today, 'bar2', { showIn: now })
    expect(r.sections.map((s) => s.section)).toEqual(['bar2'])
    expect([r.money, r.orders]).toEqual([85, 1])
  })

  it('counts what is not paid yet only when asked, and never cancelled orders', () => {
    const r = itemsSold([order('o1'), order('o2', { status: 'cancelled' })], [], find, today, 'all', { withUnpaid: true })
    expect([r.qty, r.money, r.orders]).toEqual([4, 265, 0])
  })

  it('a whole-order payment makes it paid', () => {
    const r = itemsSold([order('o1')], [{ id: 'p1', order_id: 'o1', status: 'paid', amount: 265 }], find, today)
    expect(r.money).toBe(265)
  })
})

describe('date choices', () => {
  const now = new Date(2026, 11, 23, 15) // Wednesday
  it('works out the days', () => {
    expect(daysOf('today', now)).toEqual({ from: '2026-12-23', to: '2026-12-23' })
    expect(daysOf('yesterday', now)).toEqual({ from: '2026-12-22', to: '2026-12-22' })
    expect(daysOf('week', now)).toEqual({ from: '2026-12-21', to: '2026-12-23' })
    expect(daysOf('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-23' })
    expect(daysOf('custom', now, { day: '2026-12-10' })).toEqual({ from: '2026-12-10', to: '2026-12-10' })
    expect(daysOf('range', now, { from: '2026-12-20', to: '2026-12-05' })).toEqual({ from: '2026-12-05', to: '2026-12-20' })
  })
})
