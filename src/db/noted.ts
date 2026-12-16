import { isDateKey } from '../lib/dates'
import { db as defaultDb, type LifeDesignDB } from './db'
import { guardWrite } from './saveErrors'
import type { Noted } from './types'

// Payments you name when you make them (v0.65.0): what you say about them, kept as your own records. They are never written to a
// statement's lines or to what you said about a payee or a payment; the statement is matched to them fresh each time it is read
// (src/domain/noted.ts).

export type NotedDraft = Pick<Noted, 'date' | 'amount' | 'name' | 'kind' | 'account' | 'forWho'>

/** Saves a payment you noted: a new one with no id, or the changes to one. What you said about which statement line it is goes when
 *  its day, amount or account change, since that answer was about another payment. Refuses what isn't one, saying what is wrong. */
export async function saveNoted(draft: NotedDraft, id: string | null, database: LifeDesignDB = defaultDb): Promise<string> {
  const name = draft.name.trim()
  if (!name) throw new Error('A payment needs a name.')
  if (!Number.isInteger(draft.amount) || draft.amount <= 0) throw new Error('A payment needs an amount above nothing.')
  if (!isDateKey(draft.date)) throw new Error('A payment needs a day.')
  const now = Date.now()
  return guardWrite(() =>
    database.transaction('rw', database.noted, async () => {
      const was = id ? await database.noted.get(id) : undefined
      const same = was !== undefined && was.date === draft.date && was.amount === draft.amount && was.account === (draft.account || null)
      const noted: Noted = {
        id: was?.id ?? crypto.randomUUID(),
        date: draft.date,
        amount: draft.amount,
        name,
        kind: draft.kind,
        account: draft.account || null,
        forWho: draft.forWho.trim(),
        matched: same ? was.matched : null,
        notThese: same ? was.notThese : [],
        sameAs: was?.sameAs ?? null,
        notSame: was?.notSame ?? [],
        createdAt: was?.createdAt ?? now,
        updatedAt: now,
      }
      await database.noted.put(noted)
      return noted.id
    }),
  )
}

/** What you said when asked which payment it was, or whether a receipt is the same purchase. */
export type NotedAnswer = Partial<Pick<Noted, 'matched' | 'notThese' | 'sameAs' | 'notSame'>>

/** Keeps your answer to a question about a payment you noted. */
export async function answerNoted(id: string, answer: NotedAnswer, database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.noted, async () => {
      if (await database.noted.get(id)) await database.noted.update(id, { ...answer, updatedAt: Date.now() })
    }),
  )
}

/** Takes a payment off what you noted, and gives it back so Undo can restore it. */
export async function removeNoted(id: string, database: LifeDesignDB = defaultDb): Promise<Noted | undefined> {
  return guardWrite(() =>
    database.transaction('rw', database.noted, async () => {
      const was = await database.noted.get(id)
      await database.noted.delete(id)
      return was
    }),
  )
}

/** Puts back a payment that was taken off (Undo), as it was. */
export async function restoreNoted(noted: Noted, database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() => database.noted.put(noted).then(() => undefined))
}
