import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureAiReadings, nextTryIn, photoReaderSettings, readOnePhoto, waitingForAi } from '../../src/db/aiReading'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import type { Entry, Photo } from '../../src/db/types'
import { AI_READING_INSTRUCTIONS, amount, dueForAi, looksLikeReceipt, MAX_TRIES, notReadYet, PARTS_INSTRUCTION, parseAiReading, READING_VERSION } from '../../src/domain/aiReading'
import { photoTexts } from '../../src/domain/search'
import { receiptsAndCopies, receiptsOf } from '../../src/domain/shopping'
import { photoReader } from '../../src/features/photos/photoReader'
import { AiError, readPhotoWithAi } from '../../src/lib/ai'
import { toBase64 } from '../../src/lib/photo'
import { areaEntry } from '../fixtures/areas'
import { RECEIPTS, RECEIPTS_UNSEEN } from '../fixtures/receipts'

// Fictional example data. A "photo" is a few made-up bytes; a stand-in AI says what it reads in each.

const BY = 'Gemini · gemini-test'
const receiptReply = JSON.stringify({
  receipt: true,
  shop: 'Greenleaf Market',
  date: '2026-10-12',
  currency: '£',
  items: [
    { name: 'Oat milk', price: '1.45', quantity: 1, kind: 'dairy and eggs' },
    { name: 'Eggs', price: '£2.10', quantity: 1, kind: 'Eggs' },
    { name: 'Promo saving', price: -0.5 },
    { name: '', price: '9.99' },
    { name: 'No price' },
  ],
  total: '3.05',
  text: 'GREENLEAF MARKET\nOat milk 1.45',
})

describe('AI_READING_INSTRUCTIONS: how the AI is asked to read a photo', () => {
  it('says a printed date is read day first, so "24.11.26" is 24 November 2026 (owner, 2026-11-25: the AI read it as 26 Nov 2024)', () => {
    expect(AI_READING_INSTRUCTIONS).toContain('day first')
    expect(AI_READING_INSTRUCTIONS).toContain('"24.11.26" is 24 November 2026')
  })
  it('asks for a receipt, each item with its plain name and its kind', () => {
    expect(AI_READING_INSTRUCTIONS).toContain(
      'If it is a receipt, reply: {"receipt": true, "shop": "the shop", "date": "YYYY-MM-DD or null", "currency": "£, $, € or empty", "items": [{"name": "the item as printed, its codes left out", "plain": "what it is, in plain words", "price": "1.73", "quantity": 1, "kind": "Dairy and eggs"}], "total": "the total paid, or null", "text": "all the text you can read, line by line"}.',
    )
  })

  // Owner, 2026-12-06: the names were too general (a kind of cheese as "cheese", no brand or count).
  it('asks for the brand, variety, size and count that are printed, and never one that is not', () => {
    expect(AI_READING_INSTRUCTIONS).toContain('keep every brand, variety, size and count that is printed')
    expect(AI_READING_INSTRUCTIONS).toContain('Never add a brand, size or count that is not printed.')
  })

  it('asks what each item most likely is, in plain words, and as printed when unsure', () => {
    expect(AI_READING_INSTRUCTIONS).toContain(
      'Give each item a plain name too: what it most likely is, in plain words ("GRK YOG 4PK" is "Greek yoghurt, 4 pack"); if you are not sure, the name as printed, adding nothing.',
    )
  })

  it('gives every kind from the fixed list, and Other when unsure', () => {
    expect(AI_READING_INSTRUCTIONS).toContain(
      'Give each item the kind it most likely is, written exactly as one of: Fruit and veg, Meat and fish, Dairy and eggs, Bread and bakery, Cupboard, Frozen, Drinks, Snacks and sweets, Alcohol, Household, Toiletries and health, Baby and toddler, Clothes and shoes, Other. If you are not sure, Other.',
    )
  })

  it('says what goes under Baby and toddler, so infant formula is not filed as dairy (v0.20.37)', () => {
    expect(AI_READING_INSTRUCTIONS).toContain('Baby and toddler is for infant formula and baby milk, baby food, nappies, wipes and anything made for a baby or toddler, even when it is food or a toiletry.')
  })

  it('asks for the day it was bought, never a refund, expiry, collection or delivery day', () => {
    expect(AI_READING_INSTRUCTIONS).toContain('The date is when it was bought: never a refund, exchange, expiry, collection or delivery date; null if the photo shows none.')
  })

  it('asks for anything else as Markdown, laid out as printed: headings, lists, tables, and code named by its language', () => {
    expect(AI_READING_INSTRUCTIONS).toContain('"text": "what is printed on it, as Markdown"')
    expect(AI_READING_INSTRUCTIONS).toMatch(/a heading as a # heading, a list as - items, a table as a Markdown table/)
    expect(AI_READING_INSTRUCTIONS).toMatch(/code in a ``` block named by its language, its lines and indents exactly as printed/)
  })

  it('holds a chart to the values printed on it: nothing read between gridlines, guessed, worked out or foretold', () => {
    expect(AI_READING_INSTRUCTIONS).toMatch(/"text" gives only the values printed on it/)
    expect(AI_READING_INSTRUCTIONS).toMatch(/Never estimate a value from where a line, bar, candle or point sits, between gridlines or between labels/)
    expect(AI_READING_INSTRUCTIONS).toMatch(/never guess, round or work anything out/)
    expect(AI_READING_INSTRUCTIONS).toMatch(/say nothing of trends, forecasts or advice/)
  })
})

describe('parseAiReading: what is kept of the AI’s reply', () => {
  it('keeps a Markdown reading as written: its lines, indents, blank lines, tables and code', () => {
    const markdown = '# Retry helper\n\n```ts\nfunction retry(n: number) {\n  return { tries: n }\n}\n```\n\n| Setting | Value |\n|---|---|\n| tries | 3 |'
    const reply = JSON.stringify({ receipt: false, description: 'A screenshot of TypeScript code', text: `\n${markdown}\n ` })
    expect(parseAiReading(reply, BY, 1)).toEqual({ by: BY, at: 1, text: markdown, description: 'A screenshot of TypeScript code', receipt: null })
    expect(parseAiReading(`\`\`\`json\n${reply}\n\`\`\``, BY, 1)?.text).toBe(markdown)
  })

  it('keeps a receipt’s items with a name and a price, in pence, and a kind from the list; a saving is negative', () => {
    expect(parseAiReading(receiptReply, BY, 7)).toEqual({
      by: BY,
      at: 7,
      text: 'GREENLEAF MARKET\nOat milk 1.45',
      description: '',
      receipt: {
        shop: 'Greenleaf Market',
        date: '2026-10-12',
        currency: '£',
        items: [
          // "dairy and eggs" is a kind on the list, as it's written there; "Eggs" isn't one, so it's dropped.
          { name: 'Oat milk', price: 145, quantity: 1, kind: 'Dairy and eggs' },
          { name: 'Eggs', price: 210, quantity: 1 },
          { name: 'Promo saving', price: -50, quantity: 1 },
        ],
        total: 305,
      },
    })
  })

  it('keeps the plain name your AI gave each item, trimmed; anything but words is dropped', () => {
    const reply = JSON.stringify({
      receipt: true,
      shop: 'M&S',
      date: '2026-10-12',
      currency: '£',
      items: [
        { name: 'GRK YOG 4PK', plain: ' Greek yoghurt, 4 pack ', price: '2.25', quantity: 1 },
        { name: 'Bananas', plain: 7, price: '0.95' },
        { name: 'Tea', plain: '', price: '1.00' },
      ],
      total: '4.20',
      text: '',
    })
    expect(parseAiReading(reply, BY, 1)?.receipt?.items).toEqual([
      { name: 'GRK YOG 4PK', plain: 'Greek yoghurt, 4 pack', price: 225, quantity: 1 },
      { name: 'Bananas', price: 95, quantity: 1 },
      { name: 'Tea', price: 100, quantity: 1 },
    ])
  })

  it('reads JSON wrapped in words or a code block, keeps a photo’s description, and gives up on nonsense', () => {
    expect(parseAiReading('Here it is:\n```json\n{"receipt": false, "description": "A whiteboard with goals", "text": "Q4 goals"}\n```', BY, 1)).toMatchObject({
      description: 'A whiteboard with goals',
      text: 'Q4 goals',
      receipt: null,
    })
    expect(parseAiReading('I cannot read this.', BY, 1)).toBeNull()
    expect(parseAiReading('{"receipt": true, "items": []}', BY, 1)).toBeNull()
    expect(parseAiReading('{"receipt": true, "date": "16th Aug", "items": [{"name": "Tea", "price": "1.00"}]}', BY, 1)?.receipt?.date).toBeNull()
  })

  it('reads amounts as the phone writes them', () => {
    expect([amount('£1.73'), amount('1,20'), amount(-0.5), amount('12'), amount('1.2'), amount('abc'), amount(null)]).toEqual([173, 120, -50, 1200, 120, null, null])
  })
})

describe('what the AI read, used', () => {
  const photoEntry = (id: string, photo: Entry['photos'][number]): Entry => ({ ...areaEntry({ id, text: '', expect: [] }, '2026-10-20'), photos: [photo] })

  it('a receipt is as the AI read it, but whether it adds up is the phone’s to say', () => {
    const reading = parseAiReading(receiptReply, BY, 7)!
    const [receipt] = receiptsOf([photoEntry('e1', { id: 'p1', text: 'GREENLEAF MARKET\nTOTAL 3.05', ai: reading })])
    expect(receipt).toMatchObject({ id: 'p1', shop: 'Greenleaf Market', date: '2026-10-12', total: 305, adds: true, currency: '£' })
    const claimsTooMuch = { ...reading, receipt: { ...reading.receipt!, total: 999 } }
    // Held back from every sum until approved (step 1), but still read, and still says it doesn't add up.
    const odd = receiptsAndCopies([photoEntry('e1', { id: 'p1', text: null, ai: claimsTooMuch })])
    expect([odd.receipts, odd.held.map((r) => [r.id, r.adds])]).toEqual([[], [['p1', false]]])
  })

  it('search and meaning read the AI’s text and description, else the phone’s text', () => {
    const ai = parseAiReading('{"receipt": false, "description": "A whiteboard with goals", "text": "Q4 goals"}', BY, 1)!
    expect(photoTexts(photoEntry('e1', { id: 'p1', text: 'Q4 g0als', ai }))).toEqual(['A whiteboard with goals\nQ4 goals'])
    expect(photoTexts(photoEntry('e2', { id: 'p2', text: 'Q4 g0als' }))).toEqual(['Q4 g0als'])
  })

  it('search and meaning find a receipt by the plain names its items were given, when they differ from the printed ones', () => {
    const reply = { receipt: true, shop: 'M&S', items: [{ name: 'GRK YOG 4PK', plain: 'Greek yoghurt, 4 pack', price: '2.25' }, { name: 'Bananas', plain: 'Bananas', price: '0.95' }], total: '3.20', text: 'M&S\nGRK YOG 4PK 2.25\nBananas 0.95' }
    const ai = parseAiReading(JSON.stringify(reply), BY, 1)!
    expect(photoTexts(photoEntry('e1', { id: 'p1', text: null, ai }))).toEqual(['M&S\nGRK YOG 4PK 2.25\nBananas 0.95\nGreek yoghurt, 4 pack'])
  })

  it('a photo goes by itself when the phone takes it for a receipt, or its text shows a total and another amount (v0.25.0)', () => {
    expect(looksLikeReceipt(RECEIPTS.find((r) => r.id === 'greenleaf')!.text)).toBe(true)
    // Owner, 2026-11-07: "read for all kind of places and all types of purchases": a layout the phone's rules can't
    // read goes all the same, and your AI says whether it's a receipt.
    expect(looksLikeReceipt('CITY CAR PARK\nTariff 2 hours\nAmount due £3.50\nPaid by card £3.50')).toBe(true)
    expect(looksLikeReceipt('7.25\nHalloumi Wrap\n10.40 Chicken Burger\n17.65 Eat In Total')).toBe(true)
    // A total on the line under its amount, or over it.
    expect(looksLikeReceipt('Tickets 2 x 9.00\n18.00\nTOTAL\nCard')).toBe(true)
    // A total and nothing else, a note, a page: never.
    expect(looksLikeReceipt('Total: £4.50')).toBe(false)
    expect(looksLikeReceipt(RECEIPTS.find((r) => r.id === 'note')!.text)).toBe(false)
    expect(looksLikeReceipt('Q4 goals\nship the beta\ncut cloud costs by 20%\nTotal headcount 12')).toBe(false)
    expect(looksLikeReceipt(null)).toBe(false)
  })

  // Owner, 2026-11-07: "Add a receipt" in Money. You said it's a receipt, so it goes however the phone reads it.
  it('a photo you added as a receipt always goes, whatever the phone reads in it, and waits until it is read (v0.26.0)', () => {
    const unusable = (tries: number) => ({ by: BY, at: 1, text: '', description: '', receipt: null, tries })
    expect(dueForAi({ text: null, receipt: true })).toBe('new')
    expect(dueForAi({ text: 'Q4 goals\nship the beta', receipt: true })).toBe('new')
    expect(dueForAi({ text: 'EXAMPLE LTD\nPayslip\nNet pay 1050.00\nTotal deductions 150.00', receipt: true })).toBe('new')
    expect(dueForAi({ text: 'Q4 goals', receipt: true, ai: unusable(1) })).toBe('retry')
    expect(dueForAi({ text: 'Q4 goals', receipt: true, ai: unusable(MAX_TRIES) })).toBeNull()
    expect(dueForAi({ text: 'Q4 goals\nship the beta' })).toBeNull()

    // Waiting to be read: not read as a receipt by your AI or the phone, and not said to be something else.
    expect(notReadYet({ text: null, receipt: true })).toBe(true)
    expect(notReadYet({ text: 'Q4 goals', receipt: true, ai: unusable(1) })).toBe(true)
    expect(notReadYet({ text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text, receipt: true })).toBe(false)
    expect(notReadYet({ text: 'x', receipt: true, ai: { by: BY, at: 1, text: 'A note', description: 'A sticky note', receipt: null } })).toBe(false)
    expect(notReadYet({ text: null })).toBe(false)
  })

  // v0.27.0: a long receipt's part goes with its receipt, never alone, even the part with the total on it.
  it('never sends a part of a long receipt on its own', () => {
    expect(dueForAi({ text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text, partOf: 'p1' })).toBeNull()
    expect(notReadYet({ text: null, partOf: 'p1' })).toBe(false)
  })

  // Owner, 2026-11-07: a slip paid with loyalty points prints no money, so nothing read it. Made-up values.
  const POINTS_SLIP = 'EXAMPLE CHEMIST\nREDEMPTION PTS\nHay fever tablets 450\nTOTAL TO REDEEM 450 PTS\nPOINTS USED 450\nPoints to spend 120'

  it('a slip paid with loyalty points goes by itself, though it prints no money; a score with points never does (v0.25.1)', () => {
    expect(looksLikeReceipt(POINTS_SLIP)).toBe(true)
    expect(looksLikeReceipt('Quiz night\nRound one 12\nTotal 45 points')).toBe(false)
    expect(looksLikeReceipt('Loyalty card\nPoints to spend 120')).toBe(false)
  })

  it('keeps the points a slip was paid with, and never takes points for money (v0.25.1)', () => {
    expect(AI_READING_INSTRUCTIONS).toContain('Never write points as money')
    const item = { name: 'HAYFEVER TABS 30', plain: 'Hay fever tablets, 30', quantity: 1, kind: 'Toiletries and health' }
    const reply = (price: string, total: string, points: unknown = 450) => JSON.stringify({ receipt: true, shop: 'Example Chemist', date: '2026-10-20', currency: '£', points, items: [{ ...item, price }], total, text: POINTS_SLIP })
    expect(parseAiReading(reply('0.00', '0.00'), BY, 1)?.receipt).toMatchObject({ points: 450, total: 0, items: [{ name: 'HAYFEVER TABS 30', price: 0 }] })
    // An AI that writes the points as money all the same, as pounds or as pence: never £450 or £4.50 spent.
    expect(parseAiReading(reply('450', '450'), BY, 1)?.receipt).toMatchObject({ points: 450, total: 0, items: [{ price: 0 }] })
    expect(parseAiReading(reply('4.50', '4.50'), BY, 1)?.receipt).toMatchObject({ points: 450, total: 0, items: [{ price: 0 }] })
    // Part paid in money keeps its money; points that aren't a whole number above 0 are none.
    expect(parseAiReading(reply('3.00', '3.00', 200), BY, 1)?.receipt).toMatchObject({ points: 200, total: 300, items: [{ price: 300 }] })
    expect(parseAiReading(reply('3.00', '3.00', 0), BY, 1)?.receipt?.points).toBeUndefined()
    expect(parseAiReading(reply('3.00', '3.00', 'lots'), BY, 1)?.receipt?.points).toBeUndefined()
  })

  it('never sends a payslip or a bank or card statement by itself, even one the phone takes for a receipt (v0.24.4)', () => {
    expect(looksLikeReceipt('EXAMPLE LTD\nPayslip\nBasic pay 1200.00\nTax 150.00\nNet pay 1050.00\nTotal deductions 150.00')).toBe(false)
    expect(looksLikeReceipt('EXAMPLE BANK\nSort code 00-00-00 Account number 00000000\nGroceries 12.40\nRent 500.00\nTotal 512.40')).toBe(false)
    expect(looksLikeReceipt('EXAMPLE CARD\nStatement date 01/10/2026\nCoffee 3.10\nBooks 9.99\nTotal 13.09\nMinimum payment 5.00')).toBe(false)
    // Their words never keep a receipt back: a gift card's "New Balance", a refund slip's "Balance".
    for (const c of [...RECEIPTS, ...RECEIPTS_UNSEEN].filter((c) => c.expect)) expect(looksLikeReceipt(c.text), c.id).toBe(true)
  })
})

describe('readPhotoWithAi: one photo to the AI', () => {
  it('sends how to read it and the photo as a JPEG, asking for JSON back', async () => {
    let body: { response_format?: unknown; messages?: { content: { type: string; text?: string; image_url?: { url: string } }[] }[] } = {}
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"receipt": false}' } }] }), { status: 200 })
    }) as typeof fetch
    expect(await readPhotoWithAi({ provider: 'gemini', key: 'AIza_test_abcd', model: 'm', instructions: 'Read it', jpeg: 'AAAA' }, fetchImpl)).toBe('{"receipt": false}')
    expect(body.response_format).toEqual({ type: 'json_object' })
    expect(body.messages![0]!.content).toEqual([
      { type: 'text', text: 'Read it' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
    ])
  })

  it('asks Gemini to think little (reading is copying out, not reasoning); OpenAI, whose older models refuse it, gets nothing new', async () => {
    const sent: Record<string, unknown>[] = []
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)))
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"receipt": false}' } }] }), { status: 200 })
    }) as typeof fetch
    await readPhotoWithAi({ provider: 'gemini', key: 'AIza_test_abcd', model: 'gemini-3.5-flash', instructions: 'Read it', jpeg: 'AAAA' }, fetchImpl)
    await readPhotoWithAi({ provider: 'openai', key: 'sk-test_abcd', model: 'gpt-4o', instructions: 'Read it', jpeg: 'AAAA' }, fetchImpl)
    expect(sent[0]!.reasoning_effort).toBe('low')
    expect(sent[1]).not.toHaveProperty('reasoning_effort')
  })

  it('waits two minutes for a photo, and a timeout or limit is said in words about a photo, never "a shorter period"', async () => {
    vi.useFakeTimers()
    try {
      // A service that never answers, until the app gives up.
      const silent = ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))) as typeof fetch
      let failed: unknown = null
      const reading = readPhotoWithAi({ provider: 'gemini', key: 'AIza_test_abcd', model: 'm', instructions: 'Read it', jpeg: 'AAAA' }, silent).catch((error: unknown) => {
        failed = error
      })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(failed).toBeNull() // a minute isn't enough for a long receipt
      await vi.advanceTimersByTimeAsync(60_000)
      await reading
      expect(failed).toEqual(new AiError('timeout', 'No answer within two minutes. Try again in a moment.'))
    } finally {
      vi.useRealTimers()
    }
    const limited = (async () => new Response('{}', { status: 429 })) as typeof fetch
    await expect(readPhotoWithAi({ provider: 'gemini', key: 'AIza_test_abcd', model: 'm', instructions: 'Read it', jpeg: 'AAAA' }, limited)).rejects.toThrow(
      "That's more than the service allows just now. Wait a minute and try again.",
    )
  })
})

describe('photoReaderSettings: which AI reads photos', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })
  const set = (settings: Record<string, unknown>, updatedAt = 5) => phone.settings.bulkPut(Object.entries(settings).map(([key, value]) => ({ key, value, updatedAt })))
  const GROQ = { aiProvider: 'groq', aiKey: 'gsk_test_abcd', aiModel: 'openai/gpt-oss-120b' }
  const GEMINI = { aiProvider: 'gemini', aiKey: 'AIza_test_abcd', aiModel: 'gemini-2.5-flash' }

  it('a key of its own for photos: Groq for Ask and reviews, Gemini for photos', async () => {
    await set(GROQ)
    expect(await photoReaderSettings(phone)).toBeNull() // Groq's models don't read images
    await set({ photoAiProvider: 'gemini', photoAiKey: 'AIza_test_wxyz', photoAiModel: 'gemini-2.5-flash' }, 9)
    expect(await photoReaderSettings(phone)).toEqual({ provider: 'gemini', key: 'AIza_test_wxyz', model: 'gemini-2.5-flash', auto: true, keyAt: 9, own: true })
  })

  it('without one, the AI for Ask and reviews, when it reads photos', async () => {
    await set({ ...GEMINI, aiReceipts: false })
    expect(await photoReaderSettings(phone)).toEqual({ provider: 'gemini', key: 'AIza_test_abcd', model: 'gemini-2.5-flash', auto: false, keyAt: 5, own: false })
  })

  it('a refused key is said where it’s kept: Reading photos for the photo key, AI review for the other', async () => {
    const refused = (async () => new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 })) as unknown as typeof fetch
    const settings = { provider: 'gemini' as const, key: 'AIza_test_wxyz', model: 'gemini-2.5-flash' }
    const problem = (own: boolean) => photoReader({ ...settings, own }, refused).send('AAAA', 'Read it').catch((e: unknown) => e)
    expect(await problem(true)).toMatchObject({ problem: 'key', message: "The key wasn't accepted. Check it in More → Reading photos." })
    expect(await problem(false)).toMatchObject({ problem: 'key', message: "The key wasn't accepted. Check it in More → AI review." })
    expect(await problem(true)).toBeInstanceOf(AiError)
  })

  it('never a photo key for a service that can’t read photos, nor one without its model', async () => {
    await set({ ...GEMINI, photoAiProvider: 'groq', photoAiKey: 'gsk_test_abcd', photoAiModel: 'openai/gpt-oss-120b' })
    expect((await photoReaderSettings(phone))?.key).toBe('AIza_test_abcd')
    await set({ photoAiProvider: 'openai', photoAiKey: 'openai_test_efgh', photoAiModel: '' })
    expect((await photoReaderSettings(phone))?.key).toBe('AIza_test_abcd')
  })
})

describe('ensureAiReadings and readOnePhoto: sending photos, one at a time', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })

  const photo = (id: string, entryId: string): Photo => ({ id, entryId, type: 'image/jpeg', width: 10, height: 10, data: toBase64(new TextEncoder().encode(id)), createdAt: 1, updatedAt: 1 })
  const withPhotos = (id: string, photos: Entry['photos']): Entry => ({ ...areaEntry({ id, text: '', expect: [] }, '2026-10-20'), photos, updatedAt: 3 })

  it('sends receipts the AI hasn’t read, never other photos, and keeps what it read without making it an edit', async () => {
    await phone.entries.put(
      withPhotos('e1', [
        { id: 'receipt', text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text },
        { id: 'note', text: RECEIPTS.find((r) => r.id === 'note')!.text },
        { id: 'read', text: RECEIPTS.find((r) => r.id === 'cafe')!.text, ai: { ...parseAiReading(receiptReply, BY, 1)!, version: READING_VERSION } },
      ]),
    )
    await phone.photos.bulkPut([photo('receipt', 'e1'), photo('note', 'e1'), photo('read', 'e1')])
    const sent: string[] = []
    await ensureAiReadings({ by: BY, send: async (jpeg) => (sent.push(atob(jpeg)), receiptReply) }, phone)
    expect(sent).toEqual(['receipt'])
    const entry = await phone.entries.get('e1')
    expect(entry?.updatedAt).toBe(3)
    expect(entry?.photos.find((p) => p.id === 'receipt')?.ai).toMatchObject({ version: READING_VERSION, receipt: { total: 305 } })
    expect(entry?.photos.find((p) => p.id === 'note')?.ai).toBeUndefined()
  })

  // v0.27.0 (owner, 2026-11-07): a long receipt taken in parts goes as one, its parts' pictures in order.
  it('sends a receipt taken in parts as one request, its parts in order, and keeps the reading on its first photo', async () => {
    await phone.entries.put(withPhotos('e1', [{ id: 'top', text: null, receipt: true }, { id: 'middle', text: null, partOf: 'top' }, { id: 'bottom', text: 'TOTAL 3.05', partOf: 'top' }]))
    await phone.photos.bulkPut([photo('top', 'e1'), photo('middle', 'e1'), photo('bottom', 'e1')])
    const sent: { pictures: string[]; instructions: string }[] = []
    await ensureAiReadings({ by: BY, send: async (jpeg, instructions, parts = []) => (sent.push({ pictures: [jpeg, ...parts].map((p) => atob(p)), instructions }), receiptReply) }, phone)
    expect(sent.map((s) => s.pictures)).toEqual([['top', 'middle', 'bottom']])
    expect(sent[0]!.instructions).toBe(`${AI_READING_INSTRUCTIONS}\n${PARTS_INSTRUCTION}`)
    const photos = (await phone.entries.get('e1'))!.photos
    expect(photos.map((p) => [p.id, p.ai?.receipt?.total ?? null])).toEqual([['top', 305], ['middle', null], ['bottom', null]])
  })

  it('waits while a part’s picture isn’t on the phone yet; a tap under a part reads the whole receipt', async () => {
    await phone.entries.put(withPhotos('e1', [{ id: 'top', text: null, receipt: true }, { id: 'bottom', text: null, partOf: 'top' }]))
    await phone.photos.put(photo('top', 'e1'))
    const sent: string[][] = []
    const reader = { by: BY, send: async (jpeg: string, _i: string, parts: readonly string[] = []) => (sent.push([jpeg, ...parts].map((p) => atob(p))), receiptReply) }
    await ensureAiReadings(reader, phone)
    expect(sent).toEqual([])
    expect((await phone.entries.get('e1'))!.photos[0]!.ai).toBeUndefined()
    await phone.photos.put(photo('bottom', 'e1'))
    await readOnePhoto('bottom', reader, phone)
    expect(sent).toEqual([['top', 'bottom']])
    expect((await phone.entries.get('e1'))!.photos.map((p) => Boolean(p.ai))).toEqual([true, false])
  })

  it('drops a reading of a receipt whose parts changed while it was read, to read it again whole', async () => {
    await phone.entries.put(withPhotos('e1', [{ id: 'top', text: null, receipt: true }]))
    await phone.photos.bulkPut([photo('top', 'e1'), photo('bottom', 'e1')])
    // A part is added while the first photo is with the AI.
    const reader = {
      by: BY,
      send: async () => {
        await phone.entries.update('e1', { photos: [{ id: 'top', text: null, receipt: true as const }, { id: 'bottom', text: null, partOf: 'top' }] })
        return receiptReply
      },
    }
    await readOnePhoto('top', reader, phone)
    expect((await phone.entries.get('e1'))!.photos[0]!.ai).toBeUndefined()
    expect(dueForAi((await phone.entries.get('e1'))!.photos[0]!)).toBe('new')
  })

  // Owner, 2026-10-25: "keeps trying for the ones that weren't properly read … such that no one is left out".
  it('sends a receipt whose reply it couldn’t use again by itself, 3 tries in all, then leaves it for a tap', async () => {
    await phone.entries.put(withPhotos('e1', [{ id: 'receipt', text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text }]))
    await phone.photos.put(photo('receipt', 'e1'))
    let sends = 0
    const reader = { by: BY, send: async () => (sends++, 'Sorry, too blurry.') }
    for (let round = 0; round < 4; round++) await ensureAiReadings(reader, phone)
    expect(sends).toBe(3)
    expect((await phone.entries.get('e1'))?.photos[0]?.ai).toMatchObject({ text: '', description: '', receipt: null, tries: 3 })
    expect(waitingForAi((await phone.entries.toArray()))).toEqual([])
    await readOnePhoto('receipt', { by: BY, send: async () => receiptReply }, phone)
    const read = (await phone.entries.get('e1'))?.photos[0]?.ai
    expect(read?.receipt?.items).toHaveLength(3)
    expect(read?.tries).toBeUndefined()
  })

  it('keeps your changes to its items (a kind chosen, an item returned) when it is read again (v0.20.18)', async () => {
    const items = [{ key: 'Oat milk#1', kind: 'Drinks' as const, returned: true as const }]
    await phone.entries.put(withPhotos('e1', [{ id: 'receipt', text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text, items }]))
    await phone.photos.put(photo('receipt', 'e1'))
    await readOnePhoto('receipt', { by: BY, send: async () => receiptReply }, phone)
    expect((await phone.entries.get('e1'))?.photos[0]?.items).toEqual(items)
  })

  it('sends a receipt read before items had kinds or plain names again by itself, once, whatever comes back', async () => {
    const before = parseAiReading(receiptReply, BY, 1)! // kinds, but no plain names
    await phone.entries.put(withPhotos('e1', [{ id: 'old', text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text, ai: before }]))
    await phone.photos.put(photo('old', 'e1'))
    let sends = 0
    // The AI still gives no plain names: it isn't asked again for them.
    const reader = { by: BY, send: async () => (sends++, receiptReply) }
    await ensureAiReadings(reader, phone)
    await ensureAiReadings(reader, phone)
    expect(sends).toBe(1)
    expect((await phone.entries.get('e1'))?.photos[0]?.ai?.version).toBe(READING_VERSION)
  })

  it('never wipes an earlier reading with a reply it can’t use: the earlier one stays, and the try is counted', async () => {
    const before = parseAiReading(receiptReply, BY, 1)!
    await phone.entries.put(withPhotos('e1', [{ id: 'old', text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text, ai: before }]))
    await phone.photos.put(photo('old', 'e1'))
    await ensureAiReadings({ by: BY, send: async () => 'Sorry, too blurry.' }, phone)
    expect((await phone.entries.get('e1'))?.photos[0]?.ai).toEqual({ ...before, tries: 1 })
  })

  it('sends receipts never read first, then those it couldn’t read, then those read before kinds or names', async () => {
    const greenleaf = RECEIPTS.find((r) => r.id === 'greenleaf')!.text
    const blurry = { by: BY, at: 1, text: '', description: '', receipt: null, tries: 1 }
    await phone.entries.put(
      withPhotos('e1', [
        { id: 'old', text: greenleaf, ai: parseAiReading(receiptReply, BY, 1)! },
        { id: 'blurry', text: greenleaf, ai: blurry },
        { id: 'new', text: greenleaf },
        { id: 'note', text: RECEIPTS.find((r) => r.id === 'note')!.text, ai: { ...blurry, tries: 0 } },
      ]),
    )
    await phone.photos.bulkPut([photo('old', 'e1'), photo('blurry', 'e1'), photo('new', 'e1'), photo('note', 'e1')])
    expect(waitingForAi(await phone.entries.toArray())).toEqual(['new', 'blurry', 'old'])
    const sent: string[] = []
    await ensureAiReadings({ by: BY, send: async (jpeg) => (sent.push(atob(jpeg)), receiptReply) }, phone)
    expect(sent).toEqual(['new', 'blurry', 'old'])
  })

  it('waits longer after each round that leaves receipts unread: 1, 5 and 15 minutes, then every 30', () => {
    expect([0, 1, 2, 3, 4, 10].map(nextTryIn)).toEqual([1, 5, 15, 30, 30, 30].map((minutes) => minutes * 60_000))
  })

  it('passes over a receipt whose picture isn’t on the phone (not written yet, or a damaged restore) and sends the rest', async () => {
    const greenleaf = RECEIPTS.find((r) => r.id === 'greenleaf')!.text
    await phone.entries.put(withPhotos('e1', [{ id: 'missing', text: greenleaf }, { id: 'receipt', text: greenleaf }]))
    await phone.photos.put(photo('receipt', 'e1'))
    const sent: string[] = []
    await ensureAiReadings({ by: BY, send: async (jpeg) => (sent.push(atob(jpeg)), receiptReply) }, phone)
    expect(sent).toEqual(['receipt'])
  })

  it('stops at a refused key, to try again next time, keeping nothing for that photo', async () => {
    await phone.entries.put(withPhotos('e1', [{ id: 'receipt', text: RECEIPTS.find((r) => r.id === 'greenleaf')!.text }]))
    await phone.photos.put(photo('receipt', 'e1'))
    await expect(
      ensureAiReadings(
        {
          by: BY,
          send: async () => {
            throw new AiError('key')
          },
        },
        phone,
      ),
    ).rejects.toThrow(AiError)
    expect((await phone.entries.get('e1'))?.photos[0]?.ai).toBeUndefined()
  })
})
