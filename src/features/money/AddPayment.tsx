import { useId, useState } from 'react'
import { useUndo } from '../../app/undo'
import { answerNoted, removeNoted, restoreNoted, saveNoted } from '../../db/noted'
import { type MoneyLine, nameOf, PAYMENT_KINDS } from '../../domain/money'
import { CASH, type NotedItem, noteSays, waitingWords } from '../../domain/noted'
import { isInvestmentAccount } from '../../domain/trading212'
import { amountField, money, parseMoney } from '../../lib/money'
import { dayMonth, shortDayMonth } from '../../lib/dates'
import { Dialog } from '../../ui/Dialog'
import { useMoney } from './MoneyContext'
import { Block, paymentsWord } from './AccountsMonth'
import { PaymentRow } from './PaymentRow'

// "Add a payment" (v0.65.0): you name a payment when you make it, and the month's figure is current. When its statement comes in the
// app finds the same payment, shows your name for it and counts it once (src/domain/noted.ts). Only the amount and what it was are
// asked; the day, the category, what it was paid with and who it was for are there if you want them, and skippable.

/** The button that opens the sheet: on Money's Accounts view, with statements in or not. */
export function AddPaymentButton() {
  const { addPayment } = useMoney()
  return (
    <button type="button" className="wide top-gap" onClick={addPayment}>
      Add a payment
    </button>
  )
}

/** A payment to add, or one you noted to change: its amount and what it was first, then the rest if you want it. What became of it
 *  (found on a statement, which of two it was, not found, the same as a receipt) is said and asked here too. */
export function NotedSheet({ item, today, names, forNames, onClose }: { item: NotedItem | null; today: string; names: readonly string[]; forNames: readonly string[]; onClose: () => void }) {
  const note = item?.note ?? null
  const { names: accountNames, open: openReceipt } = useMoney()
  const offerUndo = useUndo()
  const [amount, setAmount] = useState(note ? amountField(note.amount) : '')
  const [name, setName] = useState(note?.name ?? '')
  const [date, setDate] = useState(note?.date ?? today)
  const [kind, setKind] = useState(note?.kind ?? '')
  const [account, setAccount] = useState(note?.account ?? '')
  const [forWho, setForWho] = useState(note?.forWho ?? '')
  const [more, setMore] = useState(Boolean(note && (note.date !== today || note.kind || note.account || note.forWho)))
  const [problem, setProblem] = useState<string | null>(null)
  const listId = useId()
  const shown = (name: string) => accountNames.get(name) ?? name

  async function save() {
    const pence = parseMoney(amount)
    if (pence === null || pence <= 0) return setProblem('The amount isn’t one. Type what it cost, like 12.50.')
    if (!name.trim()) return setProblem('Say what it was, like “Lunch” or “Council tax”.')
    if (!date) return setProblem('Choose the day.')
    try {
      await saveNoted({ date, amount: pence, name, kind, account: account || null, forWho }, note?.id ?? null)
      onClose()
    } catch {
      // A save that fails is explained by the save-error prompt (src/db/saveErrors.ts).
    }
  }

  async function remove() {
    if (!note) return
    const was = await removeNoted(note.id)
    onClose()
    if (was) offerUndo('Payment deleted', () => restoreNoted(was))
  }

  const state = item?.state
  const answer = (patch: Parameters<typeof answerNoted>[1]) => void answerNoted(note!.id, patch)
  return (
    <Dialog
      title={note ? 'Change this payment' : 'Add a payment'}
      onClose={onClose}
      full
      footer={
        <button type="button" className="primary wide" onClick={() => void save()}>
          Save
        </button>
      }
    >
      <label className="field">
        <span>How much</span>
        <input inputMode="decimal" value={amount} placeholder="12.50" onChange={(e) => setAmount(e.target.value)} data-autofocus />
      </label>
      <label className="field">
        <span>What was it?</span>
        <input value={name} autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="button" className="small-link" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Fewer details' : 'More: day, category, paid with, who it was for'}
      </button>
      {more ? (
        <>
          <label className="field">
            <span>Day</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Category</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Not said</option>
              {PAYMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Paid with</span>
            <select value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">Not sure</option>
              <option value={CASH}>Cash</option>
              {names.map((a) => (
                <option key={a} value={a}>
                  {shown(a)}
                </option>
              ))}
              {/* An account you named that has since been taken out stays what it was, until you change it. */}
              {account && account !== CASH && !names.includes(account) ? <option value={account}>{account}</option> : null}
            </select>
          </label>
          <label className="field">
            <span>Who was it for?</span>
            <input value={forWho} list={listId} maxLength={30} placeholder="Nobody in particular" onChange={(e) => setForWho(e.target.value)} />
            <datalist id={listId}>
              {forNames.map((who) => (
                <option key={who} value={who} />
              ))}
            </datalist>
          </label>
        </>
      ) : null}
      {problem ? (
        <p className="error small" role="alert">
          {problem}
        </p>
      ) : null}
      {item && state ? (
        <section className="noted-state" aria-label="What became of it">
          {state.state === 'waiting' ? <p className="muted small">{note?.account === CASH ? 'Paid in cash: it always counts.' : 'Not on a statement yet. It counts in its month until it is.'}</p> : null}
          {state.state === 'not-found' ? (
            <p className="muted small" role="status">
              Not found: {state.why} It is left out of your totals. Change its day, amount or account, or take it off.
            </p>
          ) : null}
          {state.state === 'matched' ? (
            <>
              <p className="muted small">
                On your statement: {shortDayMonth(state.line.date)} · {state.line.payee.name} · {shown(state.line.account)}. It counts once, as that payment.
              </p>
              <button type="button" className="small-link" onClick={() => answer({ matched: null, notThese: [...note!.notThese, state.line.id] })}>
                That isn’t it
              </button>
            </>
          ) : null}
          {state.state === 'which' ? (
            <>
              <p className="question-text">Which was it?</p>
              <p className="muted small">Each of these is already on your statements and counted there.</p>
              <div className="payment-actions">
                {state.candidates.map((line) => (
                  <button key={line.id} type="button" className="wide" onClick={() => answer({ matched: line.id })}>
                    {shortDayMonth(line.date)} · {nameOf(line)} · {shown(line.account)} · {money(-line.amount, '£')}
                  </button>
                ))}
                <button type="button" className="wide" onClick={() => answer({ notThese: [...new Set([...note!.notThese, ...state.candidates.map((l) => l.id)])] })}>
                  None of these
                </button>
              </div>
            </>
          ) : null}
          {item.twin ? (
            <>
              <p className="muted small">
                Counted once with your receipt at {item.twin.shop || 'a shop'} on {dayMonth(item.twin.date)}.
              </p>
              <button type="button" className="small-link" onClick={() => openReceipt(item.twin!)}>
                Open the receipt
              </button>
              <button type="button" className="small-link" onClick={() => answer({ sameAs: null, notSame: [...new Set([...note!.notSame, item.twin!.id])] })}>
                Not the same purchase
              </button>
            </>
          ) : null}
          {item.maybeReceipts.map((r) => (
            <div key={r.id}>
              <p className="question-text">Is this your receipt at {r.shop || 'a shop'} on {dayMonth(r.date)}?</p>
              <p className="muted small">Same amount, a day apart. Until you say, only this payment counts.</p>
              <div className="payment-actions">
                <button type="button" className="wide" onClick={() => answer({ sameAs: r.id })}>
                  Yes, the same purchase
                </button>
                <button type="button" className="wide" onClick={() => answer({ notSame: [...new Set([...note!.notSame, r.id])] })}>
                  No, a different one
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}
      {note ? (
        <button type="button" className="small-link" onClick={() => void remove()}>
          Delete this payment
        </button>
      ) : null}
    </Dialog>
  )
}

/** The accounts a payment can be said to be paid with: those statements were brought in for, not Trading 212's. */
export const payableAccounts = (accounts: Iterable<string>): string[] => [...accounts].filter((a) => !isInvestmentAccount(a)).sort()

/** The month's lists: what is not on a statement yet (and counted), what to answer, and what was not found. The payments are listed
 *  through `PaymentRow`, so each opens the same sheet wherever it is seen. A note swipes away with Undo. */
export function NotedBlocks({ month, thisMonth, waiting, missingBills = [], billWhy = new Map() }: { month: string; thisMonth: string; waiting: readonly MoneyLine[]; missingBills?: readonly MoneyLine[]; billWhy?: ReadonlyMap<string, string> }) {
  const { noted, names } = useMoney()
  const offerUndo = useUndo()
  const account = (name: string) => names.get(name) ?? name
  const here = (item: NotedItem) => item.note.date.startsWith(month) || month === thisMonth
  const asking = noted.items.filter((i) => here(i) && (i.state.state === 'which' || i.maybeReceipts.length > 0))
  const missing = noted.items.filter((i) => here(i) && i.state.state === 'not-found')
  const remove = async (id: string) => {
    const was = await removeNoted(id)
    if (was) offerUndo('Payment deleted', () => restoreNoted(was))
  }
  const sorted = [...waiting].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <>
      {sorted.length ? (
        <Block title="Not on a statement yet" status={`${paymentsWord(sorted.length)} · ${money(sorted.reduce((s, l) => s - l.amount, 0), '£')}`}>
          <ul className="acc-list">
            {sorted.map((line) => {
              const way = waitingWords(line, account)
              return <PaymentRow key={line.id} line={line} title={nameOf(line)} sub={`${shortDayMonth(line.date)} · ${way}`} way={way} onDelete={line.waiting?.by === 'note' ? () => void remove(line.waiting!.id) : undefined} />
            })}
          </ul>
        </Block>
      ) : null}
      {asking.length ? (
        <Block title="Which was it?" status="Tap one to answer. It is never guessed.">
          <ul className="acc-list">
            {asking.map((i) => (
              <PaymentRow
                key={i.note.id}
                line={i.line}
                title={i.note.name}
                sub={`${noteSays(i, account)} · ${i.state.state === 'which' ? `${i.state.candidates.length} payments could be it` : 'could be the same as a receipt'}`}
                way="Asked"
              />
            ))}
          </ul>
        </Block>
      ) : null}
      {missing.length || missingBills.length ? (
        <Block title="Not found" status="Left out of your totals">
          <ul className="acc-list">
            {missing.map((i) => (
              <PaymentRow key={i.note.id} line={i.line} title={i.note.name} sub={`${noteSays(i, account)} · ${i.state.state === 'not-found' ? i.state.why : ''}`} way="Not found" />
            ))}
            {missingBills.map((line) => (
              <PaymentRow key={line.id} line={line} title={line.payee.name} sub={`${shortDayMonth(line.date)} · bill · ${billWhy.get(line.id) ?? ''}`} way="Not found" />
            ))}
          </ul>
        </Block>
      ) : null}
    </>
  )
}
