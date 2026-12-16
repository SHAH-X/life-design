import { useState } from 'react'
import type { StatementRecord } from '../../db/types'
import { quartersOf } from '../../domain/bills'
import { type BalanceMonth, committedOf, type MoneyLine, monthCoverage, monthEndBalances, moneyMonthTotals, moneyYear, type PayeeGroup } from '../../domain/money'
import { formatPeriod, monthName, monthYear } from '../../lib/dates'
import { hashFor } from '../../lib/route'
import { BalanceChart } from '../../ui/charts/BalanceChart'
import { Block, ForBlock, Item, KindsBlock, LineList, PayeeRow, paymentsWord, pounds, resultWords } from './AccountsMonth'
import { useMoney } from './MoneyContext'
import { Icon } from '../../ui/Icon'

// The year of your accounts (v0.20.27, #/money/2026): the same figures as a month, over the months you've brought in,
// by what it was for, who it went to, what was paid regularly, and the days with no statement. One page, no parts.
// Counts and amounts only: nothing averaged, rated or set as a limit.

/** An account's balance isn't known at a month's end: say which, and why. */
const unknownWords = (list: BalanceMonth['unknown'], name: (account: string) => string) =>
  `not known: ${list.map((u) => (u.why === 'statement' ? `no statement for ${name(u.account)}` : `${name(u.account)}’s last day can’t be told`)).join('; ')}`

/** Your balances at each month's end: what you hold as columns, what you owe said apart. */
function Balances({ ends, today, name }: { ends: ReturnType<typeof monthEndBalances>; today: string; name: (account: string) => string }) {
  const [active, setActive] = useState<number | null>(null)
  const thisMonth = today.slice(0, 7)
  const showOwed = ends.accounts.some((a) => a.owed)
  const months = ends.months.map((m) => {
    const lacking = m.unknown.filter((u) => !u.owed)
    const owing = m.unknown.filter((u) => u.owed)
    const held = m.held === null ? (lacking.length ? unknownWords(lacking, name) : 'nothing held') : m.held > 0 ? `${pounds(m.held)} held` : m.held < 0 ? `${pounds(-m.held)} overdrawn` : 'nothing held'
    const owed = m.owed === null ? (owing.length ? `owed ${unknownWords(owing, name)}` : '') : `${pounds(m.owed)} owed`
    return {
      key: m.month,
      axisLabel: monthName(m.month, 'short'),
      title: m.month === thisMonth ? `${monthName(m.month)} so far` : monthYear(m.month),
      value: m.held !== null && m.held > 0 ? m.held : 0,
      held,
      owed,
    }
  })
  const lastKnown = ends.months.map((m) => m.held !== null).lastIndexOf(true)
  return (
    <BalanceChart title="Held at each month’s end" months={months} summary="Tap a month" active={active} onActive={setActive} labelled={lastKnown < 0 ? months.length - 1 : lastKnown} showOwed={showOwed} />
  )
}

/** The biggest payees listed; every payee is still in its month. */
const BIGGEST = 10

/** A year of your accounts: its money out, in, where it went and what's missing. */
export function AccountsYear(props: {
  lines: readonly MoneyLine[]
  year: string
  today: string
  statements: readonly StatementRecord[]
  closed: ReadonlySet<string>
  /** Every year with something in it, oldest first: the years either side of this one. */
  years: readonly string[]
  /** What is on no statement yet and still counts (payments you noted, receipts). */
  waiting?: readonly MoneyLine[]
}) {
  const { lines, year, today, statements, closed, years, waiting = [] } = props
  const { kinds, names } = useMoney()
  const its = moneyYear(lines, year, today, statements, closed, kinds, waiting)
  const thisYear = today.slice(0, 4)
  const current = year === thisYear
  const earlier = years.filter((y) => y < year).at(-1)
  const later = year < thisYear ? (years.find((y) => y > year && y <= thisYear) ?? thisYear) : undefined
  const split = committedOf(its.outLines, its.regular)
  const result = resultWords(its.in, its.out)
  // A year is only as long as the statements brought in: say which months it covers.
  const span = its.months ? (its.months.first === its.months.last ? monthYear(its.months.first) : `${monthName(its.months.first, 'short')} – ${monthName(its.months.last, 'short')}`) : null
  const biggest = its.payees.out.ranked.slice(0, BIGGEST)
  const ends = monthEndBalances(lines, statements, closed, year, today)
  // Money out for each quarter, from the months with every statement in: one with a statement missing is left out, never counted as nothing.
  const totals = moneyMonthTotals(lines, `${year}-12`, 12)
  const complete = new Set(monthCoverage(statements, closed, totals.map((t) => t.month), today).filter((c) => c.complete).map((c) => c.month))
  const quarters = quartersOf(totals.filter((t) => complete.has(t.month)))
  const leftOut = totals.filter((t) => t.lines > 0 && !complete.has(t.month)).map((t) => monthName(t.month))
  /** "2026 Q3" as the months it covers: "Jul – Sep". */
  const quarterWords = (q: string) => {
    const first = (Number(q.slice(-1)) - 1) * 3 + 1
    return `${monthName(`${year}-${String(first).padStart(2, '0')}`, 'short')} – ${monthName(`${year}-${String(first + 2).padStart(2, '0')}`, 'short')}`
  }
  return (
    <>
      <header className="acc-hero">
        <div className="acc-hero-top">
          <p className="acc-label">{current ? 'So far this year' : 'The year'}</p>
          <nav className="acc-stepper" aria-label="Years">
            {earlier ? (
              <a className="acc-step" href={hashFor('money', earlier)} aria-label={`Earlier: ${earlier}`}><Icon name="chevron-left" /></a>
            ) : (
              <span className="acc-step" data-off="" aria-hidden="true"><Icon name="chevron-left" /></span>
            )}
            {later ? (
              <a className="acc-step" href={hashFor('money', later)} aria-label={`Later: ${later}`}><Icon name="chevron-right" /></a>
            ) : (
              <span className="acc-step" data-off="" aria-hidden="true"><Icon name="chevron-right" /></span>
            )}
          </nav>
        </div>
        <p className="acc-figure">
          <strong>
            {pounds(its.out)} <span>out</span>
          </strong>
        </p>
        <p className="acc-caption">
          {its.waiting.out > 0 ? `${pounds(its.out - its.waiting.out)} on statements · ${pounds(its.waiting.out)} not on a statement yet` : 'From your accounts'}
          {span ? ` · ${span}` : ''}
        </p>
        {split.committed > 0 ? (
          <>
            <div className="acc-split" aria-hidden="true">
              <span data-part="committed" style={{ flexGrow: split.committed }} />
              <span data-part="everyday" style={{ flexGrow: Math.max(split.everyday, 0) }} />
            </div>
            <p className="acc-caption">
              Committed {pounds(split.committed)} · Everyday {pounds(split.everyday)}
            </p>
          </>
        ) : null}
        {its.months ? (
          <div className="acc-stats" role="group" aria-label="Money in and payments out">
            <div className="acc-stat">
              <span className="acc-stat-label">Money in</span> <span className="acc-stat-value" data-in={its.in > 0 || undefined}>{its.in > 0 ? '+' : ''}{pounds(its.in)}</span>
            </div>
            <div className="acc-stat">
              <span className="acc-stat-label">Payments out</span> <span className="acc-stat-value">{paymentsWord(its.outLines.filter((l) => !l.refund).length)}</span>
            </div>
          </div>
        ) : (
          <p className="acc-caption">Nothing brought in for {year}.</p>
        )}
        {result ? <p className="acc-caption">{current ? `${result} so far` : result}</p> : null}
      </header>
      {its.outLines.length ? <KindsBlock kinds={its.kinds} totalOut={its.out} /> : null}
      {its.forWho ? <ForBlock who={its.forWho} /> : null}
      {quarters.length ? (
        <Block title="By quarter" status="Money out for each three months, from the months with every statement in">
          <ul className="acc-list">
            {quarters.map((q) => (
              <li key={q.quarter} className="acc-li">
                <div className="acc-row">
                  <span className="acc-row-text">
                    <span className="acc-row-title">{quarterWords(q.quarter)}</span> {q.months < 3 ? <span className="acc-row-sub">{q.months} of 3 months</span> : null}
                  </span>{' '}
                  <span className="acc-row-value">{pounds(q.out)}</span>
                </div>
              </li>
            ))}
          </ul>
          {leftOut.length ? <p className="acc-caption">Left out: {leftOut.join(', ')}. The month isn’t over, or a statement for it is missing.</p> : null}
        </Block>
      ) : null}
      {biggest.length ? (
        <Block title="Biggest payees" status={its.payees.out.ranked.length > BIGGEST ? `The ${BIGGEST} biggest, paid 3 times or more` : 'Paid 3 times or more, biggest first'}>
          <ul className="acc-list">
            {biggest.map((g: PayeeGroup) => (
              <PayeeRow key={g.payee.key} group={g} out />
            ))}
          </ul>
        </Block>
      ) : null}
      {its.regular.length ? (
        <Block title="Regular payments" status={`${pounds(its.regular.reduce((sum, r) => sum + r.total, 0))} paid in ${year}`}>
          <ul className="acc-list">
            {its.regular.map((r) => (
              <Item key={r.payee.key} title={r.payee.name} sub={`every ${r.every} · ${paymentsWord(r.lines.length)}`} value={pounds(r.total)}>
                <LineList lines={r.lines} />
              </Item>
            ))}
          </ul>
        </Block>
      ) : null}
      {ends.months.length ? (
        <Block title="At each month’s end" status={ends.accounts.some((a) => a.owed) ? 'Held in your accounts; what you owe is kept apart' : 'Held in your accounts'}>
          <Balances ends={ends} today={today} name={(account) => names.get(account) ?? account} />
        </Block>
      ) : null}
      {its.gaps.length ? (
        <Block title="Not brought in" status="Days with no statement, left out of these figures">
          <ul className="acc-list">
            {its.gaps.map((g) => (
              <li key={`${g.account}-${g.from}`} className="acc-li">
                <div className="acc-row">
                  <span className="acc-row-text">
                    <span className="acc-row-title">{names.get(g.account) ?? g.account}</span>
                    <span className="acc-row-sub">{formatPeriod(g.from, g.to)}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
    </>
  )
}
