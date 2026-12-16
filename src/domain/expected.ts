// A bill you listed counts on its due day until a statement shows the real payment (v0.66.0), and is then that payment and nothing
// more. Worked out fresh on every render; writes nothing.
import type { Bill, StatementRecord } from '../db/types'
import { addDays, dayNumber, formatPeriod } from '../lib/dates'
import { dueAfter } from './bills'
import { isTo, type MoneyLine, samePlace } from './money'
import { covers } from './noted'
import { money } from './shopping'
import { isInvestmentAccount } from './trading212'

/** A direct debit can leave a few days early (a weekend) and post up to a week late. */
export const EARLY = 3
export const LATE = 7
/** A payment you noted or a receipt this close to the due day, of the same pence, is the same purchase. */
const SAME = 5

export interface ExpectedResult {
  /** Due, on no statement yet, and counted; oldest first. */
  waiting: MoneyLine[]
  /** Statements cover the days and do not have it: left out, and listed with the reason. */
  missing: MoneyLine[]
  why: Map<string, string>
}

export interface ExpectedInput {
  bills: readonly Bill[]
  lines: readonly MoneyLine[]
  statements: readonly Pick<StatementRecord, 'account' | 'from' | 'to'>[]
  closed?: ReadonlySet<string>
  /** Cycles you said were not paid, as `billId:day`. */
  skipped?: ReadonlySet<string>
  /** What already counts without a statement (payments you noted, receipts). */
  already?: readonly MoneyLine[]
  today: string
}

export function expectedBills({ bills, lines, statements, closed = new Set(), skipped = new Set(), already = [], today }: ExpectedInput): ExpectedResult {
  const out = lines.filter((l) => l.amount < 0 && !l.moving && !l.waiting)
  const open = [...new Set(statements.map((s) => s.account))].filter((a) => !isInvestmentAccount(a) && !closed.has(a))
  const due = bills
    .flatMap((bill) => {
      const found: { bill: Bill; date: string; id: string }[] = []
      for (let k = 0, date = dueAfter(bill, 0); date <= today; date = dueAfter(bill, ++k)) if (!skipped.has(`${bill.id}:${date}`)) found.push({ bill, date, id: `${bill.id}:${date}` })
      return found
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  const usedLines = new Set<string>()
  const usedOthers = new Set<string>()
  const result: ExpectedResult = { waiting: [], missing: [], why: new Map() }
  for (const { bill, date, id } of due) {
    const paid = out
      .filter((l) => {
        const days = dayNumber(l.date) - dayNumber(date)
        return !usedLines.has(l.id) && days >= -EARLY && days <= LATE && (-l.amount === bill.amount || (bill.payee !== null && isTo(l, bill.payee)) || samePlace(bill.name, l.payee))
      })
      .sort((a, b) => Math.abs(dayNumber(a.date) - dayNumber(date)) - Math.abs(dayNumber(b.date) - dayNumber(date)))[0]
    if (paid) {
      usedLines.add(paid.id)
      continue
    }
    const same = already.find((l) => !usedOthers.has(l.id) && -l.amount === bill.amount && Math.abs(dayNumber(l.date) - dayNumber(date)) <= SAME)
    if (same) {
      usedOthers.add(same.id)
      continue
    }
    const line: MoneyLine = {
      id: `bill:${id}`,
      account: '',
      date,
      amount: -bill.amount,
      description: bill.name,
      type: '',
      balance: null,
      adds: true,
      createdAt: bill.createdAt,
      updatedAt: bill.updatedAt,
      payee: { key: bill.payee ?? bill.name.trim().toLowerCase(), name: bill.name },
      moving: null,
      refund: false,
      ...(bill.kind ? { kind: bill.kind } : {}),
      waiting: { by: 'bill', id },
    }
    const to = addDays(date, LATE)
    if (open.length && open.every((a) => covers(statements.filter((s) => s.account === a), date, to))) {
      result.missing.push(line)
      result.why.set(line.id, `Your statements cover ${formatPeriod(date, to)}, and none has this ${money(bill.amount, '£')} bill.`)
    } else result.waiting.push(line)
  }
  return result
}
