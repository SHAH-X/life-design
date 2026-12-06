// Receipts (step 5, 2026-10-24): the text read from a photo (src/db/photoText.ts) turned, on the phone, into a shop,
// a date, its items with their prices, and its total, so questions about spending are answered with sums the phone
// works out, never an AI (owner's choice). Money is in minor units (pence, cents): sums are exact. A receipt whose
// items don't add up to its total says so (`adds`), and answers say it too. Tuned on tests/fixtures/receipts.ts; v0.17.1
// on the layout of a real receipt the owner tried (product codes, VAT marks, "Balance to Pay", a gift card after it);
// v0.19.2 on four more (M&S's "<" marks and Sparks savings, Asda's rows read price first, a banner or faint print from
// the back of the paper as the first line, an order's collection day).

/** What an item is, as your AI sorts it while it reads a receipt (Shopping, v0.19). Kinds change only by the owner's
 *  choice (v0.19.2 added Clothes and shoes; v0.20.37 Baby and toddler), never renamed, so months stay comparable; the phone's reading gives none. */
export const ITEM_KINDS = ['Fruit and veg', 'Meat and fish', 'Dairy and eggs', 'Bread and bakery', 'Cupboard', 'Frozen', 'Drinks', 'Snacks and sweets', 'Alcohol', 'Household', 'Toiletries and health', 'Baby and toddler', 'Clothes and shoes', 'Other'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

export interface ReceiptItem {
  /** As printed, its codes left out ("GRK YOG 4PK"): what price changes and repeats match on, as a shop prints the same
   *  name each time. */
  name: string
  /** The name that was read, when you corrected it (`name` is yours): what you chose for it before is kept under this one. */
  readAs?: string
  /** Kept out of the name you gave everything else printed alike (v0.63.0), so it's a product of its own though its name is the same. */
  apart?: true
  /** What your AI took it for, in plain words ("Greek yoghurt, 4 pack"), when it read the receipt (v0.19.3). */
  plain?: string
  /** What you call it (v0.61.0), kept for this item at this shop: shown before your AI's. `name` stays as printed. */
  yours?: string
  /** In minor units; a saving is negative. */
  price: number
  /** From a "2 x 0.89" line, or a "2 @ 1.50 3.00" one; 1 if none. */
  quantity: number
  /** From ITEM_KINDS, when your AI read the receipt, or as you chose (v0.20.18). */
  kind?: ItemKind
  /** Who it was for, as you filed this item at this shop (v0.20.39). */
  forWho?: string
  /** You took it back and had the money back (v0.20.18): it no longer counts as spent. Never a saving. */
  returned?: true
  /** What its offer took off, in minor units (v0.20.19): the saving printed after it, joined to it (`price` stays the
   *  shelf price; `paidFor` is what was paid). */
  saving?: number
  /** Its key for your changes (`itemKeys`), from before savings were joined. */
  key?: string
}

/** What an item was paid for: its price less its offer's saving. */
export const paidFor = (item: Pick<ReceiptItem, 'price' | 'saving'>) => item.price - (item.saving ?? 0)

/** An item as it's shown: what you call it (v0.61.0), else what your AI took it for, else as printed (read by the phone, or before v0.19.3). */
export const itemShown = (item: ReceiptItem) => item.yours || item.plain || item.name

export interface Receipt {
  shop: string
  /** YYYY-MM-DD, or null when the receipt shows none (the entry's date stands in). */
  date: string | null
  items: ReceiptItem[]
  /** The printed total, in minor units; null if none was read (then the items' sum is all there is). */
  total: number | null
  /** Whether the items add up to the printed total. */
  adds: boolean
  /** £, $, € or '' when the receipt shows none. */
  currency: string
  /** You corrected its shop, day, total or items (step 2, 2026-11-23): what's here is the reading with your corrections over it. */
  edited?: true
  /** A refund slip, money given back (v0.20.20, `isRefundSlip`): shown, never counted. */
  refund?: true
  /** A refund slip that names a gift card after its total: the money went back to it, so no bank shows it. */
  giftCard?: true
  /** The card it was paid with, as printed (v0.24.0, `paymentOf`): read on the phone from the photo's text. */
  card?: CardPaid
  /** What went on a gift card, in minor units, never more than its total (v0.24.1, `paymentOf`): no bank shows it. */
  byGiftCard?: number
  /** The loyalty points it was paid with, as your AI read them (v0.25.1): points are never money, so what they paid
   *  for counts as nothing spent and no bank shows it. */
  points?: number
}

/** A card as a receipt prints it: its last 4 digits, and its scheme when that's printed too. Paid by phone, it's the
 *  phone's own number for the card (Apple Wallet's "Device Account Number"), not the one on the plastic. */
export interface CardPaid {
  last4: string
  scheme?: 'Visa' | 'Mastercard' | 'Maestro' | 'Amex'
}

/** A card's number with all but its last 4 hidden ("************1234", "XXXX XXXX XXXX 1234", M&S's
 *  "465800XXXXXX1234"); not before a date or a time. */
const MASKED = /(?<![\dA-Za-z])(?:\d{4,6})?(?:[*xX•●×#][\s-]?){4,}(\d{4})(?![\d/.:-])/g
/** "VISA ending 4417", "Card ending in 1234". */
const ENDING = /\bending(?:\s+in)?\s*:?\s*(\d{4})(?![\d/.:-])/gi
/** A gift card's or voucher's line: its number is never the bank card's. */
const GIFT = /\bgift\b|\bvoucher\b|e-?gift/i
/** Words right before a number that make it the shop's, the terminal's or an account's, not the card's. */
const OTHER_NUMBER = new Set(['mid', 'tid', 'merchant', 'terminal', 'term', 'auth', 'authorisation', 'authorization', 'ref', 'reference', 'tc', 'seq', 'loyalty', 'member', 'membership', 'account', 'acct', 'order', 'store', 'till', 'transaction', 'trans', 'receipt', 'tel', 'phone', 'vat'])
/** A card's own words: a number on such a line, or under one, is the card's. */
const CARD_WORDS = /\b(?:card|visa|mastercard|master\s*card|maestro|amex|american\s+express|debit|credit|pan|contactless)\b/i
/** A gift card's tender line ("Gift Card £7.25", "Gift Card *x*x 0000 £22.75", "E-GIFT CARD 3.00"), perhaps its shop's
 *  name first; a balance left on it ("New Balance", "Gift Card Balance") is not money paid. */
const GIFT_TENDER = /^(?:[A-Za-z&'’]+\s+)?e?-?gift\s*card\b/i
const LEFT_ON_IT = /\bbal(?:ance)?\b|\bremaining\b/i
/** An amount at the end of a line, perhaps a VAT mark after it. */
const LAST_AMOUNT = /(\d{1,5}[.,]\d{2})\s*[A-Za-z*×<]?$/
const SCHEMES: [NonNullable<CardPaid['scheme']>, RegExp][] = [
  ['Mastercard', /\bmaster\s*card\b/i],
  ['Maestro', /\bmaestro\b/i],
  ['Amex', /\bamex\b|\bamerican\s+express\b/i],
  ['Visa', /\bvisa\b/i],
]

/** How a receipt was paid (v0.24.0, owner 2026-11-06: "detect the card from the receipt … so I know which account to
 *  look for the statement"): the card's last 4 digits, read on the phone from the text already stored, so nothing more
 *  is sent and receipts read before it have theirs at once. A number on a card's line, or under one, comes before one
 *  with no such word; a gift card's, the terminal's or an account's never counts; two different cards are none. */
export function paymentOf(text: string): { card?: CardPaid; byGiftCard?: number } {
  const lines = text.split('\n')
  const gift = giftCardPaid(lines)
  return { ...cardPaid(lines), ...(gift ? { byGiftCard: gift } : {}) }
}

/** What the tender lines after the total say went on a gift card (v0.24.1: gift cards bought through Blue Light Card,
 *  "Blc" on the statement): a gift card bought as an item comes before the total, and none is read with no total. */
function giftCardPaid(lines: readonly string[]): number {
  const at = lines.findIndex((line) => TOTAL.test(line) && !NOT_TOTAL.test(line) && LAST_AMOUNT.test(line.trim()))
  if (at < 0) return 0
  return lines
    .slice(at + 1)
    .map((line) => line.trim())
    .filter((line) => GIFT_TENDER.test(line) && !LEFT_ON_IT.test(line))
    .reduce((sum, line) => sum + (line.match(LAST_AMOUNT) ? toMinor(line.match(LAST_AMOUNT)![1]!) : 0), 0)
}

/** The card's last 4 digits and its scheme. */
function cardPaid(lines: readonly string[]): { card?: CardPaid } {
  const found: { last4: string; line: number; strong: boolean }[] = []
  for (const [i, line] of lines.entries()) {
    if (GIFT.test(line)) continue
    const above = lines[i - 1] ?? ''
    for (const [pattern, ending] of [[MASKED, false], [ENDING, true]] as const) {
      for (const m of line.matchAll(pattern)) {
        const before = line.slice(0, m.index).trim()
        // Nothing before it on its line: the line above says whose it is ("ASDA GIFT CARD", "DEBIT MASTERCARD").
        const context = /[A-Za-z]/.test(before) ? before : above
        if (!before && GIFT.test(above)) continue
        const words = (context.toLowerCase().match(/[a-z]+/g) ?? []).slice(-2)
        const cardWord = words.some((w) => CARD_WORDS.test(w)) || ending
        if (!cardWord && words.some((w) => OTHER_NUMBER.has(w))) continue
        found.push({ last4: m[1]!, line: i, strong: cardWord || CARD_WORDS.test(line) || CARD_WORDS.test(above) })
      }
    }
  }
  const strong = found.filter((f) => f.strong)
  const kept = strong.length ? strong : found
  const numbers = new Set(kept.map((f) => f.last4))
  if (numbers.size !== 1) return {}
  const at = kept[0]!.line
  // Its scheme: on its line, else the nearest line around it.
  const near = [at, at - 1, at + 1, at - 2, at + 2].map((i) => lines[i] ?? '')
  const scheme = near.map((line) => SCHEMES.find(([, words]) => words.test(line))?.[0]).find(Boolean)
  return { card: { last4: kept[0]!.last4, ...(scheme ? { scheme } : {}) } }
}

/** A long receipt taken in parts, each a little over the last (v0.27.0, owner 2026-11-07), as one text: the parts in
 *  order, and the lines one part ends with that the next starts with (the same words, a space more or less) once. */
export function joinParts(texts: readonly string[]): string {
  const same = (line: string) => line.trim().replace(/\s+/g, ' ').toLowerCase()
  const lines: string[] = []
  for (const text of texts) {
    const next = text.split('\n').filter((line) => line.trim())
    let shared = Math.min(lines.length, next.length)
    while (shared > 0 && !next.slice(0, shared).every((line, i) => same(line) === same(lines[lines.length - shared + i]!))) shared--
    lines.push(...next.slice(shared))
  }
  return lines.join('\n')
}

/** A slip paid with loyalty points prints no money (v0.25.1, owner 2026-11-07): it says points were redeemed or used,
 *  and gives its total in points ("TOTAL TO REDEEM 450 PTS"). A score ("Total 45 points") says neither. */
const PAID_IN_POINTS = /\b(?:redeem|redemption|points?\s+used)\b/i
const TOTAL_IN_POINTS = /\b(?:tota[l1]|redeem)\b[^\n]*?\b\d{1,6}\s*(?:pts|points)\b/i

/** Whether a photo's text has a receipt's signs though the rules can't pick out its items (v0.25.0, owner 2026-11-07:
 *  "read for all kind of places and all types of purchases"): a total, with an amount on its line or the line just
 *  above or below, and another amount besides, or a total in points on a slip paid with them (v0.25.1). Such a photo
 *  goes to your AI, which says whether it's a receipt. */
export function mightBeReceipt(text: string): boolean {
  if (PAID_IN_POINTS.test(text) && TOTAL_IN_POINTS.test(text)) return true
  const lines = text.split('\n')
  const amounts = lines.map((line) => line.match(/\d[.,]\d{2}(?!\d)/g)?.length ?? 0)
  if (amounts.reduce((sum, n) => sum + n, 0) < 2) return false
  return lines.some((line, i) => TOTAL.test(line) && !NOT_TOTAL.test(line) && (amounts[i]! > 0 || (amounts[i - 1] ?? 0) > 0 || (amounts[i + 1] ?? 0) > 0))
}

/** A slip's own words for a refund: "*** RETURN RECEIPT ***", "ITEMS RETURNED 2", "REFUND REASON". A receipt's refund
 *  policy ("the last date for a refund/exchange", "Refunds may still be given") says none of these. */
const REFUND_WORDS = /\b(?:return|refund)\s+receipt\b|\bitems?\s+returned\b|\brefund\s+(?:reason|total)\b|\btotal\s+refund\b/i

/** Whether a reading is a refund slip, money given back (v0.20.20, owner 2026-11-01: "just show it as refund receipt
 *  at max, don't include in any calculation, as I will also be marking it as returned in the original receipt"): its
 *  words say so, or every item is below nothing. An AI can give a slip's amounts as plus figures and its total as "the
 *  total paid", so the words count whatever the signs. A total below nothing alone isn't one: savings can do that. */
export function isRefundSlip(text: string, items: readonly Pick<ReceiptItem, 'price'>[]): boolean {
  return REFUND_WORDS.test(text) || (items.length > 0 && items.every((item) => item.price < 0))
}

/** An amount: pence or cents after a point or comma. */
const AMOUNT = String.raw`-?\d{1,5}[.,]\d{2}`
/** After a price, a VAT or offer mark: a letter (R read as F), * (read as x), ×, or M&S's <. */
const MARK = String.raw`[A-Za-z*×<]`
/** Before an amount: its currency (£ read as a lone E), or nothing stuck to it ("ne.auj9,28M" is faint print from the
 *  back of the paper, not a price). */
const BEFORE_AMOUNT = String.raw`(?:([£$€])|\bE|(?<![A-Za-z\d]))`
/** A price at the end of a line: perhaps a minus before its currency ("-£0.75"), its currency, and a mark. */
const PRICE = new RegExp(String.raw`(-\s*)?${BEFORE_AMOUNT}\s*(${AMOUNT})\s*(€|£|\$)?\s*${MARK}?$`)
/** A row a tilted photo read price first ("£1.10 BAGELS"). */
const PRICE_FIRST = new RegExp(String.raw`^([£$€]\s*${AMOUNT}${MARK}?)\s+([A-Za-z].*)$`)
/** "2 x 0.89" on a line of its own: how many of the item on the next line. */
const QUANTITY = new RegExp(String.raw`^(\d{1,3})\s*[^\s\d.,]?\s*[£$€]?\s*${AMOUNT}\s*[£$€]?$`)
/** "2 @ £1.50 £3.00*": how many, each, and their price, for the item named on the line above (@ read as 园). */
const QUANTITY_PRICED = new RegExp(String.raw`^(\d{1,3})\s*[^\s\d.,]?\s*[£$€]?\s*${AMOUNT}\s+[£$€]?\s*(${AMOUNT})\s*[£$€]?\s*${MARK}?$`)
/** The total, anywhere in its line ("Items:16 Balance to Pay"), but not a subtotal or a total of savings; its l may be
 *  read as a 1 ("Tota1", v0.24.3). */
const TOTAL = /\b(?:grand tota[l1]|tota[l1]|balance (?:to pay|due)|amount (?:due|to pay)|to pay|montant|summe)\b/i
const NOT_TOTAL = /\bsub[\s-]?tota[l1]\b|\btota[l1]\s+(?:saving|savings|discount|items|qty|quantity)\b/i
const NOT_ITEMS = /^(?:\d+\s+)?(?:sub ?tota[l1]|tax|vat|tva|card|visa|mastercard|amex|debit|credit|cb|cash|change|paid|contactless|tendered|tip|rounding|balance)\b/i
/** "Balance before Saving": the priced lines after it, up to the total, are savings, even when the photo lost their minus. */
const BEFORE_SAVINGS = /\bbefore\s+sav/i
/** Before a name: a product code, then perhaps a department code ("11110000 T21 Hand Soap"). */
const CODES = /^\d{5,}\s+(?:[A-Z]\d{1,3}\s+)?/
/** Stars around a name ("**£4 off with Sparks**", read as "*×…×*x"). */
const STARS = /^[*×x]*[*×]\s*|\s*[*×][*×x]*$/g
/** A date on such a line, or right under one with no date of its own, is a deadline or a day to come, not when you
 *  bought it: a refund's last day, an expiry ("Exp. Date"), a day to collect or deliver ("collection in store … on").
 *  "Home delivery or collection in store" names no day. */
const DEADLINE = /refund|exchange|exohange|return|expir|\bexp\b|valid|until|best before|use by|\b(?:collect|deliver)\w*\b.*\b(?:on|by|date)\b/i
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const SMALL_WORDS = new Set(['du', 'de', 'la', 'le', 'des', 'of', 'and', 'the', 'di', 'da', 'del'])

const toMinor = (s: string) => {
  const negative = s.startsWith('-')
  const [whole = '0', part = '00'] = s.replace('-', '').split(/[.,]/)
  const value = Number(whole) * 100 + Number(part.padEnd(2, '0').slice(0, 2))
  return negative ? -value : value
}

/** OCR reads a capital O at the start of a word as a zero ("0at milk", "12 0ct"): put it back. */
const unslip = (s: string) => s.replace(/\b0(?=[a-z])/g, 'O')

const isCaps = (s: string) => /[A-Z]/.test(s) && !/[a-z]/.test(s)

/** "11110000 SEMI SKIM MILK" → "Semi skim milk"; mixed case is kept as written. */
const itemName = (s: string) => {
  const t = unslip(s).replace(CODES, '').replace(STARS, '').replace(/\s+[E£]$/, '').replace(/\s+/g, ' ').trim()
  return isCaps(t) ? t.charAt(0) + t.slice(1).toLowerCase() : t
}

/** "TRADER JOE'S" → "Trader Joe's", "BOULANGERIE DU COIN" → "Boulangerie du Coin"; "M&S" and "BP" stay as they are. */
const shopName = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim()
  if (!isCaps(t)) return t
  return t
    .split(' ')
    .map((word, i) => {
      const w = word.toLowerCase()
      if (i > 0 && SMALL_WORDS.has(w)) return w
      if (word.includes('&') || word.length <= 2) return word
      return w.charAt(0).toUpperCase() + w.slice(1)
    })
    .join(' ')
}

const pad = (n: number) => String(n).padStart(2, '0')
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100

/** A date in one line: "12 Oct 2026", "25-Oct-2026", "28th October 2026", "09 Oct 26" (a bank statement's, v0.20),
 *  "2026-10-09", "03.10.2026", "14/10/26" (US order only when it must be, or with a $), or null. Statements read their
 *  dates with it too (src/domain/statements.ts). */
export function dateIn(line: string, us: boolean): string | null {
  const t = unslip(line)
  const named = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3})[a-z]*\.?[\s-]+(\d{4}|\d{2})\b/)
  if (named) {
    const m = MONTHS.indexOf(named[2]!.toLowerCase()) + 1
    const [y, d] = [named[3]!.length === 2 ? 2000 + Number(named[3]) : Number(named[3]), Number(named[1])]
    if (m && valid(y, m, d)) return `${y}-${pad(m)}-${pad(d)}`
  }
  const iso = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (iso && valid(Number(iso[1]), Number(iso[2]), Number(iso[3]))) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const numeric = t.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\b/)
  if (numeric) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])]
    const y = numeric[3]!.length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3])
    const monthFirst = b > 12 || (a <= 12 && us)
    const [m, d] = monthFirst ? [a, b] : [b, a]
    if (valid(y, m, d)) return `${y}-${pad(m)}-${pad(d)}`
  }
  return null
}

/** The first date on the receipt that isn't a deadline or a day to come (a refund's last day, an expiry, a collection
 *  day), or null. */
export function receiptDate(text: string, us: boolean): string | null {
  return dateLine(text, us)?.date ?? null
}

/** A time ("9:05", "8:15PM"), never one end of a range ("Open 08:00-22:00"). */
const TIME = /(?<![-–]\s?)\b([01]?\d|2[0-3]):([0-5]\d)(?!\d)(?!\s*[-–]\s*\d)(?:\s*([ap])\.?m\b)?/i

/** The till's time printed beside a receipt's date ("25/10/26 15:05" is "15:05"), or on the line under it when that
 *  has no date of its own ("Host: 14/10/2026" over "5 8:15PM", v0.24.3; PM is the afternoon), or null: two receipts
 *  alike at different times are two things bought (v0.19.5). Another time on it ("Open 08:00-22:00") isn't the till's. */
export function receiptTime(text: string, us: boolean): string | null {
  const found = dateLine(text, us)
  const under = found?.next && !dateIn(found.next, us) ? found.next : ''
  const time = found?.line.match(TIME) ?? under.match(TIME)
  if (!time) return null
  const half = time[3]?.toLowerCase()
  const hour = (Number(time[1]) % (half ? 12 : 24)) + (half === 'p' ? 12 : 0)
  return `${String(hour).padStart(2, '0')}:${time[2]}`
}

/** The line with a receipt's date on it, the date, and the line under it. */
function dateLine(text: string, us: boolean): { date: string; line: string; next: string | undefined } | null {
  const lines = text.split('\n')
  for (const [i, line] of lines.entries()) {
    const above = lines[i - 1] ?? ''
    if (DEADLINE.test(line) || (DEADLINE.test(above) && !dateIn(above, us))) continue
    const date = dateIn(line, us)
    if (date) return { date, line, next: lines[i + 1] }
  }
  return null
}

/** A tilted photo can read rows as one line ("Ibuprofen 200mg 3.49 Plasters 2.25", "… £1.15F 11110000 SEMI …"): a
 *  price followed by more words or a product code starts a new row. "32.41L £48.29" stays as it is. */
const splitRows = (line: string) => line.split(new RegExp(String.raw`(?<=(?:[£$€]\s?|\bE|(?<![A-Za-z\d]))${AMOUNT}${MARK}?\s?[£$€]?)\s+(?=[A-Za-z][A-Za-z]|\d{5,}\s)`))

/** "£1.10 BAGELS" → "BAGELS £1.10", unless more prices follow (rows read as one, split by splitRows). */
const priceLast = (line: string) => {
  const m = line.match(PRICE_FIRST)
  return m && !new RegExp(AMOUNT).test(m[2]!) ? `${m[2]} ${m[1]}` : line
}

/** UK chains whose names on receipts differ by more than a branch word, their companies' included ("J Sainsbury plc",
 *  "Marks & Spencer", "Wm Morrison"): a name starting with any of these words is that chain. Shopping joins a chain's
 *  names as one (`shopKey`). */
const CHAINS: { key: string; name: string; starts: string[][] }[] = [
  { key: 'sainsburys', name: "Sainsbury's", starts: [['sainsburys'], ['sainsbury'], ['j', 'sainsbury'], ['j', 'sainsburys'], ['js', 'sainsbury']] },
  { key: 'm&s', name: 'M&S', starts: [['m&s'], ['m', '&', 's'], ['marks', '&', 'spencer'], ['marks', 'and', 'spencer']] },
  { key: 'coop', name: 'Co-op', starts: [['coop'], ['co', 'op'], ['cooperative']] },
  { key: 'morrisons', name: 'Morrisons', starts: [['morrisons'], ['morrison'], ['wm', 'morrison'], ['wm', 'morrisons']] },
  ...['Tesco', 'Asda', 'Aldi', 'Lidl', 'Waitrose', 'Iceland'].map((name) => ({ key: name.toLowerCase(), name, starts: [[name.toLowerCase()]] })),
]

/** A shop's name as words, "The" left off: "The Co-operative Food" → cooperative, food. */
export function shopWords(name: string): string[] {
  const all = name.toLowerCase().replace(/['’`.-]/g, '').match(/[\p{L}\p{N}&]+/gu) ?? []
  return all[0] === 'the' && all.length > 1 ? all.slice(1) : all
}

/** The chain a name starts with ("TESCO EXPRESS", "J Sainsbury plc"), if any. */
export function chainOf(name: string) {
  const words = shopWords(name)
  return CHAINS.find(({ starts }) => starts.some((start) => start.every((word, i) => words[i] === word)))
}

/** The chain a line above the items names: its company ("ASDA STORES LTD") or its web address ("WWW.ASDA.COM",
 *  "www.marksandspencer.com"; a survey's, "www.tellasda.com", isn't). */
function chainIn(line: string) {
  for (const domain of domainsIn(line)) {
    const chain = chainOfDomain(domain)
    if (chain) return chain
  }
  return chainOf(line)
}

/** The names of the web addresses in a line ("www.asda.com" is asda; "www,nandos.co.uk", its point read as a comma). */
const domainsIn = (line: string) => [...line.toLowerCase().matchAll(/\b(?:www[.,])?([a-z0-9-]+)\.(?:com|co\.uk)\b/g)].map((m) => m[1]!)
const chainOfDomain = (domain: string) => CHAINS.find(({ starts }) => starts.some((start) => start.join('') === domain.replace(/-/g, '')))

/** A line at the top that names no shop: its VAT, company or phone number, an order number, or no words at all. */
const NOT_A_NAME = /\bvat\b.*\d|\b(?:tel|telephone|phone)\b\s*(?:no\.?|number)?\s*[:：.]?\s*[+(\d]|\b(?:company|reg(?:istration)?)\s*(?:no|number)\b|\border\s*(?:no|number)\b|^[^A-Za-z]*$/i
/** Web addresses that aren't the shop's: a survey's, a card machine's, a social page's, a delivery service's. */
const NOT_THE_SHOP = /^tell|survey|feedback|^(?:sumup|square|squareup|zettle|izettle|paypal|worldpay|dojo|takepayments|clover|tyl|paymentsense|elavon|ingenico|verifone|facebook|instagram|twitter|tiktok|youtube|google|tripadvisor|deliveroo|ubereats|justeat|just-eat)$/

/** The shop a receipt's own web address names, wherever it's printed ("www.example-grill.co.uk/menu" is Example
 *  Grill; a chain's is the chain), for a receipt whose name was a logo (v0.24.3). */
function shopOfSite(lines: readonly string[]): string | undefined {
  const domain = lines.flatMap(domainsIn).find((d) => !NOT_THE_SHOP.test(d))
  if (!domain) return undefined
  return chainOfDomain(domain)?.name ?? domain.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

/** A receipt in a photo's text, or null when it isn't one (a note, a page, a list without prices). */
export function readReceipt(text: string): Receipt | null {
  const lines = text
    .split('\n')
    .map((l) => priceLast(l.trim()))
    .flatMap(splitRows)
    .map((l) => l.trim())
    .filter(Boolean)
  const items: ReceiptItem[] = []
  let total: number | null = null
  let quantity = 1
  let currency = ''
  let firstPriced = -1
  /** After "Balance before Saving": each priced line up to the total is a saving. */
  let savings = false
  /** The last line with words and no price: the name of an item priced on the next line ("2 @ 1.50 3.00"). */
  let unpriced: string | null = null
  for (const [i, line] of lines.entries()) {
    if (total !== null) break // after the total: payment, change, gift cards, savings, points
    const priced = line.match(QUANTITY_PRICED)
    if (priced && unpriced) {
      items.push({ name: itemName(unpriced), price: toMinor(priced[2]!), quantity: Number(priced[1]) })
      unpriced = null
      if (firstPriced < 0) firstPriced = i
      continue
    }
    const q = line.match(QUANTITY)
    if (q) {
      quantity = Number(q[1])
      continue
    }
    const price = line.match(PRICE)
    if (!price) {
      unpriced = /[A-Za-z]{2}/.test(line) ? line : unpriced
      continue
    }
    unpriced = null
    currency ||= price[2] ?? price[4] ?? ''
    if (firstPriced < 0) firstPriced = i
    const label = line.slice(0, price.index).trim()
    const value = price[1] ? -Math.abs(toMinor(price[3]!)) : toMinor(price[3]!)
    if (TOTAL.test(label) && !NOT_TOTAL.test(label)) {
      total = value
      continue
    }
    if (BEFORE_SAVINGS.test(label)) {
      savings = true
      continue
    }
    if (NOT_ITEMS.test(label) || !/[A-Za-z]/.test(label) || /\b(no|number|tel|phone)\b/i.test(label)) continue
    items.push({ name: itemName(label), price: savings ? -Math.abs(value) : value, quantity })
    quantity = 1
  }
  if (items.length === 0 || (total === null && items.length < 2)) return null
  // The shop: the first line, with a short capitals line under it ("SAINSBURY'S" / "LOCAL"); never a priced line. When
  // the first line names no chain and a line above the items does (its company or web address), that chain: the first
  // line can be a prize draw's banner, or faint print from the back of the paper. When the first line is a VAT, phone
  // or order number, the name was a logo (v0.24.3): the receipt's own web address, wherever it's printed, names the
  // shop, else the first line that isn't a number.
  const head = lines.slice(0, firstPriced < 0 ? lines.length : firstPriced)
  const logo = head.length > 0 && NOT_A_NAME.test(head[0]!)
  const at = logo ? Math.max(0, head.findIndex((line) => !NOT_A_NAME.test(line))) : 0
  let shop = head[at] ?? ''
  const second = head[at + 1]
  if (second && isCaps(shop) && isCaps(second) && !/\d/.test(second) && second.split(' ').length <= 2) shop = `${shop} ${second}`
  const chain = chainOf(shop) ? undefined : head.map(chainIn).find(Boolean)
  const site = logo && !chain ? shopOfSite(lines) : undefined
  const sum = items.reduce((s, item) => s + item.price, 0)
  // Its currency: the first price's, else one printed anywhere on it (a gift card's "£17.65" under the total, v0.24.3).
  currency ||= text.match(/([£$€])\s?\d{1,5}[.,]\d{2}/)?.[1] ?? ''
  return {
    shop: chain ? chain.name : (site ?? shopName(shop)),
    date: receiptDate(text, currency === '$'),
    items,
    total,
    adds: total === null || sum === total,
    currency,
    ...(isRefundSlip(text, items) ?{ refund: true as const } : {}),
  }
}
