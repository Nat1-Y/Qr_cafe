import { describe, expect, it } from 'vitest'
import { cleanStaffName, orderStaffId, pickStaffName, staffNameFromUser } from '@/lib/staff-name'
import { qrTicketHeader, waiterTicketLine } from '@/infrastructure/printing/ticket-jobs'

const order = { waiter_id: 'w1', employee_id: 'w1', employee_name: 'Sara Bekele' }

describe('waiter name on tickets', () => {
  it('uses the till staff list first', () => {
    expect(pickStaffName(order, { first_name: 'Sara', last_name: 'B.' })).toBe('Sara B.')
  })

  it('uses the name sent with the order when the waiter is not in the list', () => {
    expect(pickStaffName(order, null)).toBe('Sara Bekele')
    expect(pickStaffName(order, {})).toBe('Sara Bekele')
  })

  it('uses the signed-in person only for their own order', () => {
    const me = { id: 'w1', full_name: 'Abel' }
    expect(pickStaffName({ waiter_id: 'w1' }, null, me)).toBe('Abel')
    expect(pickStaffName({ waiter_id: 'w2' }, null, me)).toBe('')
  })

  it('never gives the word Unknown', () => {
    expect(cleanStaffName(' Unknown ')).toBe('')
    expect(pickStaffName({ waiter_id: 'x', employee_name: 'Unknown' }, null)).toBe('')
    expect(staffNameFromUser({ username: 'abel' })).toBe('abel')
  })

  it('skips empty ids', () => {
    expect(orderStaffId({ waiter_id: '', employee_id: 'e1' })).toBe('e1')
    expect(orderStaffId({})).toBeNull()
  })
})

describe('waiter line', () => {
  it('prints the name, and is left out when there is none', () => {
    expect(waiterTicketLine('Sara')).toMatchObject([{ text: 'Waiter: Sara', medium: true }])
    expect(waiterTicketLine('')).toEqual([])
  })

  it('a QR ticket shows its table number big', () => {
    expect(qrTicketHeader({ table_number: 7 }, 'Sara')[0]).toMatchObject({ text: 'QR ORDER · Table 7', big: true })
  })

  it('a QR ticket never says Unknown', () => {
    const text = JSON.stringify(qrTicketHeader({ table_number: 3, employee_name: 'Unknown' }, ''))
    expect(text).not.toContain('Unknown')
    expect(text).toContain('Waiter: none')
  })
})
