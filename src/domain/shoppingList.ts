// What you buy often, offered as you make a shopping list (v0.69, owner: "quick suggestion for that which I buy
// regularly or often"). Worked out on the phone from your receipts and what you've put on the Shopping list before.

import type { Step } from '../db/types'
import { itemShown } from './receipts'
import { productKey, type KnownReceipt } from './shopping'
import { SHOPPING } from './todoLists'
import type { ItemMarks } from './worthBuying'
import { dayNumber, toDateKey } from '../lib/dates'

/** How far back a receipt counts: about three months. */
const DAYS = 92
/** Bought, or listed, this many times before it is offered unasked. */
const OFTEN = 2
export const SUGGESTIONS = 8

const CARRIER = /\bcarrier\b|\bbag\s*for\s*life\b|\bbags?\s*charge\b|^bags?$/i

export interface Bought {
  /** As shown and as added to the list. */
  name: string
  /** Receipts it was on in the last three months, and times it was put on the Shopping list. */
  receipts: number
  listed: number
  last: string
}

/** A till's capitals read as words: "SEMI SKIMMED MILK" → "Semi skimmed milk". */
const readable = (name: string) => (name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name)
const keyOf = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

/** Everything you've bought lately or listed before, the most often first. Items marked "Not again" are left out. */
export function boughtBefore(receipts: readonly KnownReceipt[], steps: readonly Step[], marks: ItemMarks, today: string): Bought[] {
  const found = new Map<string, Bought>()
  const note = (name: string, date: string) => {
    const key = keyOf(name)
    const one = found.get(key) ?? { name, receipts: 0, listed: 0, last: date }
    // The latest way it was written is the one offered.
    if (date >= one.last) Object.assign(one, { name, last: date })
    found.set(key, one)
    return one
  }
  for (const receipt of receipts) {
    const age = dayNumber(today) - dayNumber(receipt.date)
    if (age < 0 || age > DAYS) continue
    const counted = new Set<Bought>()
    for (const item of receipt.items) {
      if (item.price <= 0 || item.returned || marks[productKey(receipt.shop, item)]?.mark === 'not') continue
      const name = readable(itemShown(item).trim())
      if (!name || CARRIER.test(name)) continue
      const one = note(name, receipt.date)
      // Two of the same on one receipt is one shop.
      if (!counted.has(one)) one.receipts += 1
      counted.add(one)
    }
  }
  for (const step of steps) {
    if (step.list !== SHOPPING) continue
    note(step.text.trim(), toDateKey(new Date(step.createdAt))).listed += 1
  }
  return [...found.values()].sort((a, b) => b.receipts + b.listed - (a.receipts + a.listed) || b.last.localeCompare(a.last) || a.name.localeCompare(b.name))
}

/**
 * What to offer: with nothing typed, what you buy often; with something typed, anything bought before with a word
 * starting that way. `onList` is what's on the list already, which isn't offered again.
 */
export function suggest(bought: readonly Bought[], typed: string, onList: readonly string[]): Bought[] {
  const taken = new Set(onList.map(keyOf))
  const want = keyOf(typed)
  return bought
    .filter((b) => !taken.has(keyOf(b.name)))
    .filter((b) => (want ? ` ${keyOf(b.name)}`.includes(` ${want}`) && keyOf(b.name) !== want : b.receipts >= OFTEN || b.listed >= OFTEN))
    .slice(0, SUGGESTIONS)
}
