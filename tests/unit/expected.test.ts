import { describe, expect, it } from 'vitest'
import type { BankLine, Bill, StatementRecord } from '../../src/db/types'
import { classify, type MoneyLine } from '../../src/domain/money'
import { expectedBills } from '../../src/domain/expected'

// A listed bill counts on its due day until a statement shows the real payment (v0.66.0). Fictional lines only.
let n = 0
const ACCOUNT = 'Example ···1234'
const bank = (date: string, pounds: number, description: string): BankLine => ({
  id: `b${n++}`, account: ACCOUNT, date, amount: Math.round(pounds * 100), description, type: '', balance: null, adds: true, createdAt: 1, updatedAt: 1,
})
const bill = (over: Partial<Bill> = {}): Bill => ({
  id: 'c', name: 'Sometown Council', kind: 'Council tax', amount: 15000, every: 'month', next: '2026-10-01', renewal: null, method: '', notes: '', payee: null, createdAt: 1, updatedAt: 1, ...over,
})
const statement = (from: string, to: string): StatementRecord => ({ id: `${from}:${to}`, account: ACCOUNT, from, to, lines: 1, createdAt: 1, updatedAt: 1 })
const run = (o: { bills?: Bill[]; banks?: BankLine[]; statements?: StatementRecord[]; skipped?: string[]; already?: MoneyLine[]; today?: string; closed?: string[] }) =>
  expectedBills({
    bills: o.bills ?? [bill()],
    lines: classify(o.banks ?? [], new Set()),
    statements: o.statements ?? [],
    closed: new Set(o.closed ?? []),
    skipped: new Set(o.skipped ?? []),
    already: o.already ?? [],
    today: o.today ?? '2026-10-16',
  })
const days = (r: ReturnType<typeof run>) => r.waiting.map((l) => l.date)
const other = (date: string, pence: number): MoneyLine => ({ ...classify([bank(date, -pence / 100, 'x')], new Set())[0]!, id: `noted:${date}`, waiting: { by: 'note', id: 'z' } })

describe('a listed bill', () => {
  it('counts on its due day and not before, once for each cycle reached', () => {
    expect(days(run({ today: '2026-09-30' }))).toEqual([])
    expect(days(run({ today: '2026-10-01' }))).toEqual(['2026-10-01'])
    expect(days(run({ today: '2026-12-16' }))).toEqual(['2026-10-01', '2026-11-01', '2026-12-01'])
  })
  it('carries its name and category, as a payment out', () => {
    const [line] = run({}).waiting
    expect([line!.amount, line!.payee.name, line!.kind, line!.waiting]).toEqual([-15000, 'Sometown Council', 'Council tax', { by: 'bill', id: 'c:2026-10-01' }])
  })
  it('gives way to the statement’s payment: by its payee, its name, or the exact amount', () => {
    const banks = [bank('2026-10-03', -162.5, 'SOMETOWN COUNCIL DD')]
    expect(days(run({ banks }))).toEqual([])
    expect(days(run({ bills: [bill({ name: 'Rates', payee: classify(banks, new Set())[0]!.payee.key })], banks }))).toEqual([])
    expect(days(run({ bills: [bill({ name: 'Rates' })], banks: [bank('2026-10-02', -150, 'SOMETHING ELSE')] }))).toEqual([])
    expect(days(run({ bills: [bill({ name: 'Rates' })], banks: [bank('2026-10-02', -149, 'SOMETHING ELSE')] }))).toEqual(['2026-10-01'])
  })
  it('uses one payment for one cycle only', () => {
    const weekly = bill({ every: 'week', amount: 500, name: 'Box' })
    expect(days(run({ bills: [weekly], banks: [bank('2026-10-02', -5, 'BOX')], today: '2026-10-09' }))).toEqual(['2026-10-08'])
  })
  it('is left out, and said not found, once statements cover 7 days past it', () => {
    const short = run({ statements: [statement('2026-09-01', '2026-10-05')] })
    expect(days(short)).toEqual(['2026-10-01'])
    const full = run({ statements: [statement('2026-09-01', '2026-10-08')] })
    expect(days(full)).toEqual([])
    expect(full.missing.map((l) => l.waiting!.id)).toEqual(['c:2026-10-01'])
  })
  it('is not counted for a cycle you said was not paid', () => {
    expect(days(run({ skipped: ['c:2026-10-01'] }))).toEqual([])
  })
  it('is not counted twice beside a payment you noted or a receipt of the same amount', () => {
    expect(days(run({ already: [other('2026-10-02', 15000)] }))).toEqual([])
    expect(days(run({ already: [other('2026-10-02', 14000)] }))).toEqual(['2026-10-01'])
  })
})
