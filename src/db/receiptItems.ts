import type { ItemKind } from '../domain/receipts'
import { addedKey, type AlikeItem, isAddedKey, ITEM_NAMES_SETTING, rememberedKey, rememberedKindsOf, rememberedNamesOf } from '../domain/shopping'
import { ITEM_MARKS_SETTING, type ItemMark, marksOf, type MarkTarget } from '../domain/worthBuying'
import { db as defaultDb, type LifeDesignDB } from './db'
import { changeSetting } from './repo'
import { guardWrite } from './saveErrors'
import type { AuditEntry, ExtraItem, ItemChange, ReceiptFix } from './types'

// Your changes to a receipt's items (v0.20.18, owner 2026-10-31): a kind you chose, an item you returned. Kept on the
// photo beside what was read (`PhotoRef.items`), so a new reading never wipes them. An edit you made: updatedAt moves.

/** Changes one item, by its key (`itemKeys`): `kind` null gives back your AI's; `returned` false counts it again. */
export async function changeItem(
  entryId: string,
  photoId: string,
  key: string,
  change: { kind?: ItemKind | null; returned?: boolean },
  database: LifeDesignDB = defaultDb,
): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.entries, async () => {
      const entry = await database.entries.get(entryId)
      if (!entry?.photos.some((p) => p.id === photoId)) return
      const photos = entry.photos.map((p) => {
        if (p.id !== photoId) return p
        // Your corrections to it (its name, price, quantity) stay beside what you choose.
        const { kind: wasKind, returned: wasReturned, ...corrected }: ItemChange = p.items?.find((c) => c.key === key) ?? { key }
        const kind = change.kind === undefined ? wasKind : (change.kind ?? undefined)
        const returned = change.returned === undefined ? wasReturned : change.returned || undefined
        const now: ItemChange = { ...corrected, ...(kind ? { kind } : {}), ...(returned ? { returned } : {}) }
        const others = (p.items ?? []).filter((c) => c.key !== key)
        const items = Object.keys(now).length > 1 ? [...others, now] : others
        const { items: _, ...rest } = p
        return items.length ? { ...rest, items } : rest
      })
      await database.entries.update(entryId, { photos, updatedAt: Date.now() })
    }),
  )
}

/** Says to count a receipt whose items don't add up to its printed total, for those figures (step 1, 2026-11-23); null takes
 *  it back. Kept on the photo, so a new reading with other figures asks again. An edit you made: updatedAt moves. */
export async function approveReceipt(entryId: string, photoId: string, basis: { total: number | null; sum: number } | null, database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.entries, database.auditLog, async () => {
      const entry = await database.entries.get(entryId)
      if (!entry?.photos.some((p) => p.id === photoId)) return
      const photos = entry.photos.map((p) => {
        if (p.id !== photoId) return p
        const { approved: _, ...rest } = p
        return basis ? { ...rest, approved: { total: basis.total, sum: basis.sum } } : rest
      })
      await database.entries.update(entryId, { photos, updatedAt: Date.now() })
      await note(database, basis ? 'receipt-approved' : 'receipt-unapproved', entryId, photoId, [basis ? 'Counted, as you said, though its items did not add up' : 'Stopped counting it'])
    }),
  )
}

/** A note of a change, written in the same transaction as the change. */
async function note(database: LifeDesignDB, kind: AuditEntry['kind'], entryId: string, photoId: string, changes: string[]): Promise<void> {
  const at = Date.now()
  await database.auditLog.add({ id: crypto.randomUUID(), kind, entryId, photoId, changes, createdAt: at, updatedAt: at })
}

/** Your corrections to one item as the receipt shows it (step 2): only what you changed. */
export interface ItemEdit {
  key: string
  name?: string
  price?: number
  quantity?: number
  /** True takes it off the receipt; false puts it back. */
  removed?: boolean
}

/** What you corrected on a receipt (step 2, 2026-11-23): its shop, day and total (merged with earlier ones), the items you
 *  changed (merged by key, beside the kind and return already chosen), and the items you added (all of them: this replaces
 *  the list; `from` is the key one had before, so its return follows it to its new place). */
export interface Correction {
  fix?: ReceiptFix
  items: ItemEdit[]
  extra: (ExtraItem & { from?: string })[]
}

const dropEmpty = <T extends object>(value: T): T | undefined => (Object.values(value).some((v) => v !== undefined) ? value : undefined)

/** Puts a receipt right (step 2): kept on the photo beside what was read, which never changes, with a note of what changed
 *  (`changes`, in words: `receiptChanges`) in the same transaction. An edit you made: updatedAt moves. */
export async function correctReceipt(entryId: string, photoId: string, correction: Correction, changes: string[], database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.entries, database.auditLog, async () => {
      const entry = await database.entries.get(entryId)
      if (!entry?.photos.some((p) => p.id === photoId)) return
      const photos = entry.photos.map((p) => {
        if (p.id !== photoId) return p
        const { fix: oldFix, extra: _extra, items: oldItems, ...rest } = p
        const fix = dropEmpty({ ...oldFix, ...correction.fix })
        const extra = correction.extra.map(({ from: _from, ...item }): ExtraItem => item)
        const items = [
          ...(oldItems ?? []).filter((c) => !isAddedKey(c.key)),
          ...correction.extra.flatMap(({ from }, i) => (oldItems ?? []).filter((c) => from && c.key === from).map(({ name: _name, ...c }) => ({ ...c, key: addedKey(i) }))),
        ]
        for (const edit of correction.items) {
          const at = items.findIndex((c) => c.key === edit.key)
          const { removed: _removed, ...was } = at >= 0 ? items[at]! : ({ key: edit.key } as ItemChange)
          const next: ItemChange = {
            ...was,
            ...(edit.name !== undefined ? { name: edit.name } : {}),
            ...(edit.price !== undefined ? { price: edit.price } : {}),
            ...(edit.quantity !== undefined ? { quantity: edit.quantity } : {}),
            ...((edit.removed === undefined ? at >= 0 && items[at]!.removed : edit.removed) ? { removed: true as const } : {}),
          }
          if (at >= 0) items[at] = next
          else items.push(next)
        }
        const kept = items.filter((c) => Object.keys(c).length > 1)
        return { ...rest, ...(fix ? { fix } : {}), ...(extra.length ? { extra } : {}), ...(kept.length ? { items: kept } : {}) }
      })
      await database.entries.update(entryId, { photos, updatedAt: Date.now() })
      await note(database, 'receipt-corrected', entryId, photoId, changes)
    }),
  )
}

/** Takes every correction off a receipt (step 2), so it is as read again: a kind you chose and an item you returned stay. */
export async function resetCorrection(entryId: string, photoId: string, changes: string[], database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.entries, database.auditLog, async () => {
      const entry = await database.entries.get(entryId)
      if (!entry?.photos.some((p) => p.id === photoId)) return
      const photos = entry.photos.map((p) => {
        if (p.id !== photoId) return p
        const { fix: _fix, extra: _extra, items: oldItems, ...rest } = p
        const items = (oldItems ?? []).filter((c) => !isAddedKey(c.key)).map(({ name: _n, price: _p, quantity: _q, removed: _r, ...keep }) => keep).filter((c) => Object.keys(c).length > 1)
        return { ...rest, ...(items.length ? { items } : {}) }
      })
      await database.entries.update(entryId, { photos, updatedAt: Date.now() })
      await note(database, 'receipt-reset', entryId, photoId, changes)
    }),
  )
}

/** The kinds you chose for an item at a shop (v0.20.37, owner 2026-11-01: infant formula was filed under dairy on every
 *  receipt): a setting by `rememberedKey`, so in backups. Read with `rememberedKindsOf`; laid over your AI's kind by
 *  `receiptsAndCopies`, on past receipts too. */
export const ITEM_KINDS_SETTING = 'itemKinds'

/** Keeps the kind for an item at a shop, on every receipt; null goes back to your AI's. */
export async function rememberItemKind(shop: string, name: string, kind: ItemKind | null, database: LifeDesignDB = defaultDb): Promise<void> {
  const key = rememberedKey(shop, name)
  await changeSetting(
    ITEM_KINDS_SETTING,
    (row) => {
      const { [key]: _, ...rest } = rememberedKindsOf(row?.value)
      return kind ? { ...rest, [key]: kind } : rest
    },
    database,
  )
}

/** Who you filed an item under at a shop (v0.20.39: what goes on one person): a setting by `rememberedKey`, so in
 *  backups. Read with `rememberedNamesOf`; laid on items by `receiptsAndCopies`, on every receipt. */
export const ITEM_FOR_SETTING = 'itemFor'

/** Files the item at a shop under a name, on every receipt; blank takes it back. */
export async function fileItem(shop: string, name: string, who: string, database: LifeDesignDB = defaultDb): Promise<void> {
  const key = rememberedKey(shop, name)
  await changeSetting(
    ITEM_FOR_SETTING,
    (row) => {
      const { [key]: _, ...rest } = rememberedNamesOf(row?.value)
      return who.trim() ? { ...rest, [key]: who.trim() } : rest
    },
    database,
  )
}

/** Marks an item at its shop; null takes the mark back. */
export async function markItem(target: MarkTarget, said: Pick<ItemMark, 'mark' | 'note'> | null, database: LifeDesignDB = defaultDb): Promise<void> {
  await changeSetting(
    ITEM_MARKS_SETTING,
    (row) => {
      const { [target.key]: _, ...rest } = marksOf(row?.value)
      return said ? { ...rest, [target.key]: { mark: said.mark, note: said.note.trim(), shop: target.shop, name: target.name, at: Date.now() } } : rest
    },
    database,
  )
}

/** What you call an item at a shop (v0.61.0, owner 2026-12-06: your AI's names were too general): a setting by `rememberedKey` of
 *  its printed name, so in backups and on every receipt. Only what is shown changes: prices, kinds and marks still go by the printed
 *  name. Read with `rememberedNamesOf`. */
export async function nameItem(shop: string, printed: string, called: string, database: LifeDesignDB = defaultDb): Promise<void> {
  const key = rememberedKey(shop, printed)
  await changeSetting(
    ITEM_NAMES_SETTING,
    (row) => {
      const { [key]: _, ...rest } = rememberedNamesOf(row?.value)
      return called.trim() ? { ...rest, [key]: called.trim() } : rest
    },
    database,
  )
}

/** Names an item on this receipt alone (v0.61.0: a shop may print one word for two things): a correction like any other, so it's a
 *  product of its own, with a note of it. Null gives back the name read. */
export async function nameOnReceipt(entryId: string, photoId: string, key: string, name: string | null, change: string, database: LifeDesignDB = defaultDb): Promise<void> {
  await guardWrite(() =>
    database.transaction('rw', database.entries, database.auditLog, async () => {
      const entry = await database.entries.get(entryId)
      if (!entry?.photos.some((p) => p.id === photoId)) return
      const photos = entry.photos.map((p) => {
        if (p.id !== photoId) return p
        const { name: _name, ...was }: ItemChange = p.items?.find((c) => c.key === key) ?? { key }
        const now: ItemChange = name?.trim() ? { ...was, name: name.trim() } : was
        const { items: old, ...rest } = p
        const others = (old ?? []).filter((c) => c.key !== key)
        const items = Object.keys(now).length > 1 ? [...others, now] : others
        return items.length ? { ...rest, items } : rest
      })
      await database.entries.update(entryId, { photos, updatedAt: Date.now() })
      await note(database, 'receipt-corrected', entryId, photoId, [change])
    }),
  )
}

/** Names the items you ticked of those a shop prints alike (v0.63.0, owner 2026-12-06), all in one write. With `later`, the name is for
 *  every time, and each one left out is named on its own receipt as it is now, so it stays as it was. Without, the ticked ones are
 *  named on their own receipts, and no name is kept for later ones. One left out that has the very name being given (you named them
 *  all, then came back) goes to the name read. */
export async function nameAlike(shop: string, printed: string, name: string, given: { chosen: readonly AlikeItem[]; left: readonly AlikeItem[]; later: boolean }, database: LifeDesignDB = defaultDb): Promise<void> {
  const own = (item: AlikeItem, to: string | null) => nameOnReceipt(item.entryId, item.receiptId, item.key, to, `${item.shown} is now ${to ?? name}`, database)
  await guardWrite(() =>
    database.transaction('rw', database.entries, database.auditLog, database.settings, async () => {
      await nameItem(shop, printed, given.later ? name : '', database)
      for (const item of given.chosen) {
        if (!given.later) await own(item, name)
        else if (item.own) await own(item, null)
      }
      for (const item of given.left) {
        const stays = item.shown === name ? item.read : item.shown
        if (given.later || (item.yours && stays === item.shown)) await own(item, stays)
        else if (item.own && stays !== item.shown) await own(item, null)
      }
    }),
  )
}
