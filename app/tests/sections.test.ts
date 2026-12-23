import { describe, expect, it } from 'vitest'
import { isSectionPayment, orderForSections, orderToPay, sectionDues, sectionFinder, sectionKey, sectionPaymentsOf, sectionsNobodyHas, sectionsOfUser } from '@/lib/sections'

const find = sectionFinder(new Map([['m-tea', 'coffee']]))
const order = {
  id: 'o1',
  status: 'pending',
  payment_status: 'pending',
  total_amount: 235,
  items: [
    { name: 'Macchiato', main_category: 'Coffee', quantity: 1, subtotal: 30 },
    { name: 'Tea', menu_item_id: 'm-tea', quantity: 1, unit_price: 25 }, // made on a till, no section
    { name: 'Shiro', main_category: 'kitchen1', quantity: 1, subtotal: 180 },
  ],
}
const pay = (id: string, department: string, amount: number, extra = {}) => ({
  id, order_id: 'o1', amount, status: 'paid', meta: { scope: 'department', department }, ...extra,
})

describe('cashier sections', () => {
  it('reads the sections of a cashier, and no limit for everyone else', () => {
    expect(sectionsOfUser({ role: 'cashier', cashier_departments: ['Hot Drinks', 'hot_drinks', ''] })).toEqual(['hot-drinks'])
    expect(sectionsOfUser({ role: 'cashier', departments: ['bar1'] })).toEqual(['bar1'])
    expect(sectionsOfUser({ role: 'cashier', cashier_departments: [], departments: ['bar1'] })).toBeNull()
    expect(sectionsOfUser({ role: 'cashier' })).toBeNull()
    expect(sectionsOfUser({ role: 'admin', cashier_departments: ['bar1'] })).toBeNull()
    expect(sectionKey(' Bar 1 ')).toBe('bar-1')
  })

  it('shows a section cashier only their items and money', () => {
    const mine = orderToPay(order, ['coffee'], [], find)
    expect(mine.items.map((i: any) => i.name)).toEqual(['Macchiato', 'Tea'])
    expect(mine).toMatchObject({ total_amount: 55, other_sections: true, section_scoped: true })
    expect(orderToPay(order, ['bar1'], [], find)).toBeNull()
  })

  it('leaves an order alone for a main cashier until a section is paid, then shows what is left', () => {
    expect(orderToPay(order, null, [], find)).toBe(order)
    const rest = orderToPay(order, null, sectionPaymentsOf(order, [pay('p1', 'coffee', 55)]), find)
    expect(rest).toMatchObject({ total_amount: 180, already_paid: 55 })
    expect(rest.items.map((i: any) => i.name)).toEqual(['Shiro'])
  })

  it('counts a payment once when both the server and this till know it, and drops cancelled ones', () => {
    const known = { ...order, meta: { section_payments: [{ id: 'p1', department: 'coffee', amount: 55 }] } }
    expect(sectionPaymentsOf(known, [pay('p1', 'coffee', 55)])).toHaveLength(1)
    expect(sectionPaymentsOf(known, [pay('p1', 'coffee', 55, { status: 'cancelled' })])).toHaveLength(0)
    expect(sectionPaymentsOf(known, [pay('p2', 'bar1', 5, { order_id: 'other' })])).toHaveLength(1)
    expect(isSectionPayment({ amount: 1 })).toBe(false)
  })

  it('asks for items added after the section was paid', () => {
    const more = { ...order, items: [...order.items, { name: 'Latte', main_category: 'coffee', subtotal: 60 }] }
    const paid = [{ id: 'p1', department: 'coffee', amount: 55 }]
    expect(orderToPay(more, ['coffee'], paid, find)).toMatchObject({ total_amount: 60, already_paid: 55 })
    expect(orderToPay(order, ['coffee'], paid, find)).toBeNull()
  })

  it('shows an order as paid once the cashier’s own sections are paid', () => {
    const paid = [{ id: 'p1', department: 'coffee', amount: 55 }]
    expect(orderForSections(order, ['coffee'], paid, find)).toMatchObject({ payment_status: 'paid', total_amount: 55 })
    expect(orderForSections(order, ['kitchen1'], paid, find)).toMatchObject({ payment_status: 'pending', total_amount: 180 })
    expect(orderForSections({ ...order, payment_status: 'cancelled' }, ['coffee'], paid, find).payment_status).toBe('cancelled')
  })

  it('does not leave cents behind', () => {
    const items = [0.1, 0.2].map((subtotal) => ({ main_category: 'bar1', subtotal }))
    expect(sectionDues(items, [{ id: 'x', department: 'bar1', amount: 0.3 }], find)[0].left).toBe(0)
  })
})

describe('sections nobody looks after', () => {
  const known = ['Sportbar', 'bar1', 'coffee', 'kitchen1', 'liquor']
  const nigist = { role: 'cashier', is_active: 1, cashier_departments: ['sportbar', 'bar1', 'coffee', 'kitchen1'] }

  it('gives a new section (and items with no section) to the section cashiers', () => {
    expect(sectionsNobodyHas([nigist], known).sort()).toEqual(['liquor', 'other'])
  })

  it('gives nothing extra when one cashier has all sections', () => {
    const main = { role: 'cashier', is_active: 1, cashier_departments: [] }
    expect(sectionsNobodyHas([nigist, main], known)).toEqual([])
  })

  it('does not count a turned-off cashier or other roles', () => {
    const off = { role: 'cashier', is_active: 0, cashier_departments: ['liquor'] }
    const waiter = { role: 'waiter', is_active: 1 }
    expect(sectionsNobodyHas([nigist, off, waiter], known).sort()).toEqual(['liquor', 'other'])
    const offAll = { role: 'cashier', is_active: false, cashier_departments: [] }
    expect(sectionsNobodyHas([nigist, offAll], known)).toContain('liquor')
  })

  it('lets a section cashier pay an order from a section nobody has', () => {
    const mine = [...sectionsOfUser(nigist)!, ...sectionsNobodyHas([nigist], known)]
    const o = { id: 'o9', items: [{ main_category: 'liquor', subtotal: 300 }] }
    expect(orderToPay(o, mine, [], find)?.total_amount).toBe(300)
  })
})
