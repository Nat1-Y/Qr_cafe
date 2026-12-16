import { beforeEach, describe, expect, it } from 'vitest'
import {
  coercePaperSize,
  getDepartmentConfig,
  getTicketPaperSize,
  replaceDepartmentConfigMap,
  setDepartmentConfig,
  setPaperSize,
  setPrinterDepartment,
} from '@/infrastructure/printing/printer-config'
import { fitLines } from '@/utils/receiptImage'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
} as unknown as Storage
globalThis.window = { localStorage: globalThis.localStorage } as unknown as Window & typeof globalThis

describe('paper size', () => {
  beforeEach(() => store.clear())

  it('is normal until someone picks a size', () => {
    expect(getTicketPaperSize('bar')).toBe(1)
  })

  it('uses the place, then the section, then the till', () => {
    setPaperSize(0.8)
    expect(getTicketPaperSize('bar')).toBe(0.8)
    setDepartmentConfig('bar', { printer: '', stations: [], size: 0.5 })
    expect(getTicketPaperSize('Bar')).toBe(0.5)
    expect(getTicketPaperSize('bar', {})).toBe(0.5)
    expect(getTicketPaperSize('bar', { size: 2 })).toBe(2)
    expect(getTicketPaperSize('kitchen')).toBe(0.8)
  })

  it('keeps a size through the server copy and a printer change', () => {
    const place = { id: 'a', label: 'BUTCHER', printer: 'P1', copies: 1, showPrices: false, size: 0.3 }
    replaceDepartmentConfigMap({ bar: { printer: '', stations: [], size: 1.5 }, meat: { printer: '', stations: [place] }, old: 'P9' })
    setPrinterDepartment('bar', 'P2')
    setPrinterDepartment('kitchen', 'P2')
    expect(getDepartmentConfig('bar')).toEqual({ printer: '', stations: [], size: 1.5 })
    expect(getDepartmentConfig('meat').stations[0].size).toBe(0.3)
    expect(getDepartmentConfig('old')).toEqual({ printer: 'P9', stations: [] })
  })

  it('goes back to the till size when the section size is cleared', () => {
    setDepartmentConfig('bar', { printer: '', stations: [], size: 0.5 })
    setDepartmentConfig('bar', { printer: '', stations: [], size: undefined })
    expect(getTicketPaperSize('bar')).toBe(1)
  })

  it('ignores sizes that are not on the list', () => {
    expect([0, 5, 'x', '', null, '0.3'].map(coercePaperSize)).toEqual([undefined, undefined, undefined, undefined, undefined, 0.3])
  })
})

describe('big letters', () => {
  const measure = (text: string, size: number) => text.length * size

  it('go on to the next line and never lose a letter', () => {
    for (const text of ['Ambo water big', 'Supercalifragilistic', 'a Supercalifragilistic b']) {
      const lines = fitLines(text, 100, 10, measure)
      expect(lines.map((l) => l.text).join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''))
      for (const l of lines) expect(measure(l.text, l.size)).toBeLessThanOrEqual(100)
    }
  })
})
