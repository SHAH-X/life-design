import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BankLine, Noted, StatementRecord } from '../../src/db/types'
import { classify, kindOf, linkReceipts, moneyMonth, moneyMonthTotals, moneyYear, receiptOutcomes, regularPayments } from '../../src/domain/money'
import { notedResult, overlayNoted } from '../../src/domain/noted'
import type { KnownReceipt } from '../../src/domain/shopping'

// Payments you name when you make them (v0.65.0): matched to the statement when it comes, counted once. Fictional lines only.

let n = 0
const ACCOUNT = 'Example ···1234'
const OTHER = 'Another ···9876'
const bank = (date: string, pounds: number, description: string, account = ACCOUNT): BankLine => ({
  id: `b${n++}`, account, date, amount: Math.round(pounds * 100), description, type: '', balance: null, adds: true, createdAt: 1, updatedAt: 1,
})
const note = (id: string, date: string, pounds: number, name: string, over: Partial<Noted> = {}): Noted => ({
  id, date, amount: Math.round(pounds * 100), name, kind: '', account: null, forWho: '', matched: null, notThese: [], sameAs: null, notSame: [], createdAt: 1, updatedAt: 1, ...over,
})
const statement = (account: string, from: string, to: string): StatementRecord => ({ id: `${account}:${from}:${to}`, account, from, to, lines: 1, createdAt: 1, updatedAt: 1 })
const receipt = (id: string, shop: string, date: string, pounds: number, over: Partial<KnownReceipt> = {}): KnownReceipt => ({
  id, entryId: `e-${id}`, shop, date, currency: '£', total: Math.round(pounds * 100), adds: true, items: [{ name: 'Thing', price: Math.round(pounds * 100), quantity: 1 }], dated: true, readBy: null, ...over,
})

const NAMES = new Map([[ACCOUNT, 'Example'], [OTHER, 'Another']])

function run(opts: { notes: Noted[]; banks?: BankLine[]; statements?: StatementRecord[]; closed?: string[]; receipts?: KnownReceipt[]; labels?: Record<string, string>; chosen?: Record<string, string>; cards?: Record<string, string> }) {
  const lines = classify(opts.banks ?? [], new Set(), {}, opts.labels ?? {})
  const statements = opts.statements ?? []
  const receipts = opts.receipts ?? []
  const cards = opts.cards ?? {}
  const links = linkReceipts(lines, receipts, opts.chosen ?? {}, cards)
  const outcomes = receiptOutcomes(receipts, lines, links, cards, statements, NAMES)
  const result = notedResult({ notes: opts.notes, lines, statements, closed: new Set(opts.closed ?? []), receipts, outcomes, names: NAMES, cards, links })
  const of = (id: string) => result.items.find((i) => i.note.id === id)!
  return { lines, statements, result, of }
}

const sum = (lines: { amount: number }[]) => lines.reduce((s, l) => s - l.amount, 0)

describe('a noted payment and its statement line', () => {
  it('is found by the same amount to the penny, and then counted once: the statement’s line, under your name', () => {
    const { lines, result, of } = run({ notes: [note('a', '2026-10-05', 12.5, 'Lunch with Sam')], banks: [bank('2026-10-06', -12.5, 'SOMETOWN CAFE')] })
    expect(of('a').state).toMatchObject({ state: 'matched', line: { id: lines[0]!.id } })
    expect(result.waiting).toEqual([])
    const month = moneyMonth(overlayNoted(lines, result.byLine), '2026-10', '2026-10-20', [], new Set(), {}, result.waiting)
    expect(month.out).toBe(1250)
    expect(month.outLines.map((l) => l.label)).toEqual(['Lunch with Sam'])
  })

  it('looks from 1 day before to 5 days after the day it was noted, and no further', () => {
    const banks = [bank('2026-10-04', -3, 'SHOP A'), bank('2026-10-11', -4, 'SHOP B'), bank('2026-10-12', -5, 'SHOP C'), bank('2026-10-03', -6, 'SHOP D')]
    const { of } = run({ notes: [note('before', '2026-10-05', 3, 'A'), note('after', '2026-10-06', 4, 'B'), note('late', '2026-10-06', 5, 'C'), note('early', '2026-10-05', 6, 'D')], banks })
    expect(of('before').state.state).toBe('matched')
    expect(of('after').state.state).toBe('matched')
    expect(of('late').state.state).toBe('waiting')
    expect(of('early').state.state).toBe('waiting')
  })

  it('is never a move between your own accounts, nor money in', () => {
    const banks = [bank('2026-10-05', -20, 'TRANSFER TO SAVINGS', ACCOUNT), bank('2026-10-05', 20, 'TRANSFER FROM CURRENT', OTHER), bank('2026-10-05', 7, 'REFUND SHOP')]
    const { of } = run({ notes: [note('a', '2026-10-05', 20, 'Moved'), note('b', '2026-10-05', 7, 'Back')], banks })
    expect(of('a').state.state).toBe('waiting')
    expect(of('b').state.state).toBe('waiting')
  })

  it('asks when two payments could be it, counts nothing more, and remembers the answer', () => {
    const banks = [bank('2026-10-05', -9, 'SHOP ONE'), bank('2026-10-07', -9, 'SHOP TWO')]
    const asked = run({ notes: [note('a', '2026-10-05', 9, 'Parking')], banks })
    expect(asked.of('a').state).toMatchObject({ state: 'which' })
    expect((asked.of('a').state as { candidates: unknown[] }).candidates).toHaveLength(2)
    // The purchase is already among the statement's lines: the note adds nothing to the month.
    expect(asked.result.waiting).toEqual([])
    const lines = asked.lines
    expect(moneyMonth(lines, '2026-10', '2026-10-20', [], new Set(), {}, asked.result.waiting).out).toBe(1800)
    const answered = run({ notes: [note('a', '2026-10-05', 9, 'Parking', { matched: lines[1]!.id })], banks })
    expect(answered.of('a').state).toMatchObject({ state: 'matched', line: { description: 'SHOP TWO' }, chosen: true })
    // "None of these" is remembered: the lines it was asked about are not asked again.
    const none = run({ notes: [note('a', '2026-10-05', 9, 'Parking', { notThese: lines.map((l) => l.id) })], banks })
    expect(none.of('a').state.state).toBe('waiting')
    expect(none.result.waiting).toHaveLength(1)
  })

  it('asks when two notes of one amount share one payment, and the other is counted when you have chosen', () => {
    const banks = [bank('2026-10-05', -4, 'COFFEE SHOP')]
    const both = run({ notes: [note('a', '2026-10-05', 4, 'Coffee'), note('b', '2026-10-05', 4, 'Another coffee')], banks })
    expect(both.of('a').state.state).toBe('which')
    expect(both.of('b').state.state).toBe('which')
    expect(both.result.waiting).toEqual([])
    const chose = run({ notes: [note('a', '2026-10-05', 4, 'Coffee', { matched: both.lines[0]!.id }), note('b', '2026-10-05', 4, 'Another coffee')], banks })
    expect(chose.of('a').state.state).toBe('matched')
    expect(chose.of('b').state.state).toBe('waiting')
    expect(chose.result.waiting.map((l) => l.id)).toEqual(['noted:b'])
  })

  it('falls back to finding it itself when the payment you chose is gone', () => {
    const banks = [bank('2026-10-05', -4, 'COFFEE SHOP')]
    const { of } = run({ notes: [note('a', '2026-10-05', 4, 'Coffee', { matched: 'removed-line' })], banks })
    expect(of('a').state).toMatchObject({ state: 'matched', chosen: false })
  })

  it('only looks in the account you said, and never matches cash', () => {
    const banks = [bank('2026-10-05', -4, 'COFFEE SHOP', OTHER)]
    const named = run({ notes: [note('a', '2026-10-05', 4, 'Coffee', { account: ACCOUNT })], banks })
    expect(named.of('a').state.state).toBe('waiting')
    const right = run({ notes: [note('a', '2026-10-05', 4, 'Coffee', { account: OTHER })], banks })
    expect(right.of('a').state.state).toBe('matched')
    const cash = run({ notes: [note('a', '2026-10-05', 4, 'Coffee', { account: 'cash' })], banks, statements: [statement(OTHER, '2026-10-01', '2026-10-31'), statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(cash.of('a').state.state).toBe('waiting')
    expect(cash.result.waiting).toHaveLength(1)
  })

  it('is counted a day late across a month end once: in October while waiting, then only as the statement’s line, in November', () => {
    const waiting = run({ notes: [note('a', '2026-10-30', 25, 'Train')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(waiting.of('a').state.state).toBe('waiting')
    const oct = moneyMonth(waiting.lines, '2026-10', '2026-11-03', waiting.statements, new Set(), {}, waiting.result.waiting)
    const nov = moneyMonth(waiting.lines, '2026-11', '2026-11-03', waiting.statements, new Set(), {}, waiting.result.waiting)
    expect([oct.out, nov.out]).toEqual([2500, 0])
    const banks = [bank('2026-11-02', -25, 'TRAINLINE')]
    const found = run({ notes: [note('a', '2026-10-30', 25, 'Train')], banks, statements: [statement(ACCOUNT, '2026-10-01', '2026-11-30')] })
    expect(found.of('a').state.state).toBe('matched')
    const [octAfter, novAfter] = ['2026-10', '2026-11'].map((m) => moneyMonth(found.lines, m, '2026-11-03', found.statements, new Set(), {}, found.result.waiting).out)
    expect([octAfter, novAfter]).toEqual([0, 2500])
  })
})

describe('a noted payment that is not found', () => {
  const covered = (to: string) => [statement(ACCOUNT, '2026-10-01', to)]

  it('says so only once statements cover every day up to 5 days after, and leaves the totals', () => {
    const short = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: covered('2026-10-09') })
    expect(short.of('a').state.state).toBe('waiting')
    const full = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: covered('2026-10-10') })
    expect(full.of('a').state).toMatchObject({ state: 'not-found' })
    expect((full.of('a').state as { why: string }).why).toContain('£30.00')
    expect(full.result.waiting).toEqual([])
    expect(moneyMonth(full.lines, '2026-10', '2026-10-20', full.statements, new Set(), {}, full.result.waiting).out).toBe(0)
  })

  it('needs a gap in the statements to be filled before it says so', () => {
    const gap = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-06'), statement(ACCOUNT, '2026-10-08', '2026-10-31')] })
    expect(gap.of('a').state.state).toBe('waiting')
  })

  it('with no account said, needs every open account covered; a closed one is not asked for', () => {
    const one = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31'), statement(OTHER, '2026-10-01', '2026-10-07')] })
    expect(one.of('a').state.state).toBe('waiting')
    const both = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31'), statement(OTHER, '2026-10-01', '2026-10-31')] })
    expect(both.of('a').state.state).toBe('not-found')
    const closed = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31'), statement(OTHER, '2026-09-01', '2026-10-02')], closed: [OTHER] })
    expect(closed.of('a').state.state).toBe('not-found')
  })

  it('with the account said, looks only at that account; an account with no statements at all is never not-found', () => {
    const named = run({ notes: [note('a', '2026-10-05', 30, 'Train', { account: OTHER })], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(named.of('a').state.state).toBe('waiting')
    const none = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: [] })
    expect(none.of('a').state.state).toBe('waiting')
    expect(none.result.waiting).toHaveLength(1)
  })

  it('takes a Trading 212 statement for no cover', () => {
    const t212 = run({ notes: [note('a', '2026-10-05', 30, 'Train')], statements: [statement('Trading 212 ···0001', '2026-10-01', '2026-10-31')] })
    expect(t212.of('a').state.state).toBe('waiting')
  })

  it('is counted again while its account is removed, and found again when it is brought back', () => {
    const notes = [note('a', '2026-10-05', 4, 'Coffee', { account: ACCOUNT })]
    const removed = run({ notes, banks: [], statements: [] })
    expect(removed.result.waiting).toHaveLength(1)
    const back = run({ notes, banks: [bank('2026-10-05', -4, 'COFFEE SHOP')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(back.of('a').state.state).toBe('matched')
    expect(back.result.waiting).toEqual([])
  })

  it('never takes a cash payment out of the totals', () => {
    const cash = run({ notes: [note('a', '2026-10-05', 6, 'Market', { account: 'cash' })], statements: covered('2026-10-31') })
    expect(cash.of('a').state.state).toBe('waiting')
    expect(sum(cash.result.waiting)).toBe(600)
  })
})

describe('a noted payment and a receipt for one purchase', () => {
  const statements: StatementRecord[] = []

  it('count once, under the note’s name, the receipt still opening', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-05', 8.4)
    const { result, of } = run({ notes: [note('a', '2026-10-05', 8.4, 'Weekly shop')], receipts: [r], statements })
    expect(sum(result.waiting)).toBe(840)
    expect(result.waiting.map((l) => l.id)).toEqual(['noted:a'])
    expect(of('a').twin?.id).toBe('r1')
  })

  it('count a day apart as one, two days apart as two', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-06', 8.4)
    expect(sum(run({ notes: [note('a', '2026-10-05', 8.4, 'Shop')], receipts: [r], statements }).result.waiting)).toBe(840)
    expect(sum(run({ notes: [note('a', '2026-10-04', 8.4, 'Shop')], receipts: [r], statements }).result.waiting)).toBe(1680)
  })

  it('count conservatively when it is not clear which note a receipt is, and ask', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-05', 8.4)
    const { result, of } = run({ notes: [note('a', '2026-10-05', 8.4, 'Shop'), note('b', '2026-10-05', 8.4, 'Other shop')], receipts: [r], statements })
    expect(result.waiting.map((l) => l.id).sort()).toEqual(['noted:a', 'noted:b'])
    expect(of('a').maybeReceipts.map((x) => x.id)).toEqual(['r1'])
    expect(of('a').twin).toBeUndefined()
  })

  it('go by what you said: the same one, or not', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-05', 8.4)
    const two = [note('a', '2026-10-05', 8.4, 'Shop', { sameAs: 'r1' }), note('b', '2026-10-05', 8.4, 'Other shop')]
    const same = run({ notes: two, receipts: [r], statements })
    expect(same.of('a').twin?.id).toBe('r1')
    expect(same.result.waiting.map((l) => l.id).sort()).toEqual(['noted:a', 'noted:b'])
    const apart = run({ notes: [note('a', '2026-10-05', 8.4, 'Shop', { notSame: ['r1'] })], receipts: [r], statements })
    expect(apart.result.waiting.map((l) => l.id).sort()).toEqual(['noted:a', 'receipt:r1'])
  })

  it('are both the same payment when its statement comes, and count once', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-05', 8.4)
    const found = run({ notes: [note('a', '2026-10-05', 8.4, 'Weekly shop')], receipts: [r], banks: [bank('2026-10-05', -8.4, 'GREENLEAF MARKET SOMETOWN')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(found.of('a').state.state).toBe('matched')
    expect(found.result.waiting).toEqual([])
  })
})

describe('receipts with no payment yet', () => {
  it('count at what went on the card, dated, while their statement is not in, even with no statement at all', () => {
    const rs = [
      receipt('plain', 'Greenleaf Market', '2026-10-05', 10),
      receipt('partly', 'Greenleaf Market', '2026-10-06', 10, { byGiftCard: 400 }),
      receipt('gift', 'Greenleaf Market', '2026-10-07', 10, { byGiftCard: 1000 }),
      receipt('undated', 'Greenleaf Market', '2026-10-08', 10, { dated: false }),
      receipt('euro', 'Café', '2026-10-09', 10, { currency: '€' }),
    ]
    const { result } = run({ notes: [], receipts: rs, statements: [] })
    expect(result.waiting.map((l) => [l.id, -l.amount])).toEqual([['receipt:plain', 1000], ['receipt:partly', 600]])
  })

  it('stop counting once their statement is in, and are the payment’s receipt then', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-05', 10)
    const { result } = run({ notes: [], receipts: [r], banks: [bank('2026-10-05', -10, 'GREENLEAF MARKET SOMETOWN')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(result.waiting).toEqual([])
  })

  it('are not counted when the statement is in and has no such payment', () => {
    const r = receipt('r1', 'Greenleaf Market', '2026-10-05', 10)
    const { result } = run({ notes: [], receipts: [r], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(result.waiting).toEqual([])
  })
})

describe('a receipt waits for its payment as a note does', () => {
  const r = (over: Partial<KnownReceipt> = {}) => receipt('r1', 'Greenleaf Market', '2026-10-05', 10, over)
  const A = statement(ACCOUNT, '2026-10-01', '2026-10-31')
  const B = statement(OTHER, '2026-10-01', '2026-10-31')
  const ids = (x: { result: { waiting: { id: string }[] } }) => x.result.waiting.map((l) => l.id)

  it('is counted while only one of two open accounts has its statement in, and not once both have', () => {
    expect(ids(run({ notes: [], receipts: [r()], statements: [A, statement(OTHER, '2026-10-01', '2026-10-03')] }))).toEqual(['receipt:r1'])
    expect(ids(run({ notes: [], receipts: [r()], statements: [A, B] }))).toEqual([])
  })

  it('does not wait on a closed account', () => {
    expect(ids(run({ notes: [], receipts: [r()], statements: [A, statement(OTHER, '2026-09-01', '2026-10-02')], closed: [OTHER] }))).toEqual([])
  })

  it('goes by the account its card is, when you said', () => {
    const paidB = r({ card: { last4: '1111' } })
    expect(ids(run({ notes: [], receipts: [paidB], statements: [A], cards: { '1111': OTHER } }))).toEqual(['receipt:r1'])
    expect(ids(run({ notes: [], receipts: [paidB], statements: [A, B], cards: { '1111': OTHER } }))).toEqual([])
  })

  it('is still counted on the last day of a statement, since its payment can post 5 days later', () => {
    expect(ids(run({ notes: [], receipts: [r()], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-05')] }))).toEqual(['receipt:r1'])
    expect(ids(run({ notes: [], receipts: [r()], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-09')] }))).toEqual(['receipt:r1'])
    expect(ids(run({ notes: [], receipts: [r()], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-10')] }))).toEqual([])
  })

  it('is not counted when a payment of exactly its pence is there under another name', () => {
    const seen = run({ notes: [], receipts: [r()], banks: [bank('2026-10-06', -10, 'ACME TRADING LTD')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-06')] })
    expect(ids(seen)).toEqual([])
    const far = run({ notes: [], receipts: [r()], banks: [bank('2026-10-20', -10, 'ACME TRADING LTD')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-06')] })
    expect(ids(far)).toEqual(['receipt:r1'])
  })

  it('is not stopped by a payment another receipt is linked to, nor by one a different note has taken', () => {
    const other = receipt('r0', 'Other Shop', '2026-10-06', 10)
    const banks = [bank('2026-10-06', -10, 'OTHER SHOP SOMETOWN')]
    const linked = run({ notes: [], receipts: [r(), other], banks, statements: [statement(ACCOUNT, '2026-10-01', '2026-10-06')] })
    expect(ids(linked)).toEqual(['receipt:r1'])
    const taken = run({ notes: [note('n', '2026-10-03', 10, 'Different thing')], receipts: [r()], banks, statements: [statement(ACCOUNT, '2026-10-01', '2026-10-06')] })
    expect(ids(taken)).toEqual(['receipt:r1'])
  })

  it('stays out when it is a maybe, a gift card or elsewhere', () => {
    const maybe = run({ notes: [], receipts: [r()], banks: [bank('2026-10-05', -9.5, 'GREENLEAF MARKET')], statements: [statement(ACCOUNT, '2026-10-01', '2026-10-05')] })
    expect(ids(maybe)).toEqual([])
  })
})

describe('a payment you noted that is on a statement is reachable and can be said not to be it', () => {
  it('loses your name for the line, and goes back to waiting, when you say that isn’t it', () => {
    const banks = [bank('2026-10-05', -4, 'COFFEE SHOP')]
    const was = run({ notes: [note('a', '2026-10-05', 4, 'Flat white', { kind: 'Eating out' })], banks })
    const lineId = was.lines[0]!.id
    const now = run({ notes: [note('a', '2026-10-05', 4, 'Flat white', { kind: 'Eating out', notThese: [lineId] })], banks })
    expect(now.of('a').state.state).toBe('waiting')
    const shown = overlayNoted(now.lines, now.result.byLine)[0]!
    expect(shown.label).toBeUndefined()
    expect(shown.kind).toBeUndefined()
    const covered = run({ notes: [note('a', '2026-10-05', 4, 'Flat white', { notThese: [lineId] })], banks, statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(covered.of('a').state.state).toBe('not-found')
  })
})

describe('repeats are paired without asking when every pairing gives the same result', () => {
  const coffee = (id: string, date: string, over: Partial<Noted> = {}) => note(id, date, 3.5, 'Coffee', over)
  const cafe = (date: string, shop = 'CORNER CAFE') => bank(date, -3.5, shop)

  it('pairs five alike notes with five alike lines', () => {
    const days = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09']
    const { of, result } = run({ notes: days.map((d, i) => coffee(`n${i}`, d)), banks: days.map((d) => cafe(d)) })
    expect(days.map((_, i) => of(`n${i}`).state.state)).toEqual(['matched', 'matched', 'matched', 'matched', 'matched'])
    expect(new Set(result.byLine.keys()).size).toBe(5)
    expect(result.waiting).toEqual([])
  })

  it('pairs what it can: three notes and two lines leave one waiting when the statements stop short, not found when they cover it', () => {
    const notes = [coffee('a', '2026-10-05'), coffee('b', '2026-10-06'), coffee('c', '2026-10-07')]
    const banks = [cafe('2026-10-05'), cafe('2026-10-07')]
    const short = run({ notes, banks, statements: [statement(ACCOUNT, '2026-10-01', '2026-10-09')] })
    expect(notes.map((n) => short.of(n.id).state.state).filter((x) => x === 'matched')).toHaveLength(2)
    expect(short.result.waiting).toHaveLength(1)
    const full = run({ notes, banks, statements: [statement(ACCOUNT, '2026-10-01', '2026-10-31')] })
    expect(notes.map((n) => full.of(n.id).state.state).sort()).toEqual(['matched', 'matched', 'not-found'])
    expect(full.result.waiting).toEqual([])
  })

  it('two alike notes and one line: one matches, one waits', () => {
    const { of } = run({ notes: [coffee('a', '2026-10-05'), coffee('b', '2026-10-05')], banks: [cafe('2026-10-05')] })
    expect(['a', 'b'].map((id) => of(id).state.state).sort()).toEqual(['matched', 'waiting'])
  })

  it('finds the full pairing where taking the first line that fits would leave one out', () => {
    // Line X (9 Oct) fits both notes, line Y (5 Oct) fits only the first: the first note must take Y.
    const { of } = run({ notes: [coffee('a', '2026-10-05'), coffee('b', '2026-10-08')], banks: [cafe('2026-10-09'), cafe('2026-10-05')] })
    expect(of('a').state.state).toBe('matched')
    expect(of('b').state.state).toBe('matched')
    expect(of('a').state).toMatchObject({ line: { date: '2026-10-05' } })
    expect(of('b').state).toMatchObject({ line: { date: '2026-10-09' } })
  })

  it('still asks when the notes are alike but the lines are two shops', () => {
    const { of } = run({ notes: [coffee('a', '2026-10-05'), coffee('b', '2026-10-06')], banks: [cafe('2026-10-05'), cafe('2026-10-06', 'OTHER KIOSK')] })
    expect(of('a').state.state).toBe('which')
    expect(of('b').state.state).toBe('which')
  })

  it('still asks when the lines are alike but the notes have different names', () => {
    const { of } = run({ notes: [coffee('a', '2026-10-05'), note('b', '2026-10-06', 3.5, 'Tea')], banks: [cafe('2026-10-05')] })
    expect(of('a').state.state).toBe('which')
    expect(of('b').state.state).toBe('which')
  })

  it('treats names alike whatever their capitals or spaces, but not a different kind or who it was for', () => {
    const banks = [cafe('2026-10-05')]
    const alike = run({ notes: [coffee('a', '2026-10-05'), note('b', '2026-10-05', 3.5, ' coffee ')], banks })
    expect(['a', 'b'].map((id) => alike.of(id).state.state).sort()).toEqual(['matched', 'waiting'])
    const kinds = run({ notes: [coffee('a', '2026-10-05'), coffee('b', '2026-10-05', { kind: 'Eating out' })], banks })
    expect(kinds.of('a').state.state).toBe('which')
  })

  it('asks rather than choose which of several alike lines a single note is', () => {
    const { of } = run({ notes: [coffee('a', '2026-10-05')], banks: [cafe('2026-10-05'), cafe('2026-10-07')] })
    expect(of('a').state.state).toBe('which')
  })

  it('keeps what you answered', () => {
    const banks = [cafe('2026-10-05'), cafe('2026-10-06')]
    const first = run({ notes: [coffee('a', '2026-10-05'), coffee('b', '2026-10-06')], banks })
    const second = run({ notes: [coffee('a', '2026-10-05', { matched: first.lines[1]!.id }), coffee('b', '2026-10-06')], banks })
    expect(second.of('a').state).toMatchObject({ state: 'matched', chosen: true, line: { id: first.lines[1]!.id } })
    expect(second.of('b').state).toMatchObject({ state: 'matched', line: { id: first.lines[0]!.id } })
  })
})

describe('what a noted payment says about the statement’s line', () => {
  it('leaves your own rename of that payment first, then the note’s name, then the payee’s', () => {
    const banks = [bank('2026-10-05', -4, 'COFFEE SHOP')]
    const renamed = run({ notes: [note('a', '2026-10-05', 4, 'Flat white')], banks, labels: { [banks[0]!.id]: 'My own name' } })
    expect(overlayNoted(renamed.lines, renamed.result.byLine)[0]!.label).toBe('My own name')
    const plain = run({ notes: [note('a', '2026-10-05', 4, 'Flat white')], banks })
    expect(overlayNoted(plain.lines, plain.result.byLine)[0]!.label).toBe('Flat white')
    expect(plain.lines[0]!.label).toBeUndefined()
  })

  it('gives that one line its kind over its payee’s, and its who-for unless you filed that payment yourself', () => {
    const banks = [bank('2026-10-05', -4, 'COFFEE SHOP'), bank('2026-10-20', -4, 'COFFEE SHOP')]
    const { lines, result } = run({ notes: [note('a', '2026-10-05', 4, 'Flat white', { kind: 'Eating out', forWho: 'Sam' })], banks })
    const shown = overlayNoted(lines, result.byLine)
    expect(kindOf(shown[0]!, { 'coffee shop': 'Shopping' })).toBe('Eating out')
    expect(kindOf(shown[1]!, { 'coffee shop': 'Shopping' })).toBe('Shopping')
    expect(shown[0]!.forWho).toBe('Sam')
    expect(shown[1]!.forWho).toBeUndefined()
    // A payment you filed yourself (even as nobody in particular) keeps what you said.
    const filed = overlayNoted(lines, result.byLine, { [lines[0]!.id]: '' })
    expect(filed[0]!.forWho).toBeUndefined()
  })
})

describe('counted in the totals, and left out of what is about statements', () => {
  const banks = [
    bank('2026-09-03', -50, 'GREENLEAF MARKET SOMETOWN'),
    bank('2026-09-17', -40, 'GREENLEAF MARKET SOMETOWN'),
    bank('2026-10-03', -80, 'GREENLEAF MARKET SOMETOWN'),
    bank('2026-08-05', -9.99, 'STREAMING EXAMPLE'),
    bank('2026-09-05', -9.99, 'STREAMING EXAMPLE'),
    bank('2026-10-05', -9.99, 'STREAMING EXAMPLE'),
  ]
  const statements = [statement(ACCOUNT, '2026-08-01', '2026-10-14')]
  const notes = [note('a', '2026-10-12', 15, 'Fireworks tickets', { kind: 'Giving', forWho: 'Sam' }), note('b', '2026-10-13', 20, 'Market stall', { account: 'cash' })]
  const { lines, result } = run({ notes, banks, statements })
  const today = '2026-10-20'

  it('puts them in money out, the kinds, who it was for, the chart’s months and the year', () => {
    const month = moneyMonth(lines, '2026-10', today, statements, new Set(), {}, result.waiting)
    const bankOnly = moneyMonth(lines, '2026-10', today, statements)
    expect(month.out).toBe(bankOnly.out + 3500)
    expect(month.waiting).toMatchObject({ out: 3500 })
    expect(month.outLines).toHaveLength(bankOnly.outLines.length + 2)
    expect([...month.kinds.ranked, ...month.kinds.others].find((g) => g.kind === 'Giving')?.total).toBe(1500)
    expect([...(month.forWho?.ranked ?? []), ...(month.forWho?.others ?? [])].find((g) => g.who === 'Sam')?.total).toBe(1500)
    expect(moneyMonthTotals(lines, '2026-10', 3, result.waiting).at(-1)!.out).toBe(bankOnly.out + 3500)
    expect(moneyYear(lines, '2026', today, statements, new Set(), {}, result.waiting).out).toBe(moneyYear(lines, '2026', today, statements).out + 3500)
  })

  it('keeps them out of what rose, last month’s comparison and regular payments', () => {
    const month = moneyMonth(lines, '2026-10', today, statements, new Set(), {}, result.waiting)
    const bankOnly = moneyMonth(lines, '2026-10', today, statements)
    expect(month.rose).toEqual(bankOnly.rose)
    expect(month.before).toEqual(bankOnly.before)
    expect(month.in).toBe(bankOnly.in)
    expect(regularPayments(lines, '2026-10', today).map((r) => r.payee.key)).toEqual(['streaming example'])
    expect(moneyMonthTotals(lines, '2026-10', 3).at(-1)!.out).toBe(bankOnly.out)
  })

  it('does not change how the statement’s own lines are read', () => {
    expect(classify(banks, new Set())).toEqual(lines)
    expect(lines.every((l) => !l.waiting)).toBe(true)
    expect(result.waiting.every((l) => l.moving === null && l.refund === false && l.amount < 0 && l.waiting)).toBe(true)
  })

  it('has ids that no statement line can have', () => {
    expect(result.waiting.every((l) => l.id.startsWith('noted:') || l.id.startsWith('receipt:'))).toBe(true)
  })
})

describe('payments you noted stay on the phone', () => {
  const filesIn = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? filesIn(join(dir, f)) : [join(dir, f)]))

  it('are read by no AI path: not by Ask, its quick answers, the reviews or the map, nor by anything in the AI service’s own code', () => {
    const paths = [...filesIn('src/lib'), ...filesIn('src/features/ask'), ...filesIn('src/features/insights'), ...filesIn('src/features/meaning'), 'src/domain/answers.ts', 'src/domain/aiReading.ts']
    const readers = paths.filter((p) => /\.tsx?$/.test(p) && /db\/noted|domain\/noted|\.noted\b|noted:/.test(readFileSync(p, 'utf8')))
    expect(readers).toEqual([])
  })
})
