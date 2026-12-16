import { useUndo } from '../../app/undo'
import type { MoneyLine } from '../../domain/money'
import { money } from '../../domain/shopping'
import { dayMonthLong } from '../../lib/dates'
import { Dialog } from '../../ui/Dialog'

/** A listed bill that is counted as due, or that no statement has (v0.66.0): you can say this one was not paid. */
export function ExpectedSheet({ line, why, onSkip, onUnskip, onClose }: { line: MoneyLine | undefined; why: string | undefined; onSkip: (key: string) => Promise<void>; onUnskip: (key: string) => Promise<void>; onClose: () => void }) {
  const offerUndo = useUndo()
  if (!line) return null
  const key = line.waiting!.id
  async function skip() {
    await onSkip(key)
    onClose()
    offerUndo('Marked as not paid', () => onUnskip(key))
  }
  return (
    <Dialog title={line.payee.name} onClose={onClose}>
      <p className="payment-sheet-amount">{money(-line.amount, '£')}</p>
      <p className="muted">Due {dayMonthLong(line.date)} · from your bills</p>
      <p className="muted small">{why ?? 'Counted as paid until a statement shows the real payment.'}</p>
      <p className="muted small">To change the amount or day for good, use Bills and budgets.</p>
      <button type="button" className="wide top-gap" onClick={() => void skip()}>
        Not paid this time
      </button>
    </Dialog>
  )
}
