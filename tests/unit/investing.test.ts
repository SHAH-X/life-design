import { describe, expect, it } from 'vitest'
import type { InvestLine, InvestSummary } from '../../src/db/types'
import { investingMonth, investingMonths } from '../../src/domain/investing'
import { dayMonth } from '../../src/lib/dates'

// Trading 212's costs and charges, profit and loss, and income, a month at a time (v0.36.0): plain sums, as printed; nothing
// averaged, rated or compared. Fictional lines only.

let n = 0
const line = (over: Partial<InvestLine>): InvestLine => ({
  id: `i${n++}`, account: 'Trading 212 ···0001', kind: 'trade', date: '2026-10-02', at: '2026-10-02 10:00:00', instrument: 'EXMP', direction: 'Sell', orderId: `${n}`,
  value: 10000, fxFee: 0, fees: 0, result: 0, tax: 0, createdAt: 1, updatedAt: 1, ...over,
})
const trade = (date: string, instrument: string, direction: 'Buy' | 'Sell', over: Partial<InvestLine> = {}) =>
  line({ date, at: `${date} 10:00:00`, instrument, direction, result: direction === 'Sell' ? 0 : null, ...over })
const dividend = (date: string, instrument: string, value: number, tax: number) => line({ kind: 'dividend', date, at: `${date} 12:00:00`, instrument, direction: '', orderId: '', value, result: null, tax })
const interest = (date: string, value: number) => line({ kind: 'interest', date, at: `${date} 01:00:00`, instrument: '', direction: '', orderId: '', value, result: null })

const LINES: InvestLine[] = [
  trade('2026-10-01', 'EXMP', 'Buy', { fees: 50 }),
  trade('2026-10-02', 'EXMP', 'Sell', { result: 251 }),
  trade('2026-10-05', 'EXMQ', 'Sell', { fxFee: 55, result: 856 }),
  trade('2026-10-06', 'EXMQ', 'Sell', { fxFee: 30, result: -333 }),
  trade('2026-10-07', 'EXMQ', 'Sell', { fxFee: 15, result: 120 }),
  trade('2026-10-07', 'EXMR', 'Sell', { fxFee: 15, result: 500 }),
  dividend('2026-10-01', 'EXMP', 63, 11),
  dividend('2026-10-05', 'EXMQ', 329, 0),
  interest('2026-10-03', 4),
  interest('2026-10-04', 3),
  trade('2026-11-02', 'EXMP', 'Buy', { fxFee: 10 }),
  interest('2026-11-02', 5),
]
const summary = (over: Partial<InvestSummary> = {}): InvestSummary => ({
  id: 's1', account: 'Trading 212 ···0001', from: '2026-10-01', to: '2026-11-18', accountValue: 500000, openResult: -41250, openResultChange: -3120, mismatches: [], createdAt: 1, updatedAt: 1, ...over,
})

describe('investingMonths', () => {
  it('lists the months with any line, oldest first', () => {
    expect(investingMonths(LINES)).toEqual(['2026-10', '2026-11'])
    expect(investingMonths([])).toEqual([])
  })
})

describe('investingMonth', () => {
  const october = investingMonth(LINES, [summary()], '2026-10')

  it('adds up the month’s costs: FX fees and exchange and government fees, what was paid to trade (the tax on dividends is not one: dividends are printed after it)', () => {
    expect(october.costs).toMatchObject({ fxFees: 115, fees: 50, total: 165 })
    expect(october.costs).not.toHaveProperty('tax')
    expect(october.costs.fxLines.map((l) => [l.instrument, l.fxFee])).toEqual([['EXMP', 0], ['EXMQ', 55], ['EXMQ', 30], ['EXMQ', 15], ['EXMR', 15]].filter(([, fee]) => fee !== 0))
    expect(october.costs.feeLines).toHaveLength(1)
    expect(october.trades).toBe(6)
  })

  it('adds up what the month’s sales made or lost, by instrument, ranked only with 3 sales or more', () => {
    expect(october.result.closed).toBe(251 + 856 - 333 + 120 + 500)
    expect(october.result.sells).toBe(5)
    // EXMQ sold 3 times: ranked. EXMP and EXMR once each: by name.
    expect(october.result.byInstrument.ranked.map((g) => [g.instrument, g.result, g.lines.length])).toEqual([['EXMQ', 643, 3]])
    expect(october.result.byInstrument.others.map((g) => [g.instrument, g.result])).toEqual([['EXMP', 251], ['EXMR', 500]])
  })

  it('says what the statement ending in the month printed of what is still held, and only in that month', () => {
    expect(investingMonth(LINES, [summary()], '2026-11').result.held[0]).toMatchObject({ openResult: -41250, accountValue: 500000 })
    expect(october.result.held).toEqual([])
  })

  it('makes the month’s net: the closed result, less the FX and exchange fees (the statement prints its result before them), plus the dividends and interest (owner 2026-12-01)', () => {
    // The statement's result is the sale less the purchase with every fee added back (16 of 18 buy-and-sell pairs on a real one);
    // its own account value takes the fees off separately. The dividends are printed after their tax, so the tax is not taken off
    // again: 1394 closed - 115 FX - 50 fees + 392 dividends + 7 interest.
    expect(october.net).toBe(1394 - 115 - 50 + 392 + 7)
    expect(october.net).toBe(1628)
    // Only what is realised: what is still held (its open result) is never added.
    expect(investingMonth(LINES, [summary({ openResult: 999999, openResultChange: 999999 })], '2026-10').net).toBe(1628)
  })

  it('keeps the tax withheld on dividends as a note on the income, not a cost (owner 2026-12-01)', () => {
    expect(october.income.tax).toBe(11)
    expect(october.income.taxLines.map((l) => l.instrument)).toEqual(['EXMP'])
    // The 11p is already out of the 392: the net above does not take it off a second time.
    expect(october.income.dividends).toBe(392)
  })

  it('keeps what each account held, not only one of them (audit 2026-11-20: "Held … in all" showed one account\'s value)', () => {
    const other = summary({ id: 's2', account: 'Trading 212 ···0002', accountValue: 120000, openResult: 5000, openResultChange: null })
    const both = investingMonth(LINES, [summary(), other], '2026-11')
    expect(both.result.held.map((h) => [h.account, h.accountValue, h.openResult])).toEqual([['Trading 212 ···0001', 500000, -41250], ['Trading 212 ···0002', 120000, 5000]])
    // Two statements for one account ending in the month: the later one.
    const later = summary({ id: 's3', to: '2026-11-20', accountValue: 510000 })
    expect(investingMonth(LINES, [summary(), later], '2026-11').result.held.map((h) => h.accountValue)).toEqual([510000])
  })

  it('says a month is checked only when the statement’s days reach all its lines (audit 2026-11-20: a part-covered month said "checked")', () => {
    const part = summary({ id: 'p', from: '2026-10-01', to: '2026-10-03' })
    expect(investingMonth(LINES, [part], '2026-10').checked).toBe(false)
    expect(investingMonth(LINES, [summary()], '2026-10').checked).toBe(true)
  })

  it('adds up the month’s income: dividends after tax and interest, each opening to its lines', () => {
    expect(october.income).toMatchObject({ dividends: 392, interest: 7 })
    expect(october.income.dividendLines.map((l) => l.instrument)).toEqual(['EXMP', 'EXMQ'])
    expect(october.income.interestLines).toHaveLength(2)
  })

  it('carries what the statement’s totals did not match, for the months it covers', () => {
    const off = investingMonth(LINES, [summary({ mismatches: ['Closed result £12.74, the statement says £99.99'] })], '2026-10')
    expect(off.checked).toBe(true)
    // Each says which statement it is about, so the right one can be found.
    expect(off.mismatches).toEqual([`${dayMonth('2026-10-01')} – ${dayMonth('2026-11-18')}: Closed result £12.74, the statement says £99.99`])
    expect(october.mismatches).toEqual([])
    expect(investingMonth(LINES, [], '2026-10').checked).toBe(false)
  })
})
