// The shopping list by aisle (v0.71, owner: "can they not be grouped together in logical groups, maybe use AI for
// it"). A grocery's aisle is the one your receipts gave it, else the one your AI gave it when you tapped "Sort with AI",
// else what its name says, else Other. Everything but that tap is worked out on the phone.

import { ITEM_KINDS, type ItemKind } from './receipts'
import { keyOf } from './shoppingList'
import { groceryWord } from './todoIcon'

/** The setting that keeps what your AI said: by the grocery's name without its size. It is backed up. */
export const GROCERY_SORTS_SETTING = 'grocerySorts'
export interface GrocerySort {
  aisle: ItemKind
  picture?: string
}
export type GrocerySorts = Readonly<Record<string, GrocerySort>>

/** A grocery and, when your receipts say, its aisle. */
export interface Grocery {
  name: string
  kind?: ItemKind
}

const isAisle = (value: unknown): value is ItemKind => (ITEM_KINDS as readonly unknown[]).includes(value)
/** One emoji, and nothing a reply could smuggle in beside it. */
const isPicture = (value: unknown): value is string => typeof value === 'string' && value.length <= 8 && /^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*$/u.test(value)

export function sortsOf(value: unknown): GrocerySorts {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, one]) => {
      const { aisle, picture } = (one ?? {}) as Partial<Record<string, unknown>>
      return isAisle(aisle) ? [[key, { aisle, ...(isPicture(picture) ? { picture } : {}) }]] : []
    }),
  )
}

export function aisleOf({ name, kind }: Grocery, sorts: GrocerySorts): ItemKind {
  if (kind && kind !== 'Other') return kind
  return sorts[keyOf(name)]?.aisle ?? groceryWord(name)?.aisle ?? 'Other'
}

const AISLE_PICTURES: Record<ItemKind, string> = {
  'Fruit and veg': '🥬',
  'Meat and fish': '🥩',
  'Dairy and eggs': '🧀',
  'Bread and bakery': '🍞',
  Cupboard: '🥫',
  Frozen: '🧊',
  Drinks: '🧃',
  'Snacks and sweets': '🍫',
  Alcohol: '🍷',
  Household: '🧽',
  'Toiletries and health': '🧴',
  'Baby and toddler': '🍼',
  'Clothes and shoes': '👕',
  Other: '🛒',
}

export function pictureOf(one: Grocery, sorts: GrocerySorts): string {
  return sorts[keyOf(one.name)]?.picture ?? groceryWord(one.name)?.picture ?? AISLE_PICTURES[aisleOf(one, sorts)]
}

/** In the order a shop is usually walked, empty aisles left out. */
export function byAisle<T>(items: readonly T[], aisle: (item: T) => ItemKind): { aisle: ItemKind; items: T[] }[] {
  return ITEM_KINDS.map((kind) => ({ aisle: kind, items: items.filter((item) => aisle(item) === kind) })).filter((group) => group.items.length)
}

/** Most sent in one go. */
const SORT_MOST = 200

/** What is worth asking your AI about: not asked before, and left in Other or without a picture of its own. */
export function toSort(groceries: readonly Grocery[], sorts: GrocerySorts): string[] {
  const names = new Map<string, string>()
  for (const one of groceries) {
    const key = keyOf(one.name)
    if (sorts[key] || names.has(key)) continue
    if (aisleOf(one, sorts) === 'Other' || !groceryWord(one.name)) names.set(key, one.name)
  }
  return [...names.values()].slice(0, SORT_MOST)
}

/** Exactly what goes: the instructions and the names, numbered. Nothing else about you. */
export function buildSortPackage(names: readonly string[]): { instructions: string; data: string } {
  return {
    instructions: [
      'You are given grocery names from a UK shopping list, one numbered line each.',
      `For each, choose its shop aisle from exactly this list: ${ITEM_KINDS.join('; ')}.`,
      'Also choose one emoji that best shows the item.',
      'Reply with JSON only: {"items":[{"n":1,"aisle":"...","emoji":"..."}]}',
    ].join('\n'),
    data: names.map((name, i) => `${i + 1}. ${name.replace(/\s+/g, ' ')}`).join('\n'),
  }
}

/** The reply, checked: only aisles from the list and single emoji are kept. Null when there is nothing to keep. */
export function parseSorts(reply: string, names: readonly string[]): GrocerySorts | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1))
  } catch {
    return null
  }
  const items = (parsed as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) return null
  const found: Record<string, GrocerySort> = {}
  for (const item of items as { n?: unknown; aisle?: unknown; emoji?: unknown }[]) {
    const name = typeof item?.n === 'number' ? names[item.n - 1] : undefined
    if (!name || !isAisle(item.aisle)) continue
    found[keyOf(name)] = { aisle: item.aisle, ...(isPicture(item.emoji) ? { picture: item.emoji } : {}) }
  }
  return Object.keys(found).length ? found : null
}
