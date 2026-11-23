import { describe, expect, it } from 'vitest'
import { isGuestOnlinePayment } from '@/lib/payments'

describe('isGuestOnlinePayment', () => {
  it('trusts the guest channel tag, also as a JSON string', () => {
    expect(isGuestOnlinePayment({ meta: { channel: 'guest' }, processed_by: 'x' })).toBe(true)
    expect(isGuestOnlinePayment({ meta: '{"channel":"guest"}' })).toBe(true)
  })
  it('spots old guest rows by text when no cashier took them', () => {
    expect(isGuestOnlinePayment({ processed_by: null, description: 'Paid online (telebirr)' })).toBe(true)
    expect(isGuestOnlinePayment({ processed_by: 'cashier-1', description: 'Paid online (telebirr)' })).toBe(false)
  })
  it('treats cashier payments and bad input as not guest', () => {
    expect(isGuestOnlinePayment({ processed_by: 'cashier-1', description: 'Cash' })).toBe(false)
    expect(isGuestOnlinePayment({ meta: 'not json', processed_by: 'c' })).toBe(false)
    expect(isGuestOnlinePayment(null)).toBe(false)
  })
})
