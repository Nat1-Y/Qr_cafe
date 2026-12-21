import { beforeEach, describe, expect, it } from 'vitest'
import { isTabletDepartment, paperItems, rememberOnPaper, setTabletDepartments } from '@/infrastructure/printing/printer-config'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
} as unknown as Storage

describe('order tablet sections on the till', () => {
  beforeEach(() => store.clear())

  it('prints everything until the server sends tablet sections', () => {
    expect(isTabletDepartment('kitchen')).toBe(false)
  })

  it('knows a section whatever its spelling', () => {
    setTabletDepartments(['kitchen', 'bar-1'])
    expect(isTabletDepartment('Kitchen')).toBe(true)
    expect(isTabletDepartment('bar_1')).toBe(true)
    expect(isTabletDepartment('Bar 1')).toBe(true)
    expect(isTabletDepartment('coffee')).toBe(false)
  })

  it('remembers what went out on paper with no internet', () => {
    rememberOnPaper('o1', [{ menu_item_id: 'm1', note: ' hot ', quantity: '2', name: 'Tibs' }])
    rememberOnPaper('a1', [{ menu_item_id: 'm2', quantity: 1 }])
    expect(paperItems('o1', 'a1', undefined)).toEqual([
      { menu_item_id: 'm1', note: 'hot', quantity: 2 },
      { menu_item_id: 'm2', note: null, quantity: 1 },
    ])
    expect(paperItems('o2')).toEqual([])
  })

  it('prints again when the business goes back to printers', () => {
    setTabletDepartments(['kitchen'])
    setTabletDepartments([])
    expect(isTabletDepartment('kitchen')).toBe(false)
    setTabletDepartments(undefined)
    expect(isTabletDepartment('kitchen')).toBe(false)
  })
})
