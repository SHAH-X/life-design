import { expect, type Page, type Route, test } from '@playwright/test'
import { RECEIPTS } from '../fixtures/receipts'
import { backupWith, freeWriting, restoreBackup } from './seed'

// Ask (v0.18; reached from the top of Logs since v0.39.0, owner 2026-11-20: "the Ask section is not used enough, maybe it can be merged with logs") in WebKit: a question about the journal, answered with your AI on a tap. The AI service is
// a stand-in for Gemini (page.route) playing what the real one does: it asks the phone for receipts, then for a total,
// then answers with the phone's total. No real key is used and nothing leaves the test. Fictional receipts.

const SATURDAY = new Date(2026, 9, 24, 20, 0)
const KEY = 'AIza_test_abcd'
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }
const QUESTION = 'What groceries did I buy this month?'

type Message = { role: string; content?: string | null; tool_call_id?: string }
const toolCall = (id: string, name: string, args: object) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })

/** Stands in for Gemini: lists a model, then plays the tool-calling turns of one question. */
async function fakeGemini(page: Page) {
  const sent: { auth: string | null; body: { tools?: unknown[]; messages?: Message[] } }[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const json = (body: object) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) })
    if (request.url().endsWith('/models')) return json({ data: [{ id: 'models/gemini-2.5-flash' }, { id: 'models/text-embedding-004' }] })
    const body = JSON.parse(request.postData() ?? '{}') as { tools?: unknown[]; messages?: Message[] }
    sent.push({ auth: request.headers().authorization ?? null, body })
    const last = body.messages!.at(-1)!
    if (last.role === 'user') return json({ choices: [{ message: { content: null, tool_calls: [toolCall('a', 'find_receipts', { from: '2026-10-01', to: '2026-10-31' })] } }] })
    if (last.tool_call_id === 'a') return json({ choices: [{ message: { content: null, tool_calls: [toolCall('b', 'sum', { item_ids: ['p1:0', 'p1:4'] })] } }] })
    const total = (JSON.parse(last.content ?? '{}') as { total: string }).total
    return json({ choices: [{ message: { content: `From Greenleaf Market [r:p1]: oat milk and eggs came to ${total}.` } }] })
  })
  return sent
}

const receiptEntry = (id: string, photoId: string, receipt: string, daysAgo: number) => ({
  ...freeWriting(id, '', daysAgo, SATURDAY),
  photos: [{ id: photoId, text: RECEIPTS.find((r) => r.id === receipt)!.text }],
})

async function restoreReceipts(page: Page, path: string) {
  await restoreBackup(page, path, backupWith({ entries: [receiptEntry('e1', 'p1', 'greenleaf', 12), receiptEntry('e2', 'p2', 'pharmacy', 5)] }, SATURDAY))
}

async function setUpGemini(page: Page) {
  await page.goto('./#/more/ai')
  await page.getByRole('radio', { name: /Gemini/ }).check()
  await page.getByLabel('API key').fill(KEY)
  await page.getByRole('button', { name: 'Check key' }).click()
  await expect(page.getByText('Key saved on this phone only · ends abcd')).toBeVisible()
}

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(SATURDAY)
})

test('Ask is no tab of its own: the dock has five, Logs opens Ask, and Ask goes back to Logs', async ({ page }) => {
  await page.goto('./#/entries')
  const dock = page.getByRole('navigation', { name: 'Main' })
  await expect(dock.getByRole('link')).toHaveText(['Today', 'Logs', 'To do', 'Money', 'Insights', 'More'])
  await page.getByRole('link', { name: 'Ask your journal' }).click()
  await expect(page).toHaveURL(/#\/ask$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Ask' })).toBeVisible()
  // Logs is the tab it sits under, so it is the one marked as here.
  await expect(dock.locator('a[aria-current="page"]')).toHaveText('Logs')
  await page.getByRole('link', { name: 'Back to Logs' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Logs' })).toBeVisible()
})

test('Ask is reached from Logs: a question is asked on a tap, answered with the phone’s total, and kept with what was sent', async ({ page }, testInfo) => {
  const sent = await fakeGemini(page)
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await setUpGemini(page)

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Logs' }).click()
  await page.getByRole('link', { name: 'Ask your journal' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ask' })).toBeVisible()
  // The composer is an opaque card with a serif label (it was a tinted box).
  const composer = page.getByRole('region', { name: 'Ask your journal' })
  expect(await composer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 253, 249)')
  expect(await composer.locator('label.question-text').evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/New York|Georgia|serif/)
  await page.getByLabel('What would you like to know?').fill(QUESTION)
  await expect(page.getByText('Sends your question, and the receipts and entries it needs, to Gemini.')).toBeVisible()
  expect(sent).toEqual([]) // nothing until the tap
  await page.getByRole('button', { name: 'Ask', exact: true }).click()

  // Oat milk 1.45 + eggs 2.10, added up by the phone.
  const answer = page.getByRole('region', { name: 'Answer' })
  await expect(answer.getByText('From Greenleaf Market: oat milk and eggs came to £3.55.')).toBeVisible()
  await expect(answer.getByRole('heading', { name: QUESTION })).toBeVisible()
  // The answer is read in serif at 1.125rem / 1.6; the question above it is a 1.25rem heading.
  const type = await answer.evaluate((el) => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const text = getComputedStyle(el.querySelector('.plain-markdown')!)
    const head = getComputedStyle(el.querySelector('h2')!)
    return { family: text.fontFamily, size: parseFloat(text.fontSize) / rem, line: parseFloat(text.lineHeight) / parseFloat(text.fontSize), head: parseFloat(head.fontSize) / rem }
  })
  expect(type.family).toMatch(/New York|Georgia|serif/)
  expect(type.size).toBeCloseTo(1.125, 2)
  expect(type.line).toBeCloseTo(1.6, 2)
  expect(type.head).toBeCloseTo(1.25, 2)
  await expect(answer.getByText(/came from the AI, not from the phone/)).toHaveCount(0)
  expect(sent).toHaveLength(3)
  for (const s of sent) {
    expect(s.auth).toBe(`Bearer ${KEY}`)
    expect(s.body.tools).toHaveLength(4)
  }
  await answer.getByText('What was sent').click()
  await expect(answer.getByText('2 receipts from 2026-10-01 to 2026-10-31')).toBeVisible()
  await answer.getByRole('button', { name: /2026-10-12/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()

  // Kept: after a reload it's under Earlier, and still opens to its answer.
  await page.reload()
  const earlier = page.getByRole('region', { name: 'Earlier questions' })
  expect(await earlier.locator('li.card').first().evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('20px')
  await earlier.locator('summary', { hasText: QUESTION }).click()
  await expect(earlier.getByText('From Greenleaf Market: oat milk and eggs came to £3.55.')).toBeVisible()
})

test('spending by shop is the phone’s; an amount the AI wrote itself is pointed out under the answer', async ({ page }, testInfo) => {
  // This stand-in asks for October by shop, then gives the phone's two totals and a sum of its own, wrong
  // (14.20 + 14.73 is 28.93, which the phone gave as the month's total).
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const json = (body: object) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) })
    if (request.url().endsWith('/models')) return json({ data: [{ id: 'models/gemini-2.5-flash' }] })
    const last = (JSON.parse(request.postData() ?? '{}') as { messages: Message[] }).messages.at(-1)!
    if (last.role === 'user') return json({ choices: [{ message: { content: null, tool_calls: [toolCall('a', 'spend_by_shop', { from: '2026-10-01', to: '2026-10-31' })] } }] })
    const october = (JSON.parse(last.content ?? '{}') as { months: { shops: { shop: string; total: string }[] }[] }).months[0]!
    const said = october.shops.map((s) => `${s.total} at ${s.shop}`).join(' and ')
    return json({ choices: [{ message: { content: `In October: ${said} [r:p1] [r:p2], 28.39 in all.` } }] })
  })
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await setUpGemini(page)
  await page.goto('./#/ask')
  await page.getByLabel('What would you like to know?').fill('What did I spend at each shop this month?')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()

  const answer = page.getByRole('region', { name: 'Answer' })
  await expect(answer.getByText('In October: £14.73 at Corner Pharmacy and £14.20 at Greenleaf Market, 28.39 in all.')).toBeVisible()
  await expect(answer.getByText('28.39 came from the AI, not from the phone: check it.')).toBeVisible()
  await answer.getByText('What was sent').click()
  await expect(answer.getByText('Spending by shop and month: 2 receipts from 2026-10-01 to 2026-10-31')).toBeVisible()
})

// A table came back as one line of pipes, with a receipt's id left in it (owner, 2026-10-25).
test('an answer with a table shows a table, and a receipt named by its bare id still opens', async ({ page }, testInfo) => {
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const json = (body: object) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) })
    if (request.url().endsWith('/models')) return json({ data: [{ id: 'models/gemini-2.5-flash' }] })
    const messages = (JSON.parse(request.postData() ?? '{}') as { messages: Message[] }).messages
    const last = messages.at(-1)!
    if (last.role === 'user') return json({ choices: [{ message: { content: null, tool_calls: [toolCall('a', 'find_receipts', { shop: 'greenleaf' })] } }] })
    const receipt = (JSON.parse(last.content ?? '{}') as { receipts: { items: { name: string; price: string }[] }[] }).receipts[0]!
    if (messages.find((m) => m.role === 'user')?.content?.includes('every column')) {
      const columns = ['Item as printed on the receipt', 'What it most likely is', 'Department', 'Aisle', 'Unit price', 'Quantity', 'Line total', 'Saving', 'Kind of food']
      const row = (i: { name: string; price: string }) => `| ${i.name} | ${i.name.toLowerCase()} | Groceries and household | Aisle twelve | ${i.price} | 1 | ${i.price} | 0.00 | Everyday basics |`
      return json({ choices: [{ message: { content: `| ${columns.join(' | ')} |\n|${columns.map(() => '---').join('|')}|\n${receipt.items.map(row).join('\n')}` } }] })
    }
    const rows = receipt.items.map((i) => `| ${i.name} | ${i.name.toLowerCase()} | ${i.price} | 1 |`).join('\n')
    return json({ choices: [{ message: { content: `Greenleaf Market receipt [p1], 12 Oct 2026:\n\n| Item (as printed) | What it is | Price | Qty |\n|---|---|---|---|\n${rows}\n\nTotal printed: 14.20.` } }] })
  })
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await setUpGemini(page)
  await page.goto('./#/ask')
  await page.getByLabel('What would you like to know?').fill('List what I bought at Greenleaf, with all details')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()

  const answer = page.getByRole('region', { name: 'Answer' })
  const table = answer.getByRole('table')
  await expect(table).toBeVisible()
  await expect(table.getByRole('columnheader')).toHaveText(['Item (as printed)', 'What it is', 'Price', 'Qty'])
  await expect(table.getByRole('row')).toHaveCount(6) // the header and five items
  await expect(table.getByRole('cell', { name: '1.45' })).toHaveCSS('text-align', 'right')
  await expect(answer.getByText('Greenleaf Market receipt, 12 Oct 2026:')).toBeVisible()
  await expect(answer).not.toContainText('|')
  await expect(answer).not.toContainText('[p1]')
  await answer.screenshot({ path: testInfo.outputPath('answer-with-a-table.png') })
  await answer.getByRole('button', { name: /2026-10-12/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()

  // A table too wide for the screen scrolls in its own box; the page never scrolls sideways.
  await page.getByLabel('What would you like to know?').fill('Greenleaf, every column you can')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  const wide = answer.locator('.md-table')
  await expect(wide.getByRole('columnheader')).toHaveCount(9)
  expect(await wide.evaluate((box) => box.scrollWidth > box.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await answer.screenshot({ path: testInfo.outputPath('answer-with-a-wide-table.png') })
})

test('Logs’ search only finds again; without an AI set up, Ask says where to set one up and sends nothing', async ({ page }, testInfo) => {
  const sent = await fakeGemini(page)
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/entries')
  await page.getByLabel('Search your logs').fill(QUESTION)
  await expect(page.getByRole('region', { name: 'Ask your journal' })).toHaveCount(0)
  await page.goto('./#/ask')
  // A card: an icon tile, one sentence and the button that goes to AI settings (it was a bare line with a link in it).
  const card = page.getByRole('region', { name: 'Set up an AI service' })
  await expect(card).toBeVisible()
  await expect(card.getByText('To ask your journal questions, set up an AI service.')).toBeVisible()
  const go = card.getByRole('link', { name: 'Set up AI' })
  await expect(go).toHaveAttribute('href', /#\/more\/ai$/)
  const look = await go.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, radius: getComputedStyle(el).borderTopLeftRadius, text: getComputedStyle(el).color }))
  expect(look).toEqual({ bg: 'rgb(54, 90, 74)', radius: '999px', text: 'rgb(255, 255, 255)' })
  expect(await card.locator('.icon-tile').count()).toBe(1)
  expect(sent).toEqual([])
})
