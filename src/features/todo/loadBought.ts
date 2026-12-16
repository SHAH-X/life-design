import { db } from '../../db/db'
import { ITEM_FOR_SETTING, ITEM_KINDS_SETTING } from '../../db/receiptItems'
import { ITEM_NAMES_SETTING, receiptsAndCopies, rememberedKindsOf, rememberedNamesOf } from '../../domain/shopping'
import { boughtBefore, type Bought } from '../../domain/shoppingList'
import { ITEM_MARKS_SETTING, marksOf } from '../../domain/worthBuying'

/** What you've bought or listed before, worked out on this phone from your receipts and the Shopping list. */
export async function loadBought(today: string): Promise<Bought[]> {
  const setting = async (key: string) => (await db.settings.get(key))?.value
  const [entries, steps, kinds, itemFor, called, marks] = await Promise.all([
    db.entries.toArray(),
    db.steps.toArray(),
    setting(ITEM_KINDS_SETTING),
    setting(ITEM_FOR_SETTING),
    setting(ITEM_NAMES_SETTING),
    setting(ITEM_MARKS_SETTING),
  ])
  const { receipts } = receiptsAndCopies(entries, rememberedKindsOf(kinds), rememberedNamesOf(itemFor), rememberedNamesOf(called))
  return boughtBefore(receipts, steps, marksOf(marks), today)
}
