import { describe, expect, it, vi } from 'vitest'
import { confirmableOrders, confirmAllOrders, totalToPay } from '@/lib/confirm-all'

describe('confirm all on the till', () => {
  it('takes orders one by one, and one failure does not stop the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: string[] = []
    const steps: number[] = []
    const result = await confirmAllOrders(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      async (o) => {
        seen.push(o.id)
        if (o.id === 'b') throw new Error('disk')
      },
      (n) => steps.push(n),
    )
    expect(result).toEqual({ paid: 2, failed: 1 })
    expect(seen).toEqual(['a', 'b', 'c'])
    expect(steps).toEqual([1, 2, 3])
  })

  it('leaves out guest orders nobody accepted yet, and adds up the rest', () => {
    const list = confirmableOrders([
      { id: 1, total_amount: '120.50' },
      { id: 2, total_amount: 80, meta: { awaiting_accept: true } },
      { id: 3, total_amount: 30, meta: null },
    ])
    expect(list.map((o) => o.id)).toEqual([1, 3])
    expect(totalToPay(list)).toBe(150.5)
  })
})
