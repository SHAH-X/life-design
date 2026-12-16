// A small picture for each to-do (v0.70, owner), worked out on the phone from its words. Decoration only: it is never
// stored, and nothing depends on it.

import { SHOPPING } from './todoLists'

/** The first that matches wins, so what a thing is for comes before what it's made of ("water bill", "dog food"). */
const PICTURES: readonly (readonly [string, string])[] = [
  ['bill|invoice|pay|tax|rent|bank|insurance', '💷'],
  ['call|ring|phone', '📞'],
  ['email|mail|reply|message|text', '✉️'],
  ['dentist|teeth', '🦷'],
  ['toothpaste|toothbrush', '🪥'],
  ['doctor|gp|nurse|clinic|appointment', '🩺'],
  ['medicine|tablet|pill|prescription|vitamin|pharmacy', '💊'],
  ['dog|puppy', '🐶'],
  ['cat|kitten', '🐱'],
  ['baby|nappy|nappies|wipes|formula', '🍼'],
  ['parcel|post|deliver|return', '📦'],
  ['book|read|library', '📚'],
  ['plant|garden|seed|flower|lawn', '🌱'],
  ['walk|run|jog', '🚶'],
  ['gym|exercise|workout|yoga|stretch|swim', '🏃'],
  ['laundry|wash|iron|sheets|towel', '🧺'],
  ['clean|hoover|vacuum|mop|tidy|sponge|bleach|detergent', '🧽'],
  ['bin|rubbish|recycl', '🗑️'],
  ['toilet|tissue|kitchen roll', '🧻'],
  ['shampoo|soap|shower gel|conditioner', '🧴'],
  ['milk|oat drink|cream', '🥛'],
  ['egg', '🥚'],
  ['bread|loaf|bagel|roll|wrap', '🍞'],
  ['cheese', '🧀'],
  ['butter|spread', '🧈'],
  ['yoghurt|yogurt', '🍨'],
  ['banana', '🍌'],
  ['apple', '🍎'],
  ['orange|satsuma|clementine', '🍊'],
  ['lemon|lime', '🍋'],
  ['grape', '🍇'],
  ['berry|berries', '🍓'],
  ['tomato', '🍅'],
  ['potato|chips|fries', '🥔'],
  ['carrot', '🥕'],
  ['onion|garlic', '🧅'],
  ['pepper|chilli', '🫑'],
  ['cucumber|courgette', '🥒'],
  ['lettuce|salad|spinach|greens|kale|broccoli|vegetable|veg', '🥦'],
  ['chicken|turkey', '🍗'],
  ['mince|beef|lamb|pork|meat|sausage|bacon|ham', '🥩'],
  ['fish|salmon|tuna|prawn', '🐟'],
  ['rice', '🍚'],
  ['pasta|spaghetti|noodle', '🍝'],
  ['cereal|oats|porridge|granola', '🥣'],
  ['soup|beans|chickpea|lentil|tin', '🥫'],
  ['oil|sauce|vinegar|ketchup|mayo', '🫙'],
  ['salt|sugar|flour|spice', '🧂'],
  ['chocolate|sweets', '🍫'],
  ['biscuit|cookie|cake', '🍪'],
  ['coffee', '☕'],
  ['tea', '🫖'],
  ['juice|squash|cola|water|drink', '🧃'],
  ['wine|beer', '🍷'],
  ['gift|present|birthday', '🎁'],
  ['ticket|flight|train|passport|visa|travel|holiday', '🧳'],
  ['car|mot|petrol|fuel', '🚗'],
  ['fix|repair|bulb|batter', '🔧'],
  ['cook|meal|dinner|lunch', '🍳'],
  ['meeting|slides|report|review|agenda', '🗓️'],
  ['sleep|bed', '🛏️'],
]

/** Whole words, with a plural or "-ing" ending: "cat" isn't in "catch up". */
const MATCHERS = PICTURES.map(([words, picture]) => [new RegExp(`(?<![\\p{L}])(?:${words})(?:s|es|ing|y)?(?![\\p{L}])`, 'iu'), picture] as const)

const BY_LIST: Record<string, string> = { [SHOPPING]: '🛒', work: '💼', health: '🩺' }

export function todoIcon(text: string, list?: string): string {
  return MATCHERS.find(([words]) => words.test(text))?.[1] ?? BY_LIST[list ?? ''] ?? '📝'
}
