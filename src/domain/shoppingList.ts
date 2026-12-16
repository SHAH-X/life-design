// What you buy often, offered as you make a shopping list (v0.69, owner: "quick suggestion for that which I buy
// regularly or often"). Worked out on the phone from your receipts and what you've put on the Shopping list before.

import type { Step } from '../db/types'
import { itemShown, type ItemKind } from './receipts'
import { productKey, type KnownReceipt } from './shopping'
import { SHOPPING } from './todoLists'
import type { ItemMarks } from './worthBuying'
import { dayNumber, toDateKey } from '../lib/dates'

/** How far back a receipt counts: about three months. */
const DAYS = 92
/** Bought, or listed, this many times before it is offered unasked. */
const OFTEN = 2

const CARRIER = /\bcarrier\b|\bbag\s*for\s*life\b|\bbags?\s*charge\b|^bags?$/i

export interface Bought {
  /** As shown and as added to the list. */
  name: string
  /** Receipts it was on in the last three months, and times it was put on the Shopping list. */
  receipts: number
  listed: number
  last: string
  /** The aisle your receipts give it (v0.71), when they say more than "Other". */
  kind?: ItemKind
}

/** A till's capitals read as words: "SEMI SKIMMED MILK" → "Semi skimmed milk". */
const readable = (name: string) => (name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name)

const AMOUNT = String.raw`\d+(?:[.,]\d+)?`
/** "4 pint", "2.27L", "500 g", "6 x 330ml", "12 pack". Never a number stuck to a letter before it ("B12"). */
const MEASURE = new RegExp(String.raw`(?<![\p{L}\p{N}.,])(?:${AMOUNT}\s*x\s*)?${AMOUNT}\s*(?:pints?|pts?|litres?|liters?|ltr|ml|cl|l|kg|g|oz|lbs?|packs?|pk|rolls?|bags?|sheets|tablets|tabs|s)(?![\p{L}\p{N}])`, 'giu')
/** "x12", "x 6" anywhere, and "2 x" at the start. */
const TIMES = /(?<![\p{L}\p{N}])x\s*\d+(?![\p{L}\p{N}])|^\s*\d+\s*x(?![\p{L}\p{N}])/giu
/** A bare count at the end ("Eggs 12"), unless the number says which one it is ("size 4"). */
const COUNT = /(?<!\b(?:size|no|stage|number|step))\s+\d+$/i

/** A grocery without how much of it (owner: "milk should be same irrespective of quantity"). Its kind stays. */
export function withoutSize(name: string): string {
  const bare = name
    .replace(MEASURE, ' ')
    .replace(TIMES, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:·-]+|[\s,;:·-]+$/g, '')
    .replace(COUNT, '')
  return /\p{L}/u.test(bare) ? bare : name.trim()
}

export const keyOf = (name: string) => withoutSize(name).replace(/\s+/g, ' ').toLowerCase()

/** Everything you've bought lately or listed before, the most often first. Items marked "Not again" are left out. */
export function boughtBefore(receipts: readonly KnownReceipt[], steps: readonly Step[], marks: ItemMarks, today: string): Bought[] {
  const found = new Map<string, Bought>()
  const note = (name: string, date: string, kind?: ItemKind) => {
    const key = keyOf(name)
    const one = found.get(key) ?? { name, receipts: 0, listed: 0, last: date }
    // The latest way it was written is the one offered.
    if (date >= one.last) Object.assign(one, { name, last: date })
    if (kind && kind !== 'Other' && (!one.kind || date >= one.last)) one.kind = kind
    found.set(key, one)
    return one
  }
  for (const receipt of receipts) {
    const age = dayNumber(today) - dayNumber(receipt.date)
    if (age < 0 || age > DAYS) continue
    const counted = new Set<Bought>()
    for (const item of receipt.items) {
      if (item.price <= 0 || item.returned || marks[productKey(receipt.shop, item)]?.mark === 'not') continue
      const name = readable(withoutSize(itemShown(item).trim()))
      if (!name || CARRIER.test(name)) continue
      const one = note(name, receipt.date, item.kind)
      // Two of the same on one receipt is one shop.
      if (!counted.has(one)) one.receipts += 1
      counted.add(one)
    }
  }
  for (const step of steps) {
    if (step.list !== SHOPPING) continue
    note(withoutSize(step.text.trim()), toDateKey(new Date(step.createdAt))).listed += 1
  }
  return [...found.values()].sort((a, b) => b.receipts + b.listed - (a.receipts + a.listed) || b.last.localeCompare(a.last) || a.name.localeCompare(b.name))
}

/**
 * What to offer: with nothing typed, what you buy often (`all` for everything bought before); with something typed,
 * everything with a word starting that way. `onList` is what's on the list already, which isn't offered again.
 */
export function suggest(bought: readonly Bought[], typed: string, onList: readonly string[], all = false): Bought[] {
  const taken = new Set(onList.map(keyOf))
  const want = typed.trim().replace(/\s+/g, ' ').toLowerCase()
  return bought
    .filter((b) => !taken.has(keyOf(b.name)))
    .filter((b) => (want ? ` ${keyOf(b.name)}`.includes(` ${want}`) : all || b.receipts >= OFTEN || b.listed >= OFTEN))
}
