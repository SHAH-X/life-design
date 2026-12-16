// Payments you name when you make them (v0.65.0): the month's figure is current, and when the statement comes in the app finds the same
// payment, shows your name for it and counts it once. Everything here is worked out fresh from what is kept, on every render, and
// writes nothing: a statement's lines, what you said about a payee and what you named a payment stay exactly as they were.
import type { Noted, StatementRecord } from '../db/types'
import { addDays, dayMonth, dayNumber, formatPeriod } from '../lib/dates'
import { cardAccountOf, type MoneyLine, type ReceiptOutcome } from './money'
import { type KnownReceipt, money, onCard } from './shopping'
import { isInvestmentAccount } from './trading212'

/** What `Noted.account` holds for a payment made in cash. */
export const CASH = 'cash'

/** A card payment can post a day before the day it was made (a late evening) and up to this many days after. */
export const DAYS_BEFORE = 1
export const DAYS_AFTER = 5

/** A note and a receipt are the same purchase when they are at most this many days apart. */
const SAME_PURCHASE_DAYS = 1

export type NotedState =
  /** It is a line on a statement: counted there, under your name. `chosen`: you picked it, rather than the app finding it. */
  | { state: 'matched'; line: MoneyLine; chosen: boolean }
  /** More than one payment could be it (or more than one note could be this payment): asks. Counted nowhere extra, since the
   *  purchase is already among the statement's lines. */
  | { state: 'which'; candidates: MoneyLine[] }
  /** Not on a statement yet, or paid in cash: counted in its month. */
  | { state: 'waiting' }
  /** Statements cover every day it could be on, and it is not there: left out of the totals, listed with the reason. */
  | { state: 'not-found'; why: string }

export interface NotedItem {
  note: Noted
  /** The note as a payment, for lists (`waiting` is set; whether it counts is `counted`). */
  line: MoneyLine
  state: NotedState
  /** Whether it is in the totals as a payment of its own. */
  counted: boolean
  /** The receipt for the same purchase, counted once with this note. */
  twin?: KnownReceipt
  /** Receipts that could be the same purchase and are not settled: you are asked, and meanwhile only the note counts. */
  maybeReceipts: KnownReceipt[]
}

export interface NotedResult {
  items: NotedItem[]
  /** What counts, as payments out: notes and receipts that are on no statement yet, oldest first. */
  waiting: MoneyLine[]
  /** The statement line each matched note is, by the line's id. */
  byLine: Map<string, Noted>
}

export interface NotedInput {
  notes: readonly Noted[]
  /** The statements' lines as Money reads them. */
  lines: readonly MoneyLine[]
  statements: readonly Pick<StatementRecord, 'account' | 'from' | 'to'>[]
  closed?: ReadonlySet<string>
  receipts?: readonly KnownReceipt[]
  /** What became of each receipt (`receiptOutcomes`), worked out even with no statement in: "not in" is a receipt waiting. */
  outcomes?: ReadonlyMap<string, ReceiptOutcome>
  /** Each account by the name it is shown by. */
  names?: ReadonlyMap<string, string>
  /** Which account each card is (`CARD_ACCOUNTS`), for where a receipt is looked for. */
  cards?: Readonly<Record<string, string>>
  /** The receipt each statement line is linked to (`linkReceipts`): such a line is not another receipt's payment. */
  links?: ReadonlyMap<string, KnownReceipt>
}

/** A payment you noted, as a payment out. Its id can never be a statement line's. */
export function noteLine(note: Noted): MoneyLine {
  return {
    id: `noted:${note.id}`,
    account: note.account === CASH ? 'Cash' : (note.account ?? ''),
    date: note.date,
    amount: -note.amount,
    description: note.name,
    type: '',
    balance: null,
    adds: true,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    payee: { key: note.name.trim().toLowerCase(), name: note.name },
    moving: null,
    refund: false,
    ...(note.kind ? { kind: note.kind } : {}),
    ...(note.forWho ? { forWho: note.forWho } : {}),
    waiting: { by: 'note', id: note.id },
  }
}

/** A receipt with no payment yet, as a payment out of what went on the card. */
export function receiptLine(receipt: KnownReceipt): MoneyLine {
  const shop = receipt.shop.trim() || 'Receipt'
  return {
    id: `receipt:${receipt.id}`,
    account: '',
    date: receipt.date,
    amount: -onCard(receipt),
    description: shop,
    type: '',
    balance: null,
    adds: true,
    createdAt: 0,
    updatedAt: 0,
    payee: { key: shop.toLowerCase(), name: shop },
    moving: null,
    refund: false,
    waiting: { by: 'receipt', id: receipt.id },
  }
}

/** Whether statements cover every day from `from` to `to`, together. */
export function covers(spans: readonly { from: string; to: string }[], from: string, to: string): boolean {
  let day = from
  while (day <= to) {
    const reach = spans.filter((s) => s.from <= day && s.to >= day).reduce((latest, s) => (s.to > latest ? s.to : latest), '')
    if (!reach) return false
    day = addDays(reach, 1)
  }
  return true
}

const apart = (a: string, b: string) => Math.abs(dayNumber(a) - dayNumber(b))

/** Each payment you noted: found on a statement, asked about, still waiting, or not found. See the file's top for what counts. */
export function notedResult(input: NotedInput): NotedResult {
  const { lines, statements, closed = new Set<string>(), receipts = [], outcomes = new Map<string, ReceiptOutcome>(), names = new Map<string, string>(), cards = {}, links = new Map<string, KnownReceipt>() } = input
  const notes = [...input.notes].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  const shown = (account: string) => names.get(account) ?? account
  const out = lines.filter((l) => l.amount < 0 && !l.moving && !l.waiting)
  const byId = new Map(out.map((l) => [l.id, l]))

  // What you chose comes first, a payment to one note; a choice of a line that is gone is no choice (it is found again by itself).
  const taken = new Map<string, Noted>()
  for (const note of notes) {
    const line = note.account === CASH || !note.matched ? undefined : byId.get(note.matched)
    if (line && !taken.has(line.id)) taken.set(line.id, note)
  }
  const chosenBy = new Map([...taken].map(([lineId, note]) => [note.id, lineId]))

  const candidatesOf = (note: Noted): MoneyLine[] =>
    note.account === CASH
      ? []
      : out.filter(
          (l) =>
            !taken.has(l.id) &&
            !note.notThese.includes(l.id) &&
            -l.amount === note.amount &&
            (note.account === null || l.account === note.account) &&
            dayNumber(l.date) - dayNumber(note.date) >= -DAYS_BEFORE &&
            dayNumber(l.date) - dayNumber(note.date) <= DAYS_AFTER,
        )
  const open = notes.filter((n) => !chosenBy.has(n.id))
  const candidates = new Map(open.map((n) => [n.id, candidatesOf(n)]))
  const notesFor = new Map<string, Noted[]>()
  for (const n of open) for (const l of candidates.get(n.id)!) notesFor.set(l.id, [...(notesFor.get(l.id) ?? []), n])

  const accounts = [...new Set(statements.map((st) => st.account))].filter((a) => !isInvestmentAccount(a))
  // Whether statements cover every day from `from` to `to`: for the account said, or for every open account when none is.
  const covered = (account: string | null, from: string, to: string): boolean => {
    const required = account !== null ? [account] : accounts.filter((a) => !closed.has(a))
    return required.length > 0 && required.every((a) => covers(statements.filter((st) => st.account === a), from, to))
  }
  const notFound = (note: Noted): string | null => {
    const from = note.date
    const to = addDays(note.date, DAYS_AFTER)
    const named = note.account !== null && note.account !== CASH
    if (!covered(named ? note.account : null, from, to)) return null
    const days = formatPeriod(from, to)
    const pay = money(note.amount, '£')
    return named ? `${shown(note.account!)}’s statements cover ${days}, and have no payment of ${pay}.` : `Your statements cover ${days}, and none has a payment of ${pay}.`
  }
  const leftOver = (note: Noted): NotedState => {
    const why = notFound(note)
    return why === null ? { state: 'waiting' } : { state: 'not-found', why }
  }

  // Alike repeats are paired without asking (five coffees at one café): where a connected group of open notes and candidate lines has
  // notes all alike and lines all alike, and no more lines than notes, any pairing gives the same result, so as many as fit are paired
  // in date order (lines in order, each taking the earliest note whose days include it, which is the most that can be paired).
  const alikeNote = (n: Noted) => [n.name.toLowerCase().replace(/\s+/g, ''), n.kind, n.account ?? '', n.forWho.trim().toLowerCase()].join('|')
  const alikeLine = (l: MoneyLine) => `${l.payee.key}|${l.account}`
  const paired = new Map<string, MoneyLine>()
  const settled = new Set<string>()
  const seen = new Set<string>()
  for (const start of open) {
    if (seen.has(start.id) || !candidates.get(start.id)!.length) continue
    const group = { notes: new Map<string, Noted>(), lines: new Map<string, MoneyLine>() }
    const todo = [start]
    while (todo.length) {
      const n = todo.pop()!
      if (group.notes.has(n.id)) continue
      group.notes.set(n.id, n)
      seen.add(n.id)
      for (const l of candidates.get(n.id)!) {
        group.lines.set(l.id, l)
        todo.push(...notesFor.get(l.id)!)
      }
    }
    const ns = [...group.notes.values()].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    const ls = [...group.lines.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    if (new Set(ns.map(alikeNote)).size !== 1 || new Set(ls.map(alikeLine)).size !== 1 || ls.length > ns.length) continue
    const free = [...ns]
    for (const line of ls) {
      const at = free.findIndex((n) => candidates.get(n.id)!.some((l) => l.id === line.id))
      if (at < 0) continue
      paired.set(free[at]!.id, line)
      free.splice(at, 1)
    }
    for (const n of ns) settled.add(n.id)
  }

  const states = new Map<string, NotedState>()
  for (const note of notes) {
    const lineId = chosenBy.get(note.id)
    if (lineId) {
      states.set(note.id, { state: 'matched', line: byId.get(lineId)!, chosen: true })
      continue
    }
    if (settled.has(note.id)) {
      const line = paired.get(note.id)
      states.set(note.id, line ? { state: 'matched', line, chosen: false } : leftOver(note))
      continue
    }
    // Cash is on no statement: it is the record, and always counts.
    if (note.account === CASH) {
      states.set(note.id, { state: 'waiting' })
      continue
    }
    const found = candidates.get(note.id)!
    const only = found.length === 1 && notesFor.get(found[0]!.id)!.length === 1 ? found[0]! : undefined
    if (only) states.set(note.id, { state: 'matched', line: only, chosen: false })
    else if (found.length) states.set(note.id, { state: 'which', candidates: found })
    else states.set(note.id, leftOver(note))
  }

  // Receipts with no payment yet: dated, in pounds, what went on the card, and only while their statement is not in (`receiptOutcomes`
  // says "not in", also with no statement at all). A refund slip, a copy, one held back, one paid wholly by gift card or points, or
  // paid elsewhere is not one.
  // It waits while its outcome is "not in", or "none" while statements do not yet cover its day to DAYS_AFTER for its account (a card
  // payment can post that late, and one account's statement says nothing of another's); and not when a payment of exactly its pence is
  // there, whatever its name (a shop's name on a receipt and on a statement often differ), that no other receipt or note has.
  const matchedLines = new Set([...states.values()].flatMap((st) => (st.state === 'matched' ? [st.line.id] : [])))
  const waitingReceipts = receipts.filter((r) => {
    if (!r.dated || r.refund || r.held || r.points || onCard(r) <= 0) return false
    const outcome = outcomes.get(r.id)?.state
    if (outcome === 'not-in') return true
    if (outcome !== 'none') return false
    const said = cardAccountOf(r, cards) ?? null
    if (covered(said, r.date, addDays(r.date, DAYS_AFTER))) return false
    const there = out.some(
      (l) =>
        -l.amount === onCard(r) &&
        (said === null || l.account === said) &&
        !links.has(l.id) &&
        !taken.has(l.id) &&
        !matchedLines.has(l.id) &&
        dayNumber(l.date) - dayNumber(r.date) >= -DAYS_BEFORE &&
        dayNumber(l.date) - dayNumber(r.date) <= DAYS_AFTER,
    )
    return !there
  })
  const standIn = new Set(notes.filter((n) => states.get(n.id)!.state !== 'not-found').map((n) => n.id))
  const closeBy = (note: Noted, r: KnownReceipt) => note.amount === onCard(r) && apart(note.date, r.date) <= SAME_PURCHASE_DAYS && !note.notSame.includes(r.id)
  const twins = new Map<string, KnownReceipt>()
  const usedReceipts = new Set<string>()
  for (const note of notes) {
    const r = standIn.has(note.id) && note.sameAs ? waitingReceipts.find((x) => x.id === note.sameAs) : undefined
    if (r && !usedReceipts.has(r.id)) {
      twins.set(note.id, r)
      usedReceipts.add(r.id)
    }
  }
  const free = notes.filter((n) => standIn.has(n.id) && !twins.has(n.id))
  const left = waitingReceipts.filter((r) => !usedReceipts.has(r.id))
  const receiptsFor = (n: Noted) => left.filter((r) => closeBy(n, r))
  const notesOf = (r: KnownReceipt) => free.filter((n) => closeBy(n, r))
  const unsure = new Map<string, KnownReceipt[]>()
  for (const note of free) {
    const maybe = receiptsFor(note)
    const one = maybe.length === 1 && notesOf(maybe[0]!).length === 1 ? maybe[0]! : undefined
    if (one) {
      twins.set(note.id, one)
      usedReceipts.add(one.id)
    } else if (maybe.length) unsure.set(note.id, maybe)
  }
  // Not clear which is which: the note counts, the receipt does not, so nothing is counted twice while you are asked.
  const doubtful = new Set([...unsure.values()].flat().map((r) => r.id))

  const items = notes.map((note): NotedItem => {
    const state = states.get(note.id)!
    return { note, line: noteLine(note), state, counted: state.state === 'waiting', ...(twins.has(note.id) ? { twin: twins.get(note.id)! } : {}), maybeReceipts: unsure.get(note.id) ?? [] }
  })
  const counted = [
    ...items.filter((i) => i.counted).map((i) => i.line),
    ...waitingReceipts.filter((r) => !usedReceipts.has(r.id) && !doubtful.has(r.id)).map(receiptLine),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))

  const byLine = new Map<string, Noted>()
  for (const item of items) if (item.state.state === 'matched') byLine.set(item.state.line.id, item.note)
  return { items: items.sort((a, b) => b.note.date.localeCompare(a.note.date) || a.note.id.localeCompare(b.note.id)), waiting: counted, byLine }
}

/** The statement's lines with what you said about each payment you noted that is one: its name unless you renamed that payment
 *  yourself, its kind for that line alone, and who it was for unless you filed that payment yourself (`paymentFor`). Nothing is
 *  written: the lines as the statement printed them are the ones kept. */
export function overlayNoted(lines: readonly MoneyLine[], byLine: ReadonlyMap<string, Noted>, paymentFor: Readonly<Record<string, string>> = {}): MoneyLine[] {
  if (!byLine.size) return [...lines]
  return lines.map((line) => {
    const note = byLine.get(line.id)
    if (!note) return line
    const filed = line.id in paymentFor
    return {
      ...line,
      ...(line.label === undefined ? { label: note.name } : {}),
      ...(note.kind ? { kind: note.kind } : {}),
      ...(!filed && note.forWho ? { forWho: note.forWho } : {}),
    }
  })
}

/** How a payment that is on no statement yet is said in a list, after its day: "cash", or what it was paid with and that it is not
 *  on a statement yet. `account` shows an account by its name. */
export function waitingWords(line: Pick<MoneyLine, 'account' | 'waiting'>, account: (name: string) => string): string {
  if (line.waiting?.by === 'receipt') return 'receipt · not on a statement yet'
  if (line.waiting?.by === 'bill') return 'bill due · not on a statement yet'
  if (line.account === 'Cash') return 'cash'
  return line.account ? `out of ${account(line.account)} · not on a statement yet` : 'not on a statement yet'
}

/** "6 of your 7 noted payments found": which of the payments you noted that a statement could show are on one now. Cash is not asked
 *  of a statement. Null when there were none to find. */
export function foundWords(before: readonly string[], result: NotedResult): string | null {
  if (!before.length) return null
  const found = before.filter((id) => result.items.find((i) => i.note.id === id)?.state.state === 'matched').length
  return `${found} of your ${before.length} noted payment${before.length === 1 ? '' : 's'} found`
}

/** The payments you noted that a statement coming in could still show: counted or asked about, and not cash. */
export const findable = (result: NotedResult): string[] => result.items.filter((i) => i.note.account !== CASH && (i.state.state === 'waiting' || i.state.state === 'which')).map((i) => i.note.id)

/** What a note says in a list, under its name: "5 Oct · cash" or "5 Oct · Monzo · not on a statement yet". */
export function noteSays(item: NotedItem, account: (name: string) => string): string {
  const way = item.note.account === CASH ? 'cash' : item.note.account ? account(item.note.account) : ''
  return [dayMonth(item.note.date), way].filter(Boolean).join(' · ')
}
