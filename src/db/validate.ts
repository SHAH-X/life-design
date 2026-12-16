// Shape checks for records arriving from a backup file. Anything that fails is skipped, never imported.
import { ITEM_KINDS } from '../domain/receipts'
import { isEnergy, isEngagement } from '../domain/scales'
import { PROVIDERS } from '../lib/ai'
import { isDateKey } from '../lib/dates'
import {
  type AiReview,
  type Answer,
  type Bill,
  type Noted,
  type Budget,
  type AuditEntry,
  BALANCE_AREAS,
  type BackupData,
  type BankLine,
  type InvestLine,
  type InvestSummary,
  type Day,
  type DocumentFile,
  type DocumentRecord,
  type Entry,
  type IdeaMap,
  type IkigaiItem,
  type OdysseyPlan,
  type Photo,
  type Product,
  type Question,
  type PlanVersion,
  type Review,
  type Setting,
  type StatementRecord,
  type Step,
  type TableName,
  type Views,
  type Week,
  entryDefaults,
} from './types'

type Rec = Record<string, unknown>

const isObj = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isNonEmptyStr = (x: unknown): x is string => isStr(x) && x.trim().length > 0
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isStrList = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr)
const hasTimes = (r: Rec) => isNum(r.createdAt) && isNum(r.updatedAt)
const isGauge = (x: unknown) => isNum(x) && x >= 0 && x <= 10

const ENTRY_PURPOSES: readonly unknown[] = ['know', 'calm', 'grow', 'goal', 'learn', 'joy', 'free']
const isOptional = (x: unknown, check: (y: unknown) => boolean) => x === undefined || check(x)
const isOneOf = (values: readonly unknown[]) => (x: unknown) => values.includes(x)
/** Every AI service the app offers: one list, so a new one restores wherever it's kept (a review by Gemini didn't, v0.22.1). */
const isProvider = isOneOf(Object.keys(PROVIDERS))
const isReflection = (x: unknown) => isObj(x) && isStr(x.question) && isStr(x.text)
const isIntention = (x: unknown) =>
  x === null ||
  (isObj(x) &&
    isOneOf(['differently', 'again', 'time', 'explore', 'remember'])(x.kind) &&
    isStr(x.text) &&
    isOneOf(['open', 'done', 'dropped'])(x.status) &&
    isNum(x.updatedAt))

/** Fields added in v0.8 may be missing from older files; anything present must be the right shape. */
function hasValidJournalFields(x: Rec): boolean {
  return (
    isOptional(x.kind, isOneOf(['activity', 'free'])) &&
    isOptional(x.purpose, (v) => v === null || ENTRY_PURPOSES.includes(v)) &&
    isOptional(x.energyEffect, (v) => v === null || isOneOf(['gave', 'used', 'little', 'mixed'])(v)) &&
    isOptional(x.duration, (v) => v === null || isOneOf(['minutes', 'hour', 'hours', 'day'])(v)) &&
    isOptional(x.reflections, (v) => Array.isArray(v) && v.every(isReflection)) &&
    isOptional(x.intention, isIntention) &&
    isOptional(x.take, isStr) &&
    isOptional(x.insightHidden, isBool) &&
    isOptional(x.status, isOneOf(['draft', 'done'])) &&
    isOptional(x.skipped, (v) => Array.isArray(v) && v.every(isOneOf(['engagement', 'energy']))) &&
    isOptional(x.replyTo, (v) => v === null || (isObj(v) && isNonEmptyStr(v.id) && isStr(v.question))) &&
    isOptional(x.photos, (v) => Array.isArray(v) && v.every((p) => isObj(p) && isNonEmptyStr(p.id) && (p.text === null || isStr(p.text)) && isOptional(p.textVersion, isNum) && isOptional(p.receipt, (v) => v === true) && isOptional(p.partOf, isNonEmptyStr) && isOptional(p.ai, isAiReading) && isOptional(p.items, isItemChanges) && isOptional(p.approved, isApproval) && isOptional(p.fix, isReceiptFix) && isOptional(p.extra, isExtraItems)))
  )
}

/** A photo as the AI read it (v0.18): its text, and a receipt's items with prices in minor units. */
/** The figures you approved a receipt for (step 1, 2026-11-23): its printed total (or none) and its items' sum, in minor units. */
const isApproval = (x: unknown): boolean => isObj(x) && (x.total === null || Number.isInteger(x.total)) && Number.isInteger(x.sum)

/** Your changes to a receipt's items (v0.20.18): a key, a kind from the list or none, returned or not. */
const isItemChanges = (x: unknown): boolean =>
  Array.isArray(x) &&
  x.every(
    (c) =>
      isObj(c) &&
      isNonEmptyStr(c.key) &&
      isOptional(c.kind, isOneOf(ITEM_KINDS)) &&
      isOptional(c.returned, (v) => v === true) &&
      isOptional(c.name, isNonEmptyStr) &&
      isOptional(c.price, Number.isInteger) &&
      isOptional(c.quantity, (v) => Number.isInteger(v) && (v as number) > 0) &&
      isOptional(c.removed, (v) => v === true),
  )

/** Your corrections to a receipt's shop, day and total (step 2). */
const isReceiptFix = (x: unknown): boolean =>
  isObj(x) && isOptional(x.shop, isStr) && isOptional(x.date, isDateKey) && isOptional(x.total, (v) => v === null || Number.isInteger(v))

/** The items you added to a receipt (step 2). */
const isExtraItems = (x: unknown): boolean =>
  Array.isArray(x) && x.every((i) => isObj(i) && isNonEmptyStr(i.name) && Number.isInteger(i.price) && Number.isInteger(i.quantity) && (i.quantity as number) > 0)

/** A product you listed or joined (step 3): the keys you said are one product, and the ones you said are not. */
export function isProduct(x: unknown): x is Product {
  return isObj(x) && isNonEmptyStr(x.id) && Array.isArray(x.members) && x.members.length > 0 && x.members.every(isNonEmptyStr) && Array.isArray(x.notSame) && x.notSame.every(isNonEmptyStr) && typeof x.regular === 'boolean' && isNum(x.createdAt) && isNum(x.updatedAt)
}

const TRACK_KINDS = ['renews', 'expires', 'ends', 'due', 'starts'] as const

/** A document you added (step 5): its details, never its file. */
export function isDocumentRecord(x: unknown): x is DocumentRecord {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.title) &&
    isStr(x.type) &&
    isOneOf(['pdf', 'image'])(x.kind) &&
    isStr(x.mime) &&
    Number.isInteger(x.size) &&
    (x.pages === null || (Number.isInteger(x.pages) && (x.pages as number) > 0)) &&
    (x.text === null || isStr(x.text)) &&
    Array.isArray(x.tracked) &&
    x.tracked.every((t) => isObj(t) && isDateKey(t.date) && isOneOf(TRACK_KINDS)(t.kind) && isStr(t.label)) &&
    Array.isArray(x.dismissed) &&
    x.dismissed.every(isStr) &&
    (x.billId === null || isNonEmptyStr(x.billId)) &&
    isStr(x.notes) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** A document's file (step 5): base64, byte for byte as it was added. */
export function isDocumentFile(x: unknown): x is DocumentFile {
  return isObj(x) && isNonEmptyStr(x.id) && isNonEmptyStr(x.data) && /^[A-Za-z0-9+/]+={0,2}$/.test(x.data) && isNum(x.createdAt) && isNum(x.updatedAt)
}

/** A bill or subscription you listed (step 4). */
export function isBill(x: unknown): x is Bill {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.name) &&
    isStr(x.kind) &&
    Number.isInteger(x.amount) &&
    isOneOf(['week', 'month', 'quarter', 'year'])(x.every) &&
    isDateKey(x.next) &&
    (x.renewal === null || isDateKey(x.renewal)) &&
    isStr(x.method) &&
    isStr(x.notes) &&
    (x.payee === null || isNonEmptyStr(x.payee)) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** A payment you noted (v0.65.0). */
export function isNoted(x: unknown): x is Noted {
  const ids = (list: unknown): boolean => Array.isArray(list) && list.every(isNonEmptyStr)
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isDateKey(x.date) &&
    Number.isInteger(x.amount) &&
    (x.amount as number) > 0 &&
    isNonEmptyStr(x.name) &&
    isStr(x.kind) &&
    (x.account === null || isNonEmptyStr(x.account)) &&
    isStr(x.forWho) &&
    (x.matched === null || isNonEmptyStr(x.matched)) &&
    ids(x.notThese) &&
    (x.sameAs === null || isNonEmptyStr(x.sameAs)) &&
    ids(x.notSame) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** A monthly budget for one kind of spending (step 4). */
export function isBudget(x: unknown): x is Budget {
  return isObj(x) && isNonEmptyStr(x.id) && x.kind === x.id && Number.isInteger(x.amount) && (x.amount as number) > 0 && isNum(x.createdAt) && isNum(x.updatedAt)
}

/** A note of a receipt change (step 2). */
export function isAuditEntry(x: unknown): x is AuditEntry {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isOneOf(['receipt-corrected', 'receipt-reset', 'receipt-approved', 'receipt-unapproved'])(x.kind) &&
    isNonEmptyStr(x.entryId) &&
    isNonEmptyStr(x.photoId) &&
    Array.isArray(x.changes) &&
    x.changes.every(isStr) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

function isAiReading(x: unknown): boolean {
  if (!isObj(x) || !isStr(x.by) || !isNum(x.at) || !isStr(x.text) || !isStr(x.description) || !isOptional(x.version, isNum) || !isOptional(x.tries, isNum)) return false
  if (x.receipt === null) return true
  const r = x.receipt
  return (
    isObj(r) &&
    isStr(r.shop) &&
    (r.date === null || isDateKey(r.date)) &&
    isStr(r.currency) &&
    (r.total === null || Number.isInteger(r.total)) &&
    isOptional(r.points, (v) => Number.isInteger(v) && (v as number) > 0) &&
    Array.isArray(r.items) &&
    r.items.every((i) => isObj(i) && isStr(i.name) && isOptional(i.plain, isStr) && Number.isInteger(i.price) && Number.isInteger(i.quantity) && isOptional(i.kind, isOneOf(ITEM_KINDS)))
  )
}

/** A line of a statement brought in (v0.20): money in whole pence, a real date. */
export function isBankLine(x: unknown): x is BankLine {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.account) &&
    isDateKey(x.date) &&
    Number.isInteger(x.amount) &&
    isStr(x.description) &&
    isStr(x.type) &&
    (x.balance === null || Number.isInteger(x.balance)) &&
    typeof x.adds === 'boolean' &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** A line of Trading 212's own account (v0.36.0): money in whole pence, a real day. */
export function isInvestLine(x: unknown): x is InvestLine {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.account) &&
    isOneOf(['trade', 'dividend', 'interest'] as const)(x.kind) &&
    isDateKey(x.date) &&
    isStr(x.at) &&
    isStr(x.instrument) &&
    isOneOf(['', 'Buy', 'Sell'] as const)(x.direction) &&
    isStr(x.orderId) &&
    Number.isInteger(x.value) &&
    Number.isInteger(x.fxFee) &&
    Number.isInteger(x.fees) &&
    (x.result === null || Number.isInteger(x.result)) &&
    Number.isInteger(x.tax) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** What a Trading 212 statement totalled (v0.36.0). */
export function isInvestSummary(x: unknown): x is InvestSummary {
  const pence = (v: unknown) => v === null || Number.isInteger(v)
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.account) &&
    isDateKey(x.from) &&
    isDateKey(x.to) &&
    pence(x.accountValue) &&
    pence(x.openResult) &&
    pence(x.openResultChange) &&
    Array.isArray(x.mismatches) &&
    x.mismatches.every(isStr) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** A statement brought in (v0.20). */
export function isStatementRecord(x: unknown): x is StatementRecord {
  return isObj(x) && isNonEmptyStr(x.id) && isNonEmptyStr(x.account) && isDateKey(x.from) && isDateKey(x.to) && Number.isInteger(x.lines) && isNum(x.createdAt) && isNum(x.updatedAt)
}

/** A question asked of the journal, with its answer (v0.18). */
export function isQuestion(x: unknown): x is Question {
  const strings = (v: unknown) => Array.isArray(v) && v.every(isStr)
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isStr(x.question) &&
    isStr(x.answer) &&
    isObj(x.cited) &&
    strings(x.cited.receipts) &&
    strings(x.cited.entries) &&
    Array.isArray(x.sent) &&
    x.sent.every((s) => isObj(s) && isStr(s.label) && isStr(s.text)) &&
    isProvider(x.provider) &&
    isStr(x.model) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

/** A photo: a JPEG, base64, with its size (v0.16). */
export function isPhoto(x: unknown): x is Photo {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.entryId) &&
    x.type === 'image/jpeg' &&
    isNum(x.width) &&
    isNum(x.height) &&
    isNonEmptyStr(x.data) &&
    /^[A-Za-z0-9+/]+=*$/.test(x.data) &&
    isNum(x.createdAt) &&
    isNum(x.updatedAt)
  )
}

export function isEntry(x: unknown): x is Entry {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isDateKey(x.date) &&
    (x.part === 'morning' || x.part === 'afternoon' || x.part === 'evening') &&
    // Free writing has no activity; everything else needs one.
    (x.kind === 'free' ? isStr(x.activity) : isNonEmptyStr(x.activity)) &&
    hasValidJournalFields(x) &&
    isEngagement(x.engagement) &&
    isEnergy(x.energy) &&
    isBool(x.flow) &&
    isStrList(x.where) &&
    isStrList(x.people) &&
    isStrList(x.objects) &&
    (x.during === undefined || isStrList(x.during)) && // files from before v0.5 have no feeling words
    (x.after === undefined || isStrList(x.after)) &&
    isStr(x.note) &&
    (x.source === 'evening' || x.source === 'quick' || x.source === 'import') &&
    hasTimes(x)
  )
}

export function isDay(x: unknown): x is Day {
  return isObj(x) && isDateKey(x.date) && isStr(x.smallJoy) && hasTimes(x)
}

const ANSWER_PURPOSES: readonly unknown[] = ['know', 'calm', 'grow', 'goal', 'learn', 'joy', 'pattern']

export function isAnswer(x: unknown): x is Answer {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isDateKey(x.date) &&
    isNonEmptyStr(x.promptId) &&
    ANSWER_PURPOSES.includes(x.purpose) &&
    isNonEmptyStr(x.question) &&
    isStr(x.text) &&
    hasTimes(x)
  )
}

export function isIkigaiItem(x: unknown): x is IkigaiItem {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.text) &&
    isBool(x.love) &&
    isBool(x.goodAt) &&
    isBool(x.worldNeeds) &&
    isBool(x.paidFor) &&
    isStrList(x.linkedActivities) &&
    isStr(x.notes) &&
    hasTimes(x)
  )
}

const NEED_VALUES: readonly unknown[] = ['time', 'money', 'skills', 'people']

export function isOdysseyPlan(x: unknown): x is OdysseyPlan {
  if (!isObj(x)) return false
  const g = x.gauges
  return (
    isNonEmptyStr(x.id) &&
    (x.slot === 1 || x.slot === 2 || x.slot === 3) &&
    isStr(x.title) &&
    isStr(x.description) &&
    Array.isArray(x.years) &&
    x.years.length <= 5 &&
    x.years.every(isStrList) &&
    isStrList(x.questions) &&
    // v1's 0–10 gauges: kept when present, never required (Phase 3a asks in words instead)
    (g === undefined || (isObj(g) && isGauge(g.resources) && isGauge(g.likability) && isGauge(g.confidence) && isGauge(g.coherence))) &&
    (x.feelings === undefined || isStrList(x.feelings)) && // files from before v0.6 have no word answers
    (x.needs === undefined || (Array.isArray(x.needs) && x.needs.every((n) => NEED_VALUES.includes(n)))) &&
    (x.needsNote === undefined || isStr(x.needsNote)) &&
    (x.fit === undefined || isStr(x.fit)) &&
    (x.writtenAt === undefined || x.writtenAt === null || isNum(x.writtenAt)) &&
    isStr(x.notes) &&
    hasTimes(x)
  )
}

export function isPlanVersion(x: unknown): x is PlanVersion {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.planId) &&
    (x.slot === 1 || x.slot === 2 || x.slot === 3) &&
    isNum(x.savedAt) &&
    isOdysseyPlan(x.plan) &&
    hasTimes(x)
  )
}

export function isViews(x: unknown): x is Views {
  return isObj(x) && isNonEmptyStr(x.id) && isStr(x.workview) && isStr(x.lifeview) && isStr(x.coherence) && hasTimes(x)
}

function isAeiouNote(x: unknown): boolean {
  return (
    isObj(x) &&
    (x.entryId === null || isNonEmptyStr(x.entryId)) &&
    isStr(x.activities) &&
    isStr(x.environments) &&
    isStr(x.interactions) &&
    isStr(x.objects) &&
    isStr(x.users) &&
    (x.why === undefined || isStr(x.why)) // files from before v0.4 have no "why"
  )
}

export function isReview(x: unknown): x is Review {
  if (!isObj(x) || !isObj(x.balance)) return false
  const balance = x.balance
  return (
    isNonEmptyStr(x.id) &&
    isDateKey(x.periodStart) &&
    isDateKey(x.periodEnd) &&
    x.periodStart <= x.periodEnd &&
    BALANCE_AREAS.every((area) => balance[area] === null || isGauge(balance[area])) &&
    isAeiouNote(x.best) &&
    isAeiouNote(x.worst) &&
    (x.alive === undefined || x.alive === null || BALANCE_AREAS.includes(x.alive as never)) &&
    (x.neglected === undefined || x.neglected === null || BALANCE_AREAS.includes(x.neglected as never)) &&
    (x.balanceWhy === undefined || isStr(x.balanceWhy)) &&
    isStr(x.reflection) &&
    isStr(x.takeaway) &&
    (x.completedAt === null || isNum(x.completedAt)) &&
    hasTimes(x)
  )
}

export function isWeek(x: unknown): x is Week {
  return isObj(x) && isDateKey(x.id) && isStr(x.carry) && hasTimes(x)
}

export function isStep(x: unknown): x is Step {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isNonEmptyStr(x.text) &&
    isStr(x.when) &&
    isOneOf(['once', 'ongoing'])(x.kind) &&
    isOneOf(['active', 'done', 'stopped'])(x.status) &&
    isStrList(x.entryIds) &&
    isStr(x.activity) &&
    isOptional(x.due, isDateKey) &&
    isOptional(x.list, isNonEmptyStr) &&
    isOptional(x.priority, isOneOf(['high', 'medium', 'low'])) &&
    isOptional(x.repeat, isOneOf(['week', 'month'])) &&
    isOptional(x.next, isNonEmptyStr) &&
    isOptional(x.someday, (v) => v === true) &&
    (x.finishedAt === null || isNum(x.finishedAt)) &&
    hasTimes(x)
  )
}

export function isAiReview(x: unknown): x is AiReview {
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isDateKey(x.start) &&
    isDateKey(x.end) &&
    isStr(x.focus) &&
    isProvider(x.provider) &&
    isNonEmptyStr(x.model) &&
    isNonEmptyStr(x.text) &&
    hasTimes(x)
  )
}

/** A map of your ideas (v0.23): every idea, link and count in its shape, or it's left out. */
export function isIdeaMap(x: unknown): x is IdeaMap {
  const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 0
  const isIdea = (i: unknown) => isObj(i) && isNonEmptyStr(i.id) && isNonEmptyStr(i.label) && isOneOf(['weighs', 'helps', 'idea'])(i.kind) && isStrList(i.entryIds)
  const isLink = (l: unknown) => isObj(l) && isNonEmptyStr(l.from) && isNonEmptyStr(l.to) && isStr(l.words) && isNonEmptyStr(l.entryId) && isStr(l.quote)
  return (
    isObj(x) &&
    isNonEmptyStr(x.id) &&
    isOneOf(['30', '90', 'all'])(x.range) &&
    isDateKey(x.start) &&
    isDateKey(x.end) &&
    Array.isArray(x.ideas) &&
    x.ideas.every(isIdea) &&
    Array.isArray(x.links) &&
    x.links.every(isLink) &&
    isObj(x.dropped) &&
    isCount(x.dropped.ideas) &&
    isCount(x.dropped.links) &&
    isCount(x.dropped.cut) &&
    isCount(x.entryCount) &&
    isObj(x.sent) &&
    isStr(x.sent.instructions) &&
    isStr(x.sent.data) &&
    isProvider(x.provider) &&
    isNonEmptyStr(x.model) &&
    hasTimes(x)
  )
}

export function isSetting(x: unknown): x is Setting {
  return isObj(x) && isNonEmptyStr(x.key) && 'value' in x && isNum(x.updatedAt)
}

export const VALIDATORS: { [K in TableName]: (x: unknown) => x is BackupData[K][number] } = {
  entries: isEntry,
  days: isDay,
  answers: isAnswer,
  ikigaiItems: isIkigaiItem,
  odysseyPlans: isOdysseyPlan,
  planVersions: isPlanVersion,
  views: isViews,
  weeks: isWeek,
  steps: isStep,
  aiReviews: isAiReview,
  reviews: isReview,
  settings: isSetting,
  photos: isPhoto,
  questions: isQuestion,
  bankLines: isBankLine,
  statements: isStatementRecord,
  ideaMaps: isIdeaMap,
  investLines: isInvestLine,
  investSummaries: isInvestSummary,
  auditLog: isAuditEntry,
  products: isProduct,
  bills: isBill,
  budgets: isBudget,
  noted: isNoted,
  documents: isDocumentRecord,
  documentFiles: isDocumentFile,
}

/** Fills in fields that older files don't have yet, after validation. */
function normalizePlan(plan: OdysseyPlan): OdysseyPlan {
  return {
    ...plan,
    feelings: plan.feelings ?? [],
    needs: plan.needs ?? [],
    needsNote: plan.needsNote ?? '',
    fit: plan.fit ?? '',
    writtenAt: plan.writtenAt !== undefined ? plan.writtenAt : plan.title || plan.description ? plan.updatedAt : null,
  }
}

export function normalizeRecord(table: TableName, record: unknown): unknown {
  if (table === 'odysseyPlans') return normalizePlan(record as OdysseyPlan)
  if (table === 'planVersions') {
    const version = record as PlanVersion
    return { ...version, plan: normalizePlan(version.plan) }
  }
  if (table === 'entries') {
    const entry = record as Entry
    const filled = { ...entryDefaults(), ...entry }
    for (const [key, value] of Object.entries(entryDefaults())) if (filled[key as keyof Entry] === undefined) Object.assign(filled, { [key]: value })
    return { ...filled, during: entry.during ?? [], after: entry.after ?? [] }
  }
  if (table !== 'reviews') return record
  const review = record as Review
  return {
    ...review,
    alive: review.alive ?? null,
    neglected: review.neglected ?? null,
    balanceWhy: review.balanceWhy ?? '',
    best: { ...review.best, why: review.best.why ?? '' },
    worst: { ...review.worst, why: review.worst.why ?? '' },
  }
}
