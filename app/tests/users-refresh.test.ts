import { beforeEach, describe, expect, it, vi } from 'vitest'

const rows = new Map<string, any>()
const get = vi.fn()
let online = true

vi.mock('@/db/localDb', () => ({ localDbTables: { users: {} } }))
vi.mock('@/infrastructure/api/http-client', () => ({ api: { get }, isOnline: () => online }))
vi.mock('@/infrastructure/database/local-db-query', () => ({
  readRows: async () => [...rows.values()],
  findByIdOrRemote: async (_t: unknown, id: string) => rows.get(id) ?? null,
  deleteById: vi.fn(),
  // Like the real one: the saved copy is replaced by the new row.
  upsertRows: async (_t: unknown, list: any[]) => list.forEach((r) => rows.set(r.id, r)),
}))

const load = () => import('@/infrastructure/adapters/users.adapter')
const reply = (...users: any[]) => get.mockResolvedValue({ data: { data: { users } } })

describe('till staff list', () => {
  beforeEach(() => {
    vi.resetModules()
    get.mockReset()
    rows.clear()
    online = true
  })

  it('fetches staff when an order comes from a waiter it does not know', async () => {
    const { refreshStaffFor } = await load()
    rows.set('old', { id: 'old' })
    reply({ id: 'old' }, { id: 'new', full_name: 'New Waiter' })
    await refreshStaffFor(['old'])
    expect(get).not.toHaveBeenCalled()
    await refreshStaffFor(['old', 'new', null])
    expect(get).toHaveBeenCalledTimes(1)
    expect(rows.get('new').full_name).toBe('New Waiter')
  })

  it('does not keep asking for someone who is never in the list', async () => {
    const { refreshStaffFor } = await load()
    reply({ id: 'w1' })
    await refreshStaffFor(['owner'])
    await refreshStaffFor(['owner'])
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('asks again after a failed fetch, and stays stale', async () => {
    const { refreshStaffFor, isStaffListStale } = await load()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    get.mockRejectedValueOnce(new Error('no network'))
    await refreshStaffFor(['new'])
    expect(isStaffListStale()).toBe(true)
    reply({ id: 'new' })
    await refreshStaffFor(['new'])
    expect(rows.has('new')).toBe(true)
    expect(isStaffListStale()).toBe(false)
  })

  it('keeps the settings the till saved on a staff row', async () => {
    const { usersAdapter } = await load()
    rows.set('c1', { id: 'c1', cancel_password: 'hash', history_lookback_days: 3, print_copies: 2 })
    reply({ id: 'c1', full_name: 'Cashier' })
    await usersAdapter.getAll()
    expect(rows.get('c1')).toMatchObject({
      full_name: 'Cashier', cancel_password: 'hash', history_lookback_days: 3, print_copies: 2,
    })
  })

  it('does nothing without internet', async () => {
    const { refreshStaffFor } = await load()
    online = false
    await refreshStaffFor(['new'])
    expect(get).not.toHaveBeenCalled()
  })

  it('leaves turned-off waiters out of every waiter list', async () => {
    const { usersAdapter } = await load()
    const names = async () => (await usersAdapter.getWaiters()).data.data.users.map((u: any) => u.id)
    reply(
      { id: 'on', role: 'cafe_waiter', is_active: true },
      { id: 'off', role: 'cafe_waiter', is_active: false },
      { id: 'cash', role: 'cashier', is_active: true },
    )
    expect(await names()).toEqual(['on'])
    online = false // the same from the till's own copy
    expect(await names()).toEqual(['on'])
  })

  it('turns off a deleted waiter here too, but keeps the name and the owner', async () => {
    const { usersAdapter } = await load()
    rows.set('gone', { id: 'gone', role: 'cafe_waiter', full_name: 'Old Waiter', is_active: 1 })
    rows.set('boss', { id: 'boss', role: 'owner', is_active: 1 })
    reply({ id: 'on', role: 'cafe_waiter', is_active: true })
    await usersAdapter.getAll()
    expect(rows.get('gone')).toMatchObject({ full_name: 'Old Waiter', is_active: 0 })
    expect(rows.get('boss').is_active).toBe(1)
    online = false
    expect((await usersAdapter.getWaiters()).data.data.users.map((u: any) => u.id)).toEqual(['on'])
  })
})
