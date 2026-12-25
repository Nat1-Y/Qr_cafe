import { beforeEach, describe, expect, it } from 'vitest'
import { findCustomerNumber, takeCustomerNumber } from '@/infrastructure/printing/customer-number'
import { isNumberOnly } from '@/infrastructure/printing/printer-config'
import { customerNumberBlocks } from '@/utils/receiptImage'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
} as unknown as Storage

const today = new Date(2026, 11, 16, 10)
const tomorrow = new Date(2026, 11, 17, 10)

describe('customer number', () => {
  beforeEach(() => store.clear())

  it('counts 1, 2, 3 with no jumps', () => {
    expect(['a', 'b', 'c'].map((id) => takeCustomerNumber(id, `order:${id}`, today).n)).toEqual([1, 2, 3])
  })

  it('keeps the same number on a retry or reprint, and does not use one up', () => {
    takeCustomerNumber('a', 'order:a', today)
    expect(takeCustomerNumber('a', 'order:a', today).n).toBe(1)
    expect(takeCustomerNumber('b', 'order:b', today).n).toBe(2)
  })

  it('starts from 1 the next day, while an old order keeps its number', () => {
    takeCustomerNumber('a', 'order:a', today)
    takeCustomerNumber('b', 'order:b', today)
    expect(takeCustomerNumber('c', 'order:c', tomorrow).n).toBe(1)
    expect(takeCustomerNumber('b', 'order:b', tomorrow).n).toBe(2)
  })

  it('remembers which print first needed the number', () => {
    takeCustomerNumber('a', 'order:a', today)
    expect(takeCustomerNumber('a', 'addition:1', today).source).toBe('order:a')
    expect(findCustomerNumber('never')).toBeNull()
  })
})

describe('customer paper', () => {
  it('has only the number and a thank-you in Amharic', () => {
    expect(customerNumberBlocks(7)).toEqual([
      { kind: 'number', text: '7' },
      { kind: 'title', text: 'ስለመጡ እናመሰግናለን' },
    ])
  })
})

describe('isNumberOnly', () => {
  it('is on for the customer copy that is already set up, off for the others', () => {
    expect(isNumberOnly({ label: 'CUSTOMER COPY' })).toBe(true)
    expect(isNumberOnly({ label: 'BUTCHER' })).toBe(false)
    expect(isNumberOnly({ label: 'KITCHEN' })).toBe(false)
  })

  it('follows the switch when someone sets it', () => {
    expect(isNumberOnly({ label: 'CUSTOMER COPY', numberOnly: false })).toBe(false)
    expect(isNumberOnly({ label: 'Guest', numberOnly: true })).toBe(true)
  })
})
