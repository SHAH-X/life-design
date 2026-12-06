// Worth buying (v0.60.0, owner 2026-12-06): what you'd buy again, and what you wouldn't, at the shop you bought it from. A mark is
// for one shop's item (`rememberedKey`), so joining two shops' items as the same product never carries it across. It keeps the
// item's name and shop, so it stays when its receipt is deleted or corrected. Two plain answers, never a scale or a score.

import type { ProductView, Sighting } from './products'
import { shopKey } from './shopping'

/** The setting your marks are kept in, so they're in every backup. Read with `marksOf`. */
export const ITEM_MARKS_SETTING = 'itemMarks'

export interface ItemMark {
  mark: 'again' | 'not'
  /** Yours, '' for none. */
  note: string
  /** The shop and the item as they were shown when you marked it. */
  shop: string
  name: string
  /** When you marked it. */
  at: number
}

/** By `rememberedKey`. */
export type ItemMarks = Readonly<Record<string, ItemMark>>

export const MARK_WORDS: Record<ItemMark['mark'], string> = { again: 'Buy again', not: 'Not again' }

const isMark = (x: unknown): x is ItemMark => {
  if (!x || typeof x !== 'object') return false
  const m = x as Record<string, unknown>
  return (m.mark === 'again' || m.mark === 'not') && typeof m.note === 'string' && typeof m.shop === 'string' && m.shop.trim() !== '' && typeof m.name === 'string' && m.name.trim() !== '' && typeof m.at === 'number'
}

/** What a stored setting says you marked: anything malformed is left out (a backup could hold anything under its key). */
export function marksOf(value: unknown): ItemMarks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, ItemMark] => isMark(entry[1])))
}

/** What a mark is for: the keys it may be kept under (the first is the one to write), and its shop and name as shown. */
export interface MarkTarget {
  keys: readonly string[]
  shop: string
  name: string
}

export const markFor = (marks: ItemMarks, keys: readonly string[]): ItemMark | undefined => keys.map((key) => marks[key]).find(Boolean)

export interface MarkedItem {
  key: string
  name: string
  mark: ItemMark
  /** The last time it was bought there; null when no counted receipt shows it now. */
  last: Sighting | null
}

export interface MarkedShop {
  key: string
  shop: string
  again: MarkedItem[]
  not: MarkedItem[]
}

/** Your marks by shop, a chain's names as one: shops and items by name, so nothing changes place as you mark more. */
export function worthBuying(marks: ItemMarks, views: readonly ProductView[]): MarkedShop[] {
  const lines = new Map(views.flatMap((v) => v.shops.map((line) => [line.key, line] as const)))
  const shops = new Map<string, MarkedShop>()
  for (const [key, mark] of Object.entries(marks)) {
    const line = lines.get(key)
    const at = shopKey(mark.shop)
    const shop = shops.get(at) ?? { key: at, shop: line?.shop ?? mark.shop, again: [], not: [] }
    shop[mark.mark].push({ key, name: line?.title ?? mark.name, mark, last: line?.last ?? null })
    shops.set(at, shop)
  }
  const byName = (a: MarkedItem, b: MarkedItem) => a.name.localeCompare(b.name)
  return [...shops.values()].map((s) => ({ ...s, again: s.again.sort(byName), not: s.not.sort(byName) })).sort((a, b) => a.key.localeCompare(b.key))
}
