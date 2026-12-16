import type { MapDropped, MapIdea, MapLink, MapRange } from '../domain/ideaMap'
import type { ItemKind } from '../domain/receipts'
import type { Energy, Engagement } from '../domain/scales'
import type { DayPart } from '../lib/dates'

export type EntrySource = 'evening' | 'quick' | 'import'

/** An activity you reflect on (Good Time Journal), or free writing with no activity. */
export type EntryKind = 'activity' | 'free'
/** "What did it do to your energy?": worded choices, not a scale. */
export type EnergyEffect = 'gave' | 'used' | 'little' | 'mixed'
/** "How long?", roughly. */
export type Duration = 'minutes' | 'hour' | 'hours' | 'day'
/** A question that was skipped, so its number means nothing and stays out of Insights. */
export type Measure = 'engagement' | 'energy'

/** An answer to a purpose question, kept with its question so it reads right even if the wording changes. */
export interface Reflection {
  question: string
  text: string
}

/** "Anything you'd like to do with this?" */
export type IntentionKind = 'differently' | 'again' | 'time' | 'explore' | 'remember'
/**
 * Kept on the entry: since v0.11 only "Remember this" (What you're learning). Next steps to do or try live in their own
 * table (Step); older ones were moved there by the database upgrade.
 */
export interface Intention {
  kind: IntentionKind
  /** "What exactly?" (optional) */
  text: string
  /** From before v0.11, when next steps were followed up on the entry. */
  status: 'open' | 'done' | 'dropped'
  updatedAt: number
}

/** The AI services you can choose for Review with AI (v0.12), each with your own key. */
export type AiProvider = 'groq' | 'openai' | 'gemini'

/** A period reviewed by AI (v0.12): which period and focus, which service and model, and its answer, kept to read again. */
export interface AiReview {
  id: string
  /** The period reviewed, as date keys (inclusive). */
  start: string
  end: string
  /** "Anything to focus on?" (optional). */
  focus: string
  provider: AiProvider
  model: string
  text: string
  createdAt: number
  updatedAt: number
}

/** Once (e.g. "Ask for an agenda first") or ongoing (e.g. "Walk 10 minutes every evening"). */
export type StepKind = 'once' | 'ongoing'
/** Working on it, done (once), or stopped. */
export type StepStatus = 'active' | 'done' | 'stopped'

/** How urgent you say a to-do is (v0.70). Never worked out, and never a score of you. */
export type StepPriority = 'high' | 'medium' | 'low'
/** A one-off that comes back after it's ticked off (v0.70). */
export type StepRepeat = 'week' | 'month'

/** A to-do: a next step you decided to do or try (v0.11), or one added on Today (v0.67). Managed in Insights → To do. */
export interface Step {
  id: string
  text: string
  /** When to do it ("after dinner"): optional. A plan tied to a moment is likelier to happen. */
  when: string
  kind: StepKind
  status: StepStatus
  /** The entries it came from: more than one when kept again or merged. Empty when added by hand. */
  entryIds: string[]
  /** The activity it's about (lowercased), so it comes back when you write about that again; '' if none. */
  activity: string
  createdAt: number
  updatedAt: number
  /** When it was finished (done or stopped); null while you're working on it. */
  finishedAt: number | null
  /** The day it's for, as YYYY-MM-DD (v0.67); left out when it has none. */
  due?: string
  /** The id of the list it is on (v0.69, `domain/todoLists.ts`); left out for none. */
  list?: string
  /** High, Medium or Low (v0.70); left out when you haven't said. */
  priority?: StepPriority
  /** Ticking it off puts the next one on the list, a week or a month on (v0.70). */
  repeat?: StepRepeat
  /** On a ticked one: the id of the one its repeat made, so Undo can take it back. */
  next?: string
  /** Put aside with no day (v0.73): off the list and Today until given one. */
  someday?: true
}

/** One journal entry: an activity (Good Time Journal) or free writing. */
export interface Entry {
  id: string
  /** Local calendar date, YYYY-MM-DD. */
  date: string
  part: DayPart
  activity: string
  engagement: Engagement
  energy: Energy
  flow: boolean
  /** AEIOU: Environment. */
  where: string[]
  /** AEIOU: Interactions and Users. */
  people: string[]
  /** AEIOU: Objects. */
  objects: string[]
  /** "What was it like?": the engagement words chosen (engagement and flow are worked out from them). */
  during: string[]
  /** "How did you feel?": the feeling words chosen (before v0.8, "How did it leave you?"). */
  after: string[]
  /** "Anything else you'd like to record?", or the whole text of free writing. */
  note: string
  source: EntrySource
  kind: EntryKind
  /** What this entry reflects for: your primary purpose unless changed for it. */
  purpose: Purpose | null
  /** The answer to the energy question; energy above is worked out from it (or from the feelings if skipped). */
  energyEffect: EnergyEffect | null
  duration: Duration | null
  reflections: Reflection[]
  intention: Intention | null
  /** Your own take on it, which replaces the app's possible insight. */
  take: string
  /** "Not quite": the app's possible insight was dismissed for this entry. */
  insightHidden: boolean
  /** A draft stays out of Insights and the weekly review until it's saved. */
  status: 'draft' | 'done'
  skipped: Measure[]
  /** The question from Today's box this writing answers (v0.16), or null. */
  replyTo: ReplyTo | null
  /** Its photos (v0.16), in order: the images are in `photos`; the text read from each is kept here. */
  photos: PhotoRef[]
  createdAt: number
  updatedAt: number
}

/** A question asked of the journal (Ask, v0.18), its answer and everything that was sent for it: yours, so in a backup. */
export interface Question {
  id: string
  question: string
  /** The answer, its [r:…] and [e:…] marks taken out. */
  answer: string
  /** What it named: receipts (by photo id) and entries. */
  cited: { receipts: string[]; entries: string[] }
  /** Every part sent, in order ("What was sent"). */
  sent: { label: string; text: string }[]
  provider: AiProvider
  model: string
  createdAt: number
  updatedAt: number
}

/** A map of your ideas (v0.23), drawn by your AI from a period's writing and checked on the phone: yours, so in a
 *  backup. Kept as drawn, with what was sent, so it opens again without sending anything. */
export interface IdeaMap {
  id: string
  range: MapRange
  start: string
  end: string
  ideas: MapIdea[]
  links: MapLink[]
  dropped: MapDropped
  /** Entries sent. */
  entryCount: number
  sent: { instructions: string; data: string }
  provider: AiProvider
  model: string
  createdAt: number
  updatedAt: number
}

/** A photo of an entry, and the text read from it on the phone: null until read (or while reading is off). */
export interface PhotoRef {
  id: string
  text: string | null
  /** How the phone joined its words into lines (PHOTO_TEXT_VERSION, src/lib/ocrLines.ts): photos read before v0.24.2
   *  have none, and are read again once. */
  textVersion?: number
  /** You added it as a receipt (v0.26.0, Money's "Add a receipt"): it goes to your AI however the phone reads it. */
  receipt?: true
  /** A later part of a long receipt (v0.27.0, "Add another part"): the id of its first photo, in the same entry. It's read
   *  with that one, never alone. */
  partOf?: string
  /** What your AI read in it (v0.18), when it was sent: a receipt's items and total, or what it shows. */
  ai?: AiReading
  /** You said to count this receipt though its items don't add up to its printed total (step 1, 2026-11-23): the total and
   *  the items' sum you saw. A new reading with other figures isn't approved: it asks again. */
  approved?: { total: number | null; sum: number }
  /** Your corrections to its shop, day and total, and the items the reading missed (step 2, 2026-11-23). Beside `items`, the
   *  corrections to the items it had. What was read stays as it was; "Back to as read" takes all of these away. */
  fix?: ReceiptFix
  extra?: ExtraItem[]
  /** Your changes to a receipt's items (v0.20.18): a kind you chose, an item you returned. Kept apart from `ai`, so a
   *  new reading never wipes them; `key` is from `itemKeys` (src/domain/shopping.ts). */
  items?: ItemChange[]
}

/** One item as you changed it: its key ("Oat milk#2", the second Oat milk printed), and what you said. */
export interface ItemChange {
  key: string
  kind?: ItemKind
  returned?: true
  /** Your corrections to what was read (step 2, 2026-11-23): its name, its price in minor units, its quantity, or that it
   *  was never on the receipt. The reading itself is never changed. */
  name?: string
  price?: number
  quantity?: number
  removed?: true
}

/** Your corrections to a receipt's own figures (step 2): the shop, its day and its printed total. `total: null` says it printed none. */
export interface ReceiptFix {
  shop?: string
  date?: string
  total?: number | null
}

/** An item the reading missed, added by you (step 2): in minor units. */
export interface ExtraItem {
  name: string
  price: number
  quantity: number
}

/** A note of something you changed about a receipt (step 2), in words, kept so a change can be traced: yours, so in a backup. */
export interface AuditEntry {
  id: string
  kind: 'receipt-corrected' | 'receipt-reset' | 'receipt-approved' | 'receipt-unapproved'
  entryId: string
  photoId: string
  /** What changed, one line each ("Total £9.99 → £4.20"). */
  changes: string[]
  createdAt: number
  updatedAt: number
}

/** A photo as your AI read it (src/domain/aiReading.ts). Prices in minor units; the phone checks they add up. */
export interface AiReading {
  /** The service and model, "Gemini · gemini-2.5-flash". */
  by: string
  at: number
  text: string
  description: string
  /** Which instructions it was read with (READING_VERSION, v0.19.4); readings before have none. */
  version?: number
  /** Replies that couldn't be used since it was last read (v0.19.4): a receipt goes by itself MAX_TRIES times in all. */
  tries?: number
  receipt: {
    shop: string
    date: string | null
    currency: string
    /** `kind` from ITEM_KINDS, from v0.19, and `plain`, what it most likely is, from v0.19.3; readings before have none. */
    items: { name: string; plain?: string; price: number; quantity: number; kind?: ItemKind }[]
    total: number | null
    /** The loyalty points it was paid with (v0.25.1); its prices and total are only the money paid. */
    points?: number
  } | null
}

/** A photo (v0.16): shrunk on the phone to a JPEG of about 300 KB, kept as base64 so it backs up like the rest. */
export interface Photo {
  id: string
  entryId: string
  type: 'image/jpeg'
  width: number
  height: number
  /** The JPEG, base64. */
  data: string
  createdAt: number
  updatedAt: number
}

/** A question the writing answers, kept with it: one asked from your own writing (src/prompts/provoke.ts), or one you
 *  picked by theme (src/prompts/bank.ts). */
export interface ReplyTo {
  /** What it asked about: `loop:<loop id>`, `step:<step id>`, `quiet:<area id>` or `theme:<question id>`. */
  id: string
  question: string
}

/** The new fields, as entries from before v0.8 (and files that leave them out) get them. */
export function entryDefaults(): Pick<
  Entry,
  'kind' | 'purpose' | 'energyEffect' | 'duration' | 'reflections' | 'intention' | 'take' | 'insightHidden' | 'status' | 'skipped' | 'replyTo' | 'photos'
> {
  return {
    kind: 'activity',
    purpose: null,
    energyEffect: null,
    duration: null,
    reflections: [],
    intention: null,
    take: '',
    insightHidden: false,
    status: 'done',
    skipped: [],
    replyTo: null,
    photos: [],
  }
}

export interface Day {
  date: string
  /** Ikigai in the everyday sense: one small thing that gave the day meaning or joy. */
  smallJoy: string
  createdAt: number
  updatedAt: number
}

/**
 * Why you journal (see domain/purposes.ts for the words): understand myself (know), improve myself (grow), learn
 * something, achieve a goal, make sense of a hard time (calm), reflect on everyday life (joy), write freely.
 */
export type Purpose = 'know' | 'calm' | 'grow' | 'goal' | 'learn' | 'joy' | 'free'

export const OPTIONAL_PURPOSES = ['calm', 'grow', 'goal', 'learn'] as const
export type OptionalPurpose = (typeof OPTIONAL_PURPOSES)[number]

/** An answer to the evening question. The question is kept with it, so it reads right even if the wording changes later. */
export interface Answer {
  id: string
  date: string
  /** A prompt from the bank (e.g. "calm-2") or a pattern (e.g. "pattern:drain:commute"). */
  promptId: string
  purpose: Purpose | 'pattern'
  question: string
  text: string
  createdAt: number
  updatedAt: number
}

export interface IkigaiItem {
  id: string
  text: string
  love: boolean
  goodAt: boolean
  worldNeeds: boolean
  paidFor: boolean
  linkedActivities: string[]
  notes: string
  createdAt: number
  updatedAt: number
}

export interface OdysseyGauges {
  resources: number
  likability: number
  confidence: number
  coherence: number
}

/** What a plan would need that's missing (Designing Your Life's "resources"). */
export type Need = 'time' | 'money' | 'skills' | 'people'

export interface OdysseyPlan {
  id: string
  slot: 1 | 2 | 3
  /** The six-word title. */
  title: string
  description: string
  /** Five lists of milestones, one per year. */
  years: string[][]
  /** What living it would help you find out. */
  questions: string[]
  /** "How do you feel about this future?": likeability and confidence, in words. */
  feelings: string[]
  /** "What would it take?": what's missing, and what exactly. */
  needs: Need[]
  needsNote: string
  /** "Does it fit your Workview and Lifeview?" (coherence), in your own words. */
  fit: string
  notes: string
  /** When the guided flow was finished; until then, opening the plan resumes the flow. */
  writtenAt: number | null
  /** 0–10 gauges from the v1 app: kept, never shown (nothing in this app is rated). */
  gauges?: OdysseyGauges
  createdAt: number
  updatedAt: number
}

/** A plan as it was before a later change (kept automatically; see keepsVersion). */
export interface PlanVersion {
  id: string
  planId: string
  slot: 1 | 2 | 3
  /** When this version was last changed. */
  savedAt: number
  plan: OdysseyPlan
  createdAt: number
  updatedAt: number
}

/** Workview and Lifeview, and how they fit together. Each record is one version; the newest is current. */
export interface Views {
  id: string
  workview: string
  lifeview: string
  coherence: string
  createdAt: number
  updatedAt: number
}

/** What you'd like to carry into the next week, kept with the week it was written for (the week's Monday). */
export interface Week {
  id: string
  carry: string
  createdAt: number
  updatedAt: number
}

export interface Setting {
  key: string
  value: unknown
  updatedAt: number
}

/** Designing Your Life's dashboard: Health, Work, Play, Love. */
export type BalanceArea = 'health' | 'work' | 'play' | 'love'

export const BALANCE_AREAS: readonly BalanceArea[] = ['health', 'work', 'play', 'love']

/** 0 (empty) to 10 (full); null until rated. */
export type Balance = Record<BalanceArea, number | null>

/** AEIOU: what made a moment energising or draining. */
export interface AeiouNote {
  entryId: string | null
  activities: string
  environments: string
  interactions: string
  objects: string
  users: string
  /** The one question asked first: what made the moment so good, or so draining. */
  why: string
}

export interface Review {
  id: string
  /** Inclusive date range the review looks back over. */
  periodStart: string
  periodEnd: string
  /** 0–10 ratings from reviews before Phase 2.6; new reviews leave them empty and use alive / neglected. */
  balance: Balance
  /** "Which part of life feels most alive right now?" */
  alive: BalanceArea | null
  /** "Which feels most neglected?" */
  neglected: BalanceArea | null
  balanceWhy: string
  best: AeiouNote
  worst: AeiouNote
  reflection: string
  /** One thing to carry forward; collected in Insights → What you're learning. */
  takeaway: string
  /** Null while the review is still a draft. */
  completedAt: number | null
  createdAt: number
  updatedAt: number
}

/** A finished entry's meaning as numbers, worked out on the phone for search by meaning (database version 9). One
 *  row per piece of a long entry. Derived from the entry: never in a backup, and worked out again when missing or
 *  when the entry's words or the model change (src/db/vectors.ts). */
export interface MeaningVector {
  /** `<entry id>#<piece>` */
  id: string
  entryId: string
  model: string
  /** Fingerprint of the model and the text these numbers came from. */
  hash: string
  vector: Float32Array
}

/** An open loop's meaning (v0.16), from a sentence of an entry (src/domain/loops.ts): derived, so never in a backup. */
export interface LoopVector {
  /** The loop's id: `<entry id>#<sentence>`. */
  id: string
  entryId: string
  /** Fingerprint of the model, the sentence and the one before it. */
  hash: string
  sentence: Float32Array
  /** The sentence with the one before it. */
  context: Float32Array
}

/** A life area's centre (v0.16), worked out from its examples (src/domain/areas.ts); `shared` is what all writing
 *  shares. Derived from the app's own words, never from an entry, so never in a backup. */
export interface AreaCentre {
  /** An area's id, or `shared`. */
  id: string
  /** Fingerprint of the model and every area's examples. */
  hash: string
  vector: Float32Array
}

/** A line of a bank or card statement you brought in (v0.20): read on the phone from its PDF, never sent anywhere. */
export interface BankLine {
  id: string
  /** As its statement names it: "Lloyds ···4321", "Monzo Savings pot". */
  account: string
  date: string
  /** In pence; money out is negative. */
  amount: number
  description: string
  /** The bank's own type ("DD", "FPO"), or ''. */
  type: string
  /** The balance printed beside it, in pence; null when there was none. */
  balance: number | null
  /** Whether that balance follows from the line before: false is a misread, to check. */
  adds: boolean
  createdAt: number
  updatedAt: number
}

/** A statement brought in (v0.20): its account, the days it covers, how many lines it had. */
export interface StatementRecord {
  /** Its account and days, so the same statement brought in again is one record. */
  id: string
  account: string
  from: string
  to: string
  lines: number
  createdAt: number
  updatedAt: number
}

/** A line of Trading 212's own account (v0.36.0): a trade, a dividend or interest on cash, read on the phone from its
 *  Activity statement. Money in whole pence in the account's currency. Never sent anywhere. */
export interface InvestLine {
  id: string
  account: string
  kind: 'trade' | 'dividend' | 'interest'
  /** The day, as the statement dates it (UTC). */
  date: string
  /** When, as printed ("2026-10-01 07:05:49", in this form from either of its documents), which tells two alike apart. */
  at: string
  /** The instrument's ticker, as printed; '' for interest. */
  instrument: string
  /** A trade's direction; '' for the others. */
  direction: '' | 'Buy' | 'Sell'
  /** A trade's order ID; '' for the others. */
  orderId: string
  /** A trade's value, a dividend's amount after tax, interest. */
  value: number
  /** A trade's FX fee, and its exchange and government fees; 0 for the others. */
  fxFee: number
  fees: number
  /** What a sale made (negative: lost), as printed; null for a buy and for the others. */
  result: number | null
  /** Tax withheld from a dividend, worked out in the account's currency from its printed rate; 0 for the others. */
  tax: number
  createdAt: number
  updatedAt: number
}

/** What a Trading 212 statement printed about an account that isn't a line (v0.36.0), and whether its lines added up to its
 *  totals. */
export interface InvestSummary {
  /** Its account and days, so the same statement brought in again is one record. */
  id: string
  account: string
  from: string
  to: string
  /** In pence; null when the statement printed none. */
  accountValue: number | null
  openResult: number | null
  openResultChange: number | null
  /** What didn't match the statement's own totals, in words; none when everything did. */
  mismatches: string[]
  createdAt: number
  updatedAt: number
}

/** A product you listed or joined (step 3, 2026-11-23): yours, so in a backup. `members` are the keys (`rememberedKey`: the chain and
 *  the printed name) of the items you said are one product, across shops; `notSame` those you said are not. A product you only
 *  look at has no record. */
export interface Product {
  id: string
  members: string[]
  notSame: string[]
  regular: boolean
  createdAt: number
  updatedAt: number
}

/** How often a bill is paid (step 4, 2026-11-23). */
export type BillEvery = 'week' | 'month' | 'quarter' | 'year'

/** A bill or subscription you listed yourself (step 4): yours, so in a backup. Nothing is paid, changed or cancelled for you. */
export interface Bill {
  id: string
  name: string
  /** A kind from PAYMENT_KINDS, or '' for none. */
  kind: string
  /** In pence, each time. */
  amount: number
  every: BillEvery
  /** A day it is paid (YYYY-MM-DD): the next is counted a cycle at a time from it. */
  next: string
  /** When its contract or term renews, if it has one. */
  renewal: string | null
  /** How it is paid: "Lloyds direct debit". */
  method: string
  /** Anything to remember, such as how to cancel. */
  notes: string
  /** The key of the payee on your statements it is paid to (`Payee.key`), so what was last paid can be shown beside it. */
  payee: string | null
  createdAt: number
  updatedAt: number
}

/** A payment you named when you made it (v0.65.0): yours, so in a backup. It counts in the month until its statement comes in, then it
 *  is that statement's line and counts once (src/domain/noted.ts). Nothing here is ever written to a statement's lines. */
export interface Noted {
  id: string
  /** The day you made it (YYYY-MM-DD). */
  date: string
  /** In pence, above nothing. */
  amount: number
  name: string
  /** A kind from PAYMENT_KINDS, or '' for none. */
  kind: string
  /** The account it left, as its statement names it; 'cash'; or null when you did not say. */
  account: string | null
  /** Who it was for; '' is nobody in particular. */
  forWho: string
  /** The line on a statement you chose as this payment, when more than one could be. */
  matched: string | null
  /** The lines you said are not it (so they are not asked about again). */
  notThese: string[]
  /** A receipt you said is the same purchase. */
  sameAs: string | null
  /** Receipts you said are not. */
  notSame: string[]
  createdAt: number
  updatedAt: number
}

/** What you set aside each month for one kind of spending (step 4): `id` is the kind, so there is one for each. */
export interface Budget {
  id: string
  kind: string
  /** In pence, a month. */
  amount: number
  createdAt: number
  updatedAt: number
}

/** What a date in a document is: it renews, expires, ends, is due or starts. */
export type TrackKind = 'renews' | 'expires' | 'ends' | 'due' | 'starts'

/** A date in a document you chose to track (step 5, 2026-11-23): never tracked on its own. */
export interface Tracked {
  date: string
  kind: TrackKind
  /** The words before it in the document, or what you called it. */
  label: string
}

/** A document you added (step 5): its details. The file itself is `DocumentFile`, so a list of documents never loads the files. */
export interface DocumentRecord {
  id: string
  title: string
  /** A kind from DOC_TYPES. */
  type: string
  kind: 'pdf' | 'image'
  mime: string
  /** Bytes of the file as kept. */
  size: number
  pages: number | null
  /** The words read from it: null until read, '' when it has none (a scan). */
  text: string | null
  tracked: Tracked[]
  /** Suggested dates you said are not worth tracking: `date|kind`. */
  dismissed: string[]
  /** A bill you linked it to. */
  billId: string | null
  notes: string
  createdAt: number
  updatedAt: number
}

/** The file of a document, as it was added: a PDF byte for byte, a photo shrunk like a receipt's. Base64. */
export interface DocumentFile {
  id: string
  data: string
  createdAt: number
  updatedAt: number
}

export interface BackupData {
  entries: Entry[]
  days: Day[]
  answers: Answer[]
  ikigaiItems: IkigaiItem[]
  odysseyPlans: OdysseyPlan[]
  planVersions: PlanVersion[]
  views: Views[]
  weeks: Week[]
  steps: Step[]
  aiReviews: AiReview[]
  reviews: Review[]
  settings: Setting[]
  photos: Photo[]
  questions: Question[]
  bankLines: BankLine[]
  statements: StatementRecord[]
  ideaMaps: IdeaMap[]
  investLines: InvestLine[]
  investSummaries: InvestSummary[]
  auditLog: AuditEntry[]
  products: Product[]
  bills: Bill[]
  budgets: Budget[]
  noted: Noted[]
  documents: DocumentRecord[]
  documentFiles: DocumentFile[]
}

export type TableName = keyof BackupData

export const TABLE_NAMES: readonly TableName[] = [
  'entries',
  'days',
  'answers',
  'ikigaiItems',
  'odysseyPlans',
  'planVersions',
  'views',
  'weeks',
  'steps',
  'aiReviews',
  'reviews',
  'settings',
  'photos',
  'questions',
  'bankLines',
  'statements',
  'ideaMaps',
  'investLines',
  'investSummaries',
  'auditLog',
  'products',
  'bills',
  'budgets',
  'noted',
  'documents',
  'documentFiles',
]

export const TABLE_LABELS: Record<TableName, string> = {
  entries: 'Journal entries',
  days: 'Small joys',
  answers: 'Evening answers',
  ikigaiItems: 'Ikigai items',
  odysseyPlans: 'Odyssey Plans',
  planVersions: 'Earlier versions of plans',
  views: 'Workview & Lifeview',
  weeks: 'Weekly notes',
  steps: 'To-dos',
  aiReviews: 'AI reviews',
  reviews: 'Reviews',
  settings: 'Settings',
  photos: 'Photos',
  questions: 'Questions asked',
  bankLines: 'Bank and card lines',
  statements: 'Statements brought in',
  ideaMaps: 'Maps of your ideas',
  investLines: 'Trading 212 trades, dividends and interest',
  investSummaries: 'Trading 212 statement totals',
  auditLog: 'Notes of receipt corrections',
  products: 'Products you listed or joined',
  bills: 'Bills and subscriptions',
  budgets: 'Monthly budgets',
  noted: 'Payments you noted',
  documents: 'Documents',
  documentFiles: 'Document files',
}
