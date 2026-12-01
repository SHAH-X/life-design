// Trading 212's costs and charges, profit and loss, and income (v0.36.0, owner 2026-11-19): a month at a time, from the
// trades, dividends and interest read from its Activity statement (src/domain/trading212.ts). Plain sums as printed:
// nothing averaged, rated, compared or called good or bad (DECISIONS, "Never"); groups are ranked only with MIN_COUNT sales.
// The month's net (v0.59.0, owner 2026-12-01) is the closed result less what was paid to trade, plus the income: the statement
// prints dividends after their tax, so the tax is a note on the income and never a cost taken off a second time.
import { MIN_COUNT } from '../analysis/stats'
import type { InvestLine, InvestSummary } from '../db/types'
import { dayMonth } from '../lib/dates'
import type { Ranked } from './money'
import { groupBy } from './shopping'

/** What a month's sales of one instrument made or lost. */
export interface InvestGroup {
  instrument: string
  /** In pence; negative is lost. */
  result: number
  lines: InvestLine[]
}

export interface InvestingMonth {
  month: string
  /** How many trades (buys and sells) there were. */
  trades: number
  /** What was paid to trade: FX fees and exchange and government fees. Not the tax withheld on dividends (see `income`). */
  costs: {
    fxFees: number
    /** Exchange and government fees (stamp duty and the like), "third-party fees" on the overview. */
    fees: number
    total: number
    fxLines: InvestLine[]
    feeLines: InvestLine[]
  }
  /** What the month made once what was paid to trade is off and the income is on: the closed result - FX fees - exchange and
   *  government fees + dividends (after tax) + interest. Only what is realised: what is still held is never in it. */
  net: number
  result: {
    /** What the month's sales made (negative: lost), as the statement prints it, before the month's fees. */
    closed: number
    sells: number
    byInstrument: Ranked<InvestGroup>
    /** What each account held at the end of the statement that ends in this month (the latest one for an account): its
     *  value and what it still held's result, as printed. */
    held: InvestSummary[]
  }
  /** Dividends as printed, after the tax withheld on them; `tax` and `taxLines` say what was withheld (worked out in pounds from the
   *  printed rate), a note on the dividends and not a cost. */
  income: { dividends: number; dividendLines: InvestLine[]; interest: number; interestLines: InvestLine[]; tax: number; taxLines: InvestLine[] }
  /** Whether a statement with its own totals covers the month, and what its lines didn't add up to. */
  checked: boolean
  mismatches: string[]
}

/** The months with any line, oldest first. */
export const investingMonths = (lines: readonly InvestLine[]): string[] => [...new Set(lines.map((l) => l.date.slice(0, 7)))].sort()

const total = (lines: readonly InvestLine[], of: (l: InvestLine) => number) => lines.reduce((sum, l) => sum + of(l), 0)

/** The latest statement of each account that ends in the month, accounts in name order. */
const heldIn = (summaries: readonly InvestSummary[], month: string): InvestSummary[] => {
  const latest = new Map<string, InvestSummary>()
  for (const s of summaries.filter((s) => s.to.slice(0, 7) === month)) if (!latest.has(s.account) || s.to > latest.get(s.account)!.to) latest.set(s.account, s)
  return [...latest.values()].sort((a, b) => a.account.localeCompare(b.account))
}

export function investingMonth(all: readonly InvestLine[], summaries: readonly InvestSummary[], month: string): InvestingMonth {
  const lines = all.filter((l) => l.date.slice(0, 7) === month)
  const trades = lines.filter((l) => l.kind === 'trade')
  const sells = trades.filter((l) => l.direction === 'Sell')
  const dividends = lines.filter((l) => l.kind === 'dividend')
  const interest = lines.filter((l) => l.kind === 'interest')
  const fxLines = trades.filter((l) => l.fxFee !== 0)
  const feeLines = trades.filter((l) => l.fees !== 0)
  const taxLines = dividends.filter((l) => l.tax !== 0)
  const groups = groupBy(sells, (l) => l.instrument).map((same): InvestGroup => ({ instrument: same[0]!.instrument, result: total(same, (l) => l.result ?? 0), lines: same }))
  // A statement checks the month only when its days reach all the month's lines (audit 2026-11-20): one that covers the first days
  // of a month a later document fills in has checked those, not the month.
  const days = lines.map((l) => l.date).sort()
  const covering = summaries.filter((s) => (days.length ? s.from <= days[0]! && s.to >= days.at(-1)! : s.from.slice(0, 7) <= month && month <= s.to.slice(0, 7)))
  const fx = total(trades, (l) => l.fxFee)
  const fees = total(trades, (l) => l.fees)
  const tax = total(dividends, (l) => l.tax)
  const closed = total(sells, (l) => l.result ?? 0)
  const paid = total(dividends, (l) => l.value)
  const earned = total(interest, (l) => l.value)
  return {
    month,
    trades: trades.length,
    costs: { fxFees: fx, fees, total: fx + fees, fxLines, feeLines },
    // The statement prints its closed result before the fees (its own account value takes them off apart), and its dividends after tax.
    net: closed - fx - fees + paid + earned,
    result: {
      closed,
      sells: sells.length,
      byInstrument: {
        ranked: groups.filter((g) => g.lines.length >= MIN_COUNT).sort((a, b) => b.result - a.result),
        others: groups.filter((g) => g.lines.length < MIN_COUNT).sort((a, b) => a.instrument.localeCompare(b.instrument, 'en', { sensitivity: 'base' })),
      },
      held: heldIn(summaries, month),
    },
    income: { dividends: paid, dividendLines: dividends, interest: earned, interestLines: interest, tax, taxLines },
    checked: covering.length > 0,
    mismatches: [...new Set(covering.flatMap((s) => s.mismatches.map((m) => `${dayMonth(s.from)} – ${dayMonth(s.to)}: ${m}`)))],
  }
}
