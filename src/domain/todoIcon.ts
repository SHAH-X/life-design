// A small picture for each to-do (v0.70, owner), and for a grocery its aisle too (v0.71), worked out on the phone from
// its words. Decoration and grouping only: neither is stored.

import type { ItemKind } from './receipts'
import { SHOPPING } from './todoLists'

/** For a to-do the first that matches wins, so what a thing is for comes before what it's made of ("water bill"). */
const PICTURES: readonly (readonly [words: string, picture: string, aisle?: ItemKind])[] = [
  ['bill|invoice|pay|tax|rent|bank|insurance', '💷'],
  ['call|ring|phone', '📞'],
  ['email|mail|reply|message|text', '✉️'],
  ['dentist|teeth', '🦷'],
  ['toothpaste|toothbrush', '🪥', 'Toiletries and health'],
  ['doctor|gp|nurse|clinic|appointment', '🩺'],
  ['medicine|tablet|pill|prescription|vitamin|pharmacy', '💊', 'Toiletries and health'],
  ['dog|puppy', '🐶'],
  ['cat|kitten', '🐱'],
  ['baby|nappy|nappies|wipes|formula', '🍼', 'Baby and toddler'],
  ['parcel|post|deliver|return', '📦'],
  ['book|read|library', '📚'],
  ['plant|garden|seed|flower|lawn', '🌱'],
  ['walk|run|jog', '🚶'],
  ['gym|exercise|workout|yoga|stretch|swim', '🏃'],
  ['laundry|wash|iron|sheets|towel', '🧺'],
  ['clean|hoover|vacuum|mop|tidy|sponge|bleach|detergent', '🧽', 'Household'],
  ['bin|rubbish|recycl', '🗑️'],
  ['toilet|tissue|kitchen roll', '🧻', 'Household'],
  ['shampoo|soap|shower gel|conditioner', '🧴', 'Toiletries and health'],
  ['ice cream|sorbet|lolly|lollies', '🍨', 'Frozen'],
  ['peanut butter|nut|almond|cashew', '🥜', 'Cupboard'],
  ['paneer|tofu|halloumi|mozzarella|cheddar|feta|parmesan', '🧀', 'Dairy and eggs'],
  ['stock|gravy|passata|puree', '🥫', 'Cupboard'],
  ['washing up|dishwasher|foil|cling film|bin bag', '🧽', 'Household'],
  ['crisp|popcorn|pretzel', '🍿', 'Snacks and sweets'],
  ['mushroom', '🍄', 'Fruit and veg'],
  ['avocado', '🥑', 'Fruit and veg'],
  ['mango|pineapple|melon|pear|peach|plum|kiwi|pomegranate|cherry|cherries', '🍑', 'Fruit and veg'],
  ['coriander|parsley|mint|basil|ginger|herb|leaves|cabbage|cauliflower|okra|aubergine|bean sprout|celery|leek', '🥬', 'Fruit and veg'],
  ['milk|oat drink|cream', '🥛', 'Dairy and eggs'],
  ['egg', '🥚', 'Dairy and eggs'],
  ['bread|loaf|bagel|roll|wrap', '🍞', 'Bread and bakery'],
  ['cheese', '🧀', 'Dairy and eggs'],
  ['butter|spread', '🧈', 'Dairy and eggs'],
  ['yoghurt|yogurt', '🍨', 'Dairy and eggs'],
  ['banana', '🍌', 'Fruit and veg'],
  ['apple', '🍎', 'Fruit and veg'],
  ['orange|satsuma|clementine', '🍊', 'Fruit and veg'],
  ['lemon|lime', '🍋', 'Fruit and veg'],
  ['grape', '🍇', 'Fruit and veg'],
  ['berry|berries', '🍓', 'Fruit and veg'],
  ['tomato', '🍅', 'Fruit and veg'],
  ['potato|chips|fries', '🥔', 'Fruit and veg'],
  ['carrot', '🥕', 'Fruit and veg'],
  ['onion|garlic', '🧅', 'Fruit and veg'],
  ['pepper|chilli', '🫑', 'Fruit and veg'],
  ['cucumber|courgette', '🥒', 'Fruit and veg'],
  ['lettuce|salad|spinach|greens|kale|broccoli|vegetable|veg', '🥦', 'Fruit and veg'],
  ['chicken|turkey', '🍗', 'Meat and fish'],
  ['mince|beef|lamb|pork|meat|sausage|bacon|ham', '🥩', 'Meat and fish'],
  ['fish|salmon|tuna|prawn', '🐟', 'Meat and fish'],
  ['rice', '🍚', 'Cupboard'],
  ['pasta|spaghetti|noodle', '🍝', 'Cupboard'],
  ['cereal|oats|porridge|granola', '🥣', 'Cupboard'],
  ['soup|beans|chickpea|lentil|tin', '🥫', 'Cupboard'],
  ['oil|sauce|vinegar|ketchup|mayo', '🫙', 'Cupboard'],
  ['salt|sugar|flour|spice', '🧂', 'Cupboard'],
  ['chocolate|sweets', '🍫', 'Snacks and sweets'],
  ['biscuit|cookie|cake', '🍪', 'Snacks and sweets'],
  ['coffee', '☕', 'Drinks'],
  ['tea', '🫖', 'Drinks'],
  ['juice|squash|cola|water|drink', '🧃', 'Drinks'],
  ['wine|beer', '🍷', 'Alcohol'],
  ['gift|present|birthday', '🎁'],
  ['ticket|flight|train|passport|visa|travel|holiday', '🧳'],
  ['car|mot|petrol|fuel', '🚗'],
  ['fix|repair|bulb|batter', '🔧'],
  ['cook|meal|dinner|lunch', '🍳'],
  ['meeting|slides|report|review|agenda', '🗓️'],
  ['sleep|bed', '🛏️'],
]

/** Whole words, with a plural or "-ing" ending: "cat" isn't in "catch up". */
const MATCHERS = PICTURES.map(([words, picture, aisle]) => [new RegExp(`(?<![\\p{L}])(?:${words})(?:s|es|ing|y)?(?![\\p{L}])`, 'giu'), picture, aisle] as const)

const BY_LIST: Record<string, string> = { [SHOPPING]: '🛒', work: '💼', health: '🩺' }

export function todoIcon(text: string, list?: string): string {
  return MATCHERS.find(([words]) => text.search(words) >= 0)?.[1] ?? BY_LIST[list ?? ''] ?? '📝'
}

/**
 * What a grocery's name says it is. The word that ends last names the thing ("tomato soup" is soup, "chocolate milk"
 * is milk); of two ending together the longer one does ("peanut butter" isn't butter).
 */
export function groceryWord(name: string): { picture: string; aisle: ItemKind } | undefined {
  let best: { picture: string; aisle: ItemKind; start: number; end: number } | undefined
  for (const [words, picture, aisle] of MATCHERS) {
    if (!aisle) continue
    for (const found of name.matchAll(words)) {
      const start = found.index
      const end = start + found[0].length
      if (!best || end > best.end || (end === best.end && start < best.start)) best = { picture, aisle, start, end }
    }
  }
  return best && { picture: best.picture, aisle: best.aisle }
}
