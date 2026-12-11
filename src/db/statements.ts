// Statements brought in (v0.20): a statement's accounts and lines (src/domain/statements.ts) kept on the phone, each
// line once. A statement that overlaps one already in adds only its new lines: a line is the same as one kept when its
// date, amount, printed balance and description are; two alike lines on one day both stay (their balances differ, or,
// with none printed, as many as one statement has).
import type { StatementAccount, StatementLine } from '../domain/statements'
import { keyNow } from '../domain/money'
import { db as defaultDb, type LifeDesignDB } from './db'
import { changeSetting, setSetting } from './repo'
import type { BankLine } from './types'
import { guardWrite } from './saveErrors'

/** What a statement brought in, account by account. */
export interface BroughtIn {
  account: string
  from: string
  to: string
  added: number
  already: number
  /** Lines whose printed balance doesn't follow from the line before: misreads, to check. */
  notAdding: number
}

const sameAs = (line: Pick<StatementLine, 'date' | 'amount' | 'balance' | 'description'>) =>
  [line.date, line.amount, line.balance ?? '', line.description.toLowerCase().replace(/\s+/g, ' ').trim()].join('|')

export async function bringInStatement(accounts: readonly StatementAccount[], database: LifeDesignDB = defaultDb, now: number = Date.now()): Promise<BroughtIn[]> {
  return database.transaction('rw', database.bankLines, database.statements, async () => {
    const brought: BroughtIn[] = []
    for (const statement of accounts) {
      const kept = new Map<string, number>()
      for (const line of await database.bankLines.where('account').equals(statement.account).toArray()) kept.set(sameAs(line), (kept.get(sameAs(line)) ?? 0) + 1)
      const seen = new Map<string, number>()
      const added: BankLine[] = []
      for (const line of statement.lines) {
        const key = sameAs(line)
        seen.set(key, (seen.get(key) ?? 0) + 1)
        if (seen.get(key)! > (kept.get(key) ?? 0)) added.push({ id: crypto.randomUUID(), account: statement.account, ...line, createdAt: now, updatedAt: now })
      }
      await database.bankLines.bulkPut(added)
      const id = `${statement.account}:${statement.from}:${statement.to}`
      const before = await database.statements.get(id)
      await database.statements.put({ id, account: statement.account, from: statement.from, to: statement.to, lines: statement.lines.length, createdAt: before?.createdAt ?? now, updatedAt: now })
      brought.push({
        account: statement.account,
        from: statement.from,
        to: statement.to,
        added: added.length,
        already: statement.lines.length - added.length,
        notAdding: statement.lines.filter((l) => !l.adds).length,
      })
    }
    return brought
  })
}

/** Payees you marked as your own account (v0.20): their lines are money moved, left out of money in and out
 *  (src/domain/money.ts). A setting, so it's in a backup. */
export const OWN_PAYEES = 'ownPayees'

export const ownPayeesOf = (setting: { value: unknown } | undefined): string[] =>
  Array.isArray(setting?.value) ? setting.value.filter((key): key is string => typeof key === 'string') : []

/** What's saved by payee without this payee's: under its key, and under any it had while a bank's own code was in its name
 *  ("iap asda sometown", before v0.64.2), so what you say now is never undone by what you said then. */
const without = (saved: Readonly<Record<string, string>>, key: string): Record<string, string> =>
  Object.fromEntries(Object.entries(saved).filter(([k]) => k !== key && keyNow(k) !== key))

export async function markOwnPayee(key: string, own: boolean, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(OWN_PAYEES, (row) => (own ? [...new Set([...ownPayeesOf(row), key])] : ownPayeesOf(row).filter((k) => k !== key && keyNow(k) !== key)), database)
}

/** The names you gave your accounts (owner, 2026-10-26), by the account as its statement names it: a setting, so it's
 *  in a backup. Shown by `accountNames` (src/domain/money.ts). */
export const ACCOUNT_NAMES = 'accountNames'

export const accountNamesOf = (setting: { value: unknown } | undefined): Record<string, string> => {
  const value = setting?.value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
}

/** Gives an account your name for it; a blank name goes back to the bank's. */
export async function nameAccount(account: string, name: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(
    ACCOUNT_NAMES,
    (row) => {
      const { [account]: _, ...rest } = accountNamesOf(row)
      return name.trim() ? { ...rest, [account]: name.trim() } : rest
    },
    database,
  )
}

/** Which of your accounts each card is (v0.24.0, owner 2026-11-06: "name all those cards … so I know which account to
 *  look for the statement"), by the last 4 digits a receipt prints: the account as its statement names it, or "" for a
 *  card that is none of the accounts brought in. A setting, so it's in a backup. Read with `accountNamesOf`. */
export const CARD_ACCOUNTS = 'cardAccounts'

/** Says which account a card is ("" for none of them), or forgets it (null). */
export async function nameCard(last4: string, account: string | null, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(
    CARD_ACCOUNTS,
    (row) => {
      const { [last4]: _, ...rest } = accountNamesOf(row)
      return account === null ? rest : { ...rest, [last4]: account }
    },
    database,
  )
}

/** The names you gave payees you move money to (owner, 2026-10-26: a statement prints your own name, not which account), by the
 *  payee's key: a setting, so it's in a backup. Read with `accountNamesOf`; shown by `classify`. */
export const PAYEE_NAMES = 'payeeNames'

/** Gives a payee your name for it; a blank name goes back to the printed one. */
export async function namePayee(key: string, name: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(
    PAYEE_NAMES,
    (row) => {
      const rest = without(accountNamesOf(row), key)
      return name.trim() ? { ...rest, [key]: name.trim() } : rest
    },
    database,
  )
}

/** The names you gave single payments (owner, 2026-11-01: three medicines from one pharmacy), by the line's id: a setting,
 *  so in backups. The payment is still to the same payee: only what it is called differs. Read with `accountNamesOf`;
 *  shown by `classify` as the line's `label`. */
export const PAYMENT_NAMES = 'paymentNames'

/** Gives one payment a name of its own; a blank name goes back to its payee's. A note written on it before v0.20.36 was
 *  its name, so naming it, or emptying its name, takes the note away: it would come back as the name otherwise. */
export async function namePayment(lineId: string, name: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.settings, async () => {
      await changeSetting(
        PAYMENT_NAMES,
        (row) => {
          const { [lineId]: _, ...rest } = accountNamesOf(row)
          return name.trim() ? { ...rest, [lineId]: name.trim() } : rest
        },
        database,
      )
      const notes = accountNamesOf(await database.settings.get(PAYMENT_NOTES))
      if (lineId in notes) {
        const { [lineId]: __, ...rest } = notes
        await setSetting(PAYMENT_NOTES, rest, database)
      }
    }),
  )
}

/** Who a payee's payments were for (v0.20.38, owner 2026-11-01: what goes on one person), by the payee's key, and who one
 *  payment was for, by the line's id: settings, so in backups. Read with `accountNamesOf`; laid over the lines by
 *  `withFor` (src/domain/money.ts), a payment's own over its payee's, and "" says nobody in particular. */
export const PAYEE_FOR = 'payeeFor'
export const PAYMENT_FOR = 'paymentFor'

/** Files a payment under a name (blank: nobody in particular): for all its payee's payments, or for itself alone. For all,
 *  this payment follows its payee again, and another that has a name of its own keeps it. Alone, a name the payee has
 *  already is nothing more to keep, and nobody is kept only over a payee that has a name. */
export async function filePayment(lineId: string, payeeKey: string, who: string, scope: 'all' | 'one', database: LifeDesignDB = defaultDb): Promise<void> {
  const name = who.trim()
  await database.transaction('rw', database.settings, async () => {
    const payees = accountNamesOf(await database.settings.get(PAYEE_FOR))
    const { [lineId]: _, ...others } = accountNamesOf(await database.settings.get(PAYMENT_FOR))
    if (scope === 'all') {
      const rest = without(payees, payeeKey)
      await setSetting(PAYEE_FOR, name ? { ...rest, [payeeKey]: name } : rest, database)
      await setSetting(PAYMENT_FOR, others, database)
    } else {
      // A name saved under the payee's older key may be this payment's: then what is said here is always kept.
      const older = Object.keys(payees).some((k) => k !== payeeKey && keyNow(k) === payeeKey)
      await setSetting(PAYMENT_FOR, !older && name === (payees[payeeKey] ?? '') ? others : { ...others, [lineId]: name }, database)
    }
  })
}

/** Takes an account out wholly (owner, 2026-10-26: a statement read wrongly): its lines, its statements and your name
 *  for it. Bringing its statements in again puts it back. */
export async function removeAccount(account: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await database.transaction('rw', database.bankLines, database.statements, database.settings, async () => {
    await database.bankLines.where('account').equals(account).delete()
    await database.statements.where('account').equals(account).delete()
    await nameAccount(account, '', database)
    await markClosed(account, false, database)
  })
}

/** Accounts you've closed (owner, 2026-10-26): no statement is missing after their last. A setting, so in backups. */
export const CLOSED_ACCOUNTS = 'closedAccounts'

export async function markClosed(account: string, closed: boolean, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(CLOSED_ACCOUNTS, (row) => (closed ? [...new Set([...ownPayeesOf(row), account])] : ownPayeesOf(row).filter((a) => a !== account)), database)
}

/** What each payee is for, as you chose it (owner, 2026-10-26), by the payee's key: a setting, so in backups. Read with
 *  `accountNamesOf`; used by `kindOf` (src/domain/money.ts). */
export const PAYEE_KINDS = 'payeeKinds'

/** Sets what a payee is for; null goes back to the guess. */
export async function setPayeeKind(key: string, kind: string | null, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(
    PAYEE_KINDS,
    (row) => {
      const rest = without(accountNamesOf(row), key)
      return kind ? { ...rest, [key]: kind } : rest
    },
    database,
  )
}

/** What you wrote on a payment before v0.20.36, "What was it for?" ("Birthday present"), by the line's id: a setting, so
 *  in backups. Nothing writes it now: its name is what that was (owner, 2026-11-01), and `labelsOf` reads it as the name
 *  until the payment is named, which takes the note away. */
export const PAYMENT_NOTES = 'paymentNotes'

/** Owner-reviewed receipt dates and payment links, kept on the phone and included in a backup. */
export const RECEIPT_REVIEWS = 'receiptReviews'

export interface ReceiptReviewState {
  acceptedDates: string[]
  paymentLinks: Record<string, string>
  paymentReasons: Record<string, string>
}

export function receiptReviewState(value: unknown): ReceiptReviewState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { acceptedDates: [], paymentLinks: {}, paymentReasons: {} }
  const record = value as Record<string, unknown>
  const payments = record.paymentLinks
  const reasons = record.paymentReasons
  const paymentLinks: Record<string, string> = {}
  const usedPayments = new Set<string>()
  if (payments && typeof payments === 'object' && !Array.isArray(payments)) {
    for (const [receiptId, paymentId] of Object.entries(payments)) {
      if (typeof paymentId !== 'string' || usedPayments.has(paymentId)) continue
      paymentLinks[receiptId] = paymentId
      usedPayments.add(paymentId)
    }
  }
  return {
    acceptedDates: Array.isArray(record.acceptedDates) ? record.acceptedDates.filter((id): id is string => typeof id === 'string') : [],
    paymentLinks,
    paymentReasons:
      reasons && typeof reasons === 'object' && !Array.isArray(reasons)
        ? Object.fromEntries(Object.entries(reasons).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
        : {},
  }
}

async function updateReceiptReviews(update: (state: ReceiptReviewState) => ReceiptReviewState, database: LifeDesignDB): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.settings, async () => {
      const state = receiptReviewState((await database.settings.get(RECEIPT_REVIEWS))?.value)
      const value = update(state)
      await database.settings.put({ key: RECEIPT_REVIEWS, value, updatedAt: Date.now() })
    }),
  )
}

export async function acceptReceiptDate(receiptId: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await updateReceiptReviews(
    (state) => ({ ...state, acceptedDates: [...new Set([...state.acceptedDates, receiptId])] }),
    database,
  )
}

export async function matchReceiptPayment(
  receiptId: string,
  paymentId: string,
  reason: string,
  validReceiptIds: ReadonlySet<string>,
  database: LifeDesignDB = defaultDb,
): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.settings, database.bankLines, async () => {
      if (!validReceiptIds.has(receiptId)) throw new Error('This receipt is no longer available.')
      const line = await database.bankLines.get(paymentId)
      if (!line || line.amount >= 0) throw new Error('This debit is no longer available.')
      const state = receiptReviewState((await database.settings.get(RECEIPT_REVIEWS))?.value)
      const validPaymentIds = new Set((await database.bankLines.toArray()).filter((candidate) => candidate.amount < 0).map((candidate) => candidate.id))
      const currentLinks = Object.fromEntries(
        Object.entries(state.paymentLinks).filter(([id, linked]) => validReceiptIds.has(id) && validPaymentIds.has(linked)),
      )
      const alreadyUsed = Object.entries(currentLinks).find(([id, linked]) => linked === paymentId && id !== receiptId)
      if (alreadyUsed) throw new Error('This payment is already linked to another receipt.')
      const paymentReasons = Object.fromEntries(Object.entries(state.paymentReasons).filter(([id]) => id !== receiptId && validReceiptIds.has(id)))
      if (reason.trim()) paymentReasons[receiptId] = reason.trim()
      await database.settings.put({
        key: RECEIPT_REVIEWS,
        value: { ...state, paymentLinks: { ...currentLinks, [receiptId]: paymentId }, paymentReasons },
        updatedAt: Date.now(),
      })
    }),
  )
}

export async function unmatchReceiptPayment(receiptId: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await updateReceiptReviews((state) => {
    const { [receiptId]: _, ...paymentLinks } = state.paymentLinks
    const { [receiptId]: __, ...paymentReasons } = state.paymentReasons
    return { ...state, paymentLinks, paymentReasons }
  }, database)
}
