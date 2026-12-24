import { beforeEach, describe, expect, it, vi } from 'vitest'

// The till's own copy of the data, kept in memory.
const T = vi.hoisted(() => ({ users: { n: 'users' }, orders: { n: 'orders' }, payments: { n: 'payments' }, menuItems: { n: 'menuItems' } }) as any)
const db: Record<string, Map<string, any>> = {}
const post = vi.hoisted(() => vi.fn())
const me = vi.hoisted(() => ({ id: 'c1', role: 'cashier' }))

vi.mock('drizzle-orm', () => ({ inArray: () => null }))
vi.mock('@/db/localDb', () => {
  let n = 0
  return { localDbTables: T, generateLocalId: () => `pay-${++n}` }
})
vi.mock('@/infrastructure/api/http-client', () => ({ api: { post }, isOnline: () => false, FAST_PROBE_TIMEOUT_MS: 1 }))
vi.mock('@/infrastructure/adapters/orders.adapter', () => ({
  extractPersistedPaymentIds: (r: any) => (r?.ids ? new Set(r.ids) : null),
}))
vi.mock('@/shared/utils/serverTime', () => ({ getApproximateServerIsoString: () => '2026-12-16T10:00:00.000Z' }))
vi.mock('@/shared/utils/sessionUser', () => ({ getSessionUser: () => me }))
vi.mock('@/infrastructure/database/local-db-query', () => {
  const find = async (t: any, id: string) => db[t.n].get(String(id)) ?? null
  const put = (t: any, row: any) => db[t.n].set(String(row.id), { ...row })
  return {
    findById: find,
    findByIdOrRemote: find,
    readRows: async (t: any) => [...db[t.n].values()],
    readRowsWhere: async (t: any) => [...db[t.n].values()],
    upsertRow: async (t: any, row: any) => put(t, row),
    upsertRowsAtomic: async (list: any[]) => list.forEach((e) => put(e.table, e.row)),
  }
})

import { confirmAllOrders } from '@/lib/confirm-all'
import { paymentsAdapter } from '@/infrastructure/adapters/payments.adapter'
import { ordersForMe, ordersToPay } from '@/infrastructure/adapters/cashier-sections'

const signInFor = (...sections: string[]) => db.users.set('c1', { ...me, cashier_departments: sections })
const order = () => db.orders.get('o1')
const payments = () => [...db.payments.values()]
const take = async (amount: number, payment_method = 'cash') => {
  const res = await paymentsAdapter.create({ order_id: 'o1', amount, payment_method, status: 'paid', processed_by: 'c1' })
  const id = res.data.data.payment.id
  await paymentsAdapter.confirm(id, { processed_by: 'c1' })
  return id
}

beforeEach(() => {
  for (const name of Object.keys(T)) db[name] = new Map()
  post.mockReset().mockRejectedValue(new Error('no internet'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  db.orders.set('o1', {
    id: 'o1', synced: 1, status: 'pending', payment_status: 'pending', total_amount: 290, created_at: '2026-12-16T09:00:00.000Z',
    items: [
      { main_category: 'coffee', subtotal: 60 },
      { main_category: 'bar1', subtotal: 50 },
      { main_category: 'kitchen1', subtotal: 180 },
    ],
  })
})

describe('taking payment for some sections on the till', () => {
  it('takes only the cashier’s own money and leaves the order open', async () => {
    signInFor('coffee')
    await take(290) // whatever the screen says, only their part is taken
    expect(payments()).toHaveLength(1)
    expect(payments()[0]).toMatchObject({ amount: 60, status: 'paid', synced: 0, meta: { scope: 'department', department: 'coffee' } })
    expect(order()).toMatchObject({ status: 'pending', payment_status: 'pending', synced: 1 })
    expect(post.mock.calls[0][1].payments[0]).toMatchObject({ amount: 60, processed_by: 'c1', meta: { department: 'coffee' } })
    expect(await ordersToPay([order()])).toEqual([])
  })

  it('writes one payment for each of their sections, and a second tap takes nothing', async () => {
    signInFor('coffee', 'bar1')
    const first = await take(110, 'telebirr')
    expect(payments().map((p) => [p.meta.department, p.amount, p.status])).toEqual([['coffee', 60, 'paid'], ['bar1', 50, 'paid']])
    expect(await take(110)).toBe(first)
    expect(payments()).toHaveLength(2)
  })

  it('the main cashier then pays only what is left, and that closes the order', async () => {
    signInFor('coffee')
    await take(60)
    signInFor()
    expect((await ordersToPay([order()]))[0]).toMatchObject({ total_amount: 230, already_paid: 60 })
    await take(290)
    expect(payments().map((p) => p.amount)).toEqual([60, 230])
    expect(order()).toMatchObject({ status: 'done', payment_status: 'paid' })
  })

  it('closes the order here when the last section is paid, without sending it as paid', async () => {
    signInFor('coffee', 'bar1')
    await take(110)
    signInFor('kitchen1')
    await take(180)
    expect(order()).toMatchObject({ status: 'done', payment_status: 'paid', synced: 1 })
    expect(payments().reduce((s, p) => s + p.amount, 0)).toBe(290)
  })

  it('never takes money for an order that is not theirs, or that was paid whole', async () => {
    signInFor('bar3')
    await expect(take(290)).rejects.toThrow('Nothing to pay for your section.')
    signInFor()
    await take(290)
    signInFor('coffee')
    await take(60)
    expect(payments()).toHaveLength(1)
  })

  it('marks a section payment as sent only when the server has it', async () => {
    signInFor('coffee')
    post.mockResolvedValue({ ids: [] })
    const id = await take(60)
    await vi.waitFor(() => expect(post).toHaveBeenCalled())
    expect(db.payments.get(id).synced).toBe(0)
    db.payments.clear()
    post.mockImplementation(async (_u: string, b: any) => ({ ids: b.payments.map((p: any) => p.id) }))
    const sent = await take(60)
    await vi.waitFor(() => expect(db.payments.get(sent).synced).toBe(1))
  })

  it('shows only their payments and their part of every order', async () => {
    signInFor('coffee')
    await take(60)
    db.payments.set('old', { id: 'old', order_id: 'o2', amount: 500, status: 'paid', payment_method: 'cash' })
    const list = (await paymentsAdapter.getAll(undefined, { localOnly: true })).data.data.payments
    expect(list.map((p: any) => p.amount)).toEqual([60])
    expect((await ordersForMe([order()]))[0]).toMatchObject({ total_amount: 60, payment_status: 'paid' })
    signInFor()
    expect((await paymentsAdapter.getAll(undefined, { localOnly: true })).data.data.payments).toHaveLength(2)
    expect(await ordersForMe([order()])).toEqual([order()])
  })
})

describe('confirm all with real payments', () => {
  const confirmAll = async () => {
    const list = await ordersToPay([...db.orders.values()].filter((o: any) => o.payment_status !== 'paid'))
    return confirmAllOrders(list as any[], async (o) => {
      const res = await paymentsAdapter.create({ order_id: o.id, amount: o.total_amount, payment_method: 'cash', status: 'paid', processed_by: 'c1' })
      await paymentsAdapter.confirm(res.data.data.payment.id, { processed_by: 'c1' })
    })
  }
  beforeEach(() => {
    db.orders.set('o2', { ...order(), id: 'o2', total_amount: 60, items: [{ main_category: 'coffee', subtotal: 60 }] })
  })

  it('a section cashier takes only their part of every order, once', async () => {
    signInFor('coffee')
    expect(await confirmAll()).toEqual({ paid: 2, failed: 0 })
    expect(payments().map((p) => [p.order_id, p.amount])).toEqual([['o1', 60], ['o2', 60]])
    expect(order().payment_status).toBe('pending')
    await confirmAll()
    expect(payments()).toHaveLength(2)
  })

  it('the main cashier closes every order', async () => {
    signInFor()
    expect(await confirmAll()).toEqual({ paid: 2, failed: 0 })
    expect(payments().map((p) => p.amount)).toEqual([290, 60])
    expect([...db.orders.values()].map((o: any) => o.payment_status)).toEqual(['paid', 'paid'])
  })
})
