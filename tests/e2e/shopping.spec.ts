import { expect, type Page, test } from '@playwright/test'
import { captureShareSheet, expectNoScores, sharedFile } from './helpers'
import { REFUND_SLIP } from '../fixtures/receipts'
import { backupWith, freeWriting, restoreBackup } from './seed'

/** Spending's lists of payments (v0.42.0) are folded to one row each: opens one, unless it already is (or there is none). */
async function openFold(page: Page, name: string) {
  const fold = page.getByRole('region', { name }).getByRole('button', { name: new RegExp(`^${name}`) })
  if ((await fold.count()) && (await fold.getAttribute('aria-expanded')) !== 'true') await fold.click()
}


// Money's receipts (v0.19 as the Shopping tab, part of Money from v0.20) in WebKit: what was spent, from the receipts in
// photos, worked out on the phone with no AI.
// Fictional receipts, as an AI read them (so every shop, date and price is exact). No AI is called.

const SATURDAY = new Date(2026, 9, 24, 20, 0)

type Item = [name: string, pence: number, kind?: string]
const reading = (shop: string, date: string | null, items: Item[], total?: number) => ({
  by: 'Gemini · gemini-2.5-flash',
  at: SATURDAY.getTime(),
  text: '',
  description: '',
  receipt: { shop, date, currency: '£', items: items.map(([name, price, kind]) => ({ name, price, quantity: 1, ...(kind ? { kind } : {}) })), total: total ?? items.reduce((s, [, p]) => s + p, 0) },
})

const daysBefore = (date: string) => Math.round((new Date(2026, 9, 24).getTime() - new Date(`${date}T00:00:00`).getTime()) / 86_400_000)
const receiptEntry = (id: string, date: string, ai: ReturnType<typeof reading>, more: object = {}) => ({ ...freeWriting(`e-${id}`, '', daysBefore(date), SATURDAY), photos: [{ id, text: null, ai, ...more }] })

const MILK = 'Semi Skimmed Milk 2.27L'
const ENTRIES = [
  receiptEntry('t1', '2026-09-12', reading('Tesco Express', '2026-09-12', [[MILK, 145, 'Dairy and eggs'], ['Bananas', 95, 'Fruit and veg']])),
  receiptEntry('t2', '2026-10-03', reading('TESCO', '2026-10-03', [[MILK, 145, 'Dairy and eggs'], ['Bananas', 95, 'Fruit and veg'], ['Bread', 120, 'Bread and bakery']])),
  // Its items don't reach its printed total: counted here because it was approved (step 1); the test of the gate itself has it unapproved.
  receiptEntry('a1', '2026-10-05', reading('ALDI', '2026-10-05', [['Coffee', 450, 'Drinks']], 999), { approved: { total: 999, sum: 450 } }),
  receiptEntry('t3', '2026-10-10', reading('Tesco', '2026-10-10', [['Bananas', 95, 'Fruit and veg'], ['Pasta', 80, 'Cupboard'], ['Clubcard saving', -50]])),
  receiptEntry('t4', '2026-10-17', reading('Tesco Stores Ltd', '2026-10-17', [[MILK, 165, 'Dairy and eggs'], ['Pasta', 80, 'Cupboard']])),
  // No date read: it counts on its entry's day, the 23rd. Its item has no kind: read before kinds.
  receiptEntry('j1', '2026-10-23', reading('J Sainsbury plc', null, [['Big shop', 4210]])),
]

async function restoreReceipts(page: Page, path: string) {
  await restoreBackup(page, path, backupWith({ entries: ENTRIES }, SATURDAY))
}

const line = (page: Page, text: string | RegExp) => page.locator('details.week-line > summary', { hasText: text })

test.use({ serviceWorkers: 'block', locale: 'en-GB' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(SATURDAY)
})

test('Money has its own tab, receipts and all: the month so far, next to last month by the same day, every line opening its receipts', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Money' }).click()
  await expect(page).toHaveURL(/#\/money$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Money' })).toBeVisible()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()

  // £3.60 + £9.99 (what Aldi's printed, though its items don't add up) + £1.25 + £2.45 + £42.10, added up in pence.
  await expect(page.getByRole('paragraph').filter({ hasText: /^October so far$/ })).toBeVisible()
  await expect(page.getByRole('strong')).toHaveText('£59.39 spent')
  await expect(line(page, 'Last month by 24 September')).toContainText('£2.40')
  await expect(line(page, '5 receipts from 3 shops')).toBeVisible()
  await expect(line(page, '£0.50 off with offers')).toBeVisible()

  // Where: Tesco's three names as one shop, ranked with 3 receipts; the rest by name.
  const where = page.getByRole('region', { name: 'Shops' })
  await expect(where.locator('summary').first()).toHaveText('TESCO · 3 receipts · £7.30')
  await expect(where.getByText('Fewer than 3 receipts, by name')).toBeVisible()
  await expect(where.locator('summary', { hasText: 'ALDI' })).toHaveText('ALDI · 1 receipt · £9.99')
  await expect(where.locator('summary', { hasText: 'J Sainsbury plc' })).toBeVisible()
  await expect(where.locator('summary', { hasText: 'under £10' })).toHaveText('4 receipts under £10 · £17.29 in all')

  // A line opens to its receipts, and a receipt opens to its items.
  await where.locator('summary').first().click()
  const tesco = where.locator('details.week-line').first().locator('.evidence-list li')
  await expect(tesco).toHaveCount(3)
  await expect(tesco.first()).toHaveText('Sat 17 Oct Tesco Stores Ltd · £2.45')
  await tesco.first().getByRole('button').click()
  await expect(page.getByRole('dialog', { name: 'Tesco Stores Ltd' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
  // A receipt whose items don't add up to its total says so on its own sheet too, not only in the list to check (audit 2026-11-20).
  await where.locator('summary', { hasText: 'ALDI' }).click()
  await where.locator('details', { hasText: 'ALDI' }).getByRole('button').click()
  await expect(page.getByRole('dialog', { name: 'ALDI' })).toContainText('Its items don’t add up to this total')
  await expect(page.getByRole('dialog', { name: 'ALDI' })).toContainText('Counted, as you said, though its items don’t add up.')
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()

  // By kind: none has 3 items, so they're in the list's own order, never ranked; then what has no kind.
  const kinds = page.getByRole('region', { name: 'By kind' })
  await expect(kinds.getByText('Items at what you paid, after offers')).toBeVisible()
  await expect(kinds.locator('summary')).toHaveText([
    'Fruit and veg · 2 items · £1.90',
    'Dairy and eggs · 2 items · £3.10',
    'Bread and bakery · 1 item · £1.20',
    // Pasta at what was paid, its Clubcard saving taken off (v0.20.19).
    'Cupboard · 2 items · £1.10',
    'Drinks · 1 item · £4.50',
    'Not sorted · 1 item on 1 receipt · £42.10',
  ])
  await kinds.locator('summary', { hasText: 'Dairy and eggs' }).click()
  const dairy = kinds.locator('details.week-line', { hasText: 'Dairy and eggs' }).locator('.evidence-list li')
  await expect(dairy).toHaveText([`Sat 17 Oct ${MILK} · Tesco Stores Ltd · £1.65`, `Sat 3 Oct ${MILK} · TESCO · £1.45`])

  // The same milk at the same shop, at its price before and now.
  await expect(page.getByRole('region', { name: 'Price changes at the same shop' }).locator('summary')).toHaveText(`${MILK} · TESCO: £1.45 on 3 Oct, £1.65 on 17 Oct`)
  const again = page.getByRole('region', { name: 'Bought again and again' }).locator('summary')
  await expect(again).toHaveText([`${MILK}3× · on 3 receipts · £4.55`, 'Bananas3× · on 3 receipts · £2.85'])

  // To check: the one with no date read. The Aldi receipt that doesn't add up was approved, so it isn't here.
  const check = page.getByRole('region', { name: 'Receipts to check' }).locator('li')
  await expect(check.locator('details > summary')).toHaveText([/Date not read · using Fri 23 Oct.*J Sainsbury plc · £42\.10/])
  await expect(check.locator('details[open]')).toHaveCount(0)

  for (const summary of await page.locator('details.week-line > summary').all()) await summary.click()
  await expectNoScores(page, 'Money, opened')
})

// Step 1 (owner-approved plan, 2026-11-23: "never silently accept uncertain financial information"): a receipt whose items
// don't add up to its printed total is left out of what was spent until you say to count it, and you can take that back.
test('a receipt whose items do not add up is left out of what was spent until you count it', async ({ page }, testInfo) => {
  const unapproved = ENTRIES.map((e) => (e.photos[0]!.id === 'a1' ? receiptEntry('a1', '2026-10-05', reading('ALDI', '2026-10-05', [['Coffee', 450, 'Drinks']], 999)) : e))
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: unapproved }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  // £59.39 with it; the Aldi £9.99 is not in it.
  await expect(page.getByRole('strong')).toHaveText('£49.40 spent')
  const check = page.getByRole('region', { name: 'Receipts to check' }).locator('li')
  await expect(check.locator('details > summary')).toHaveText([/Date not read/, /Not counted · total doesn't add up.*ALDI · £9\.99/])
  await check.locator('details', { hasText: 'ALDI' }).locator('summary').click()
  await expect(check.locator('details', { hasText: 'ALDI' })).toContainText('Left out of what you spent until you say to count it.')
  await check.locator('details', { hasText: 'ALDI' }).getByRole('button', { name: 'Count it anyway' }).click()
  await expect(page.getByRole('strong')).toHaveText('£59.39 spent')
  await expect(check.locator('details > summary')).toHaveText([/Date not read/])

  // Taken back from the receipt's own sheet.
  await line(page, '5 receipts from 3 shops').click()
  await page.getByRole('button', { name: /Mon 5 Oct ALDI/ }).click()
  const sheet = page.getByRole('dialog', { name: 'ALDI' })
  await expect(sheet).toContainText('Counted, as you said, though its items don’t add up.')
  await sheet.getByRole('button', { name: 'Stop counting it' }).click()
  await expect(sheet).toContainText('Not counted as spent yet.')
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£49.40 spent')
})

// Audit 2026-11-23 (critical): a month whose only receipt is held back showed "Receipts you photograph show here", and its way to count or
// correct it was never drawn, so a first receipt that didn't add up seemed to vanish.
test('a month with only a receipt held back still lists it to count or correct, and the earlier months card says so', async ({ page }, testInfo) => {
  const only = [receiptEntry('h1', '2026-09-12', reading('ALDI', '2026-09-12', [['Coffee', 450, 'Drinks']], 999))]
  await restoreBackup(page, testInfo.outputPath('held-only.json'), backupWith({ entries: only }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const card = page.getByRole('navigation', { name: 'Earlier months' }).getByRole('link', { name: /September 2026/ })
  await expect(card).toContainText('Nothing counted · 1 not counted yet')
  await card.click()
  await expect(page.getByText('Receipts you photograph show here.')).toHaveCount(0)
  const check = page.getByRole('region', { name: 'Receipts to check' })
  await expect(check).toContainText("Not counted · total doesn't add up")
  await check.locator('details', { hasText: 'ALDI' }).locator('summary').click()
  await check.getByRole('button', { name: 'Count it anyway' }).click()
  await expect(page.getByRole('strong')).toHaveText('£9.99 spent')
})

// Step 2 (owner-approved plan, 2026-11-23: "allow editing before final approval"): a receipt the reading got wrong is put right
// from its own sheet. The Aldi receipt's items stop at £4.50 and it printed £9.99: the missing item is added, and it counts.
test('a receipt held for a missed item is corrected by adding it, counts, and goes back to as read', async ({ page }, testInfo) => {
  const unapproved = ENTRIES.map((e) => (e.photos[0]!.id === 'a1' ? receiptEntry('a1', '2026-10-05', reading('ALDI', '2026-10-05', [['Coffee', 450, 'Drinks']], 999)) : e))
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: unapproved }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£49.40 spent')

  const check = page.getByRole('region', { name: 'Receipts to check' }).locator('li')
  await check.locator('details', { hasText: 'ALDI' }).locator('summary').click()
  await check.locator('details', { hasText: 'ALDI' }).getByRole('button', { name: 'Open to correct' }).click()
  await page.getByRole('dialog', { name: 'ALDI' }).getByRole('button', { name: 'Correct this receipt' }).click()
  const form = page.getByRole('dialog', { name: 'Correct this receipt' })

  // A word where a price goes is said, and nothing is saved.
  await form.getByRole('button', { name: '+ Add an item' }).click()
  await form.getByLabel('Name of item 2').fill('Biscuits')
  await form.getByLabel('Price of Biscuits').fill('cheap')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('“Biscuits” has a price that isn’t an amount. Type it like 1.20.')

  await form.getByLabel('Price of Biscuits').fill('5.49')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'ALDI' })
  await expect(sheet).toContainText('Corrected by you.')
  await expect(sheet.getByRole('list', { name: 'Items' }).getByRole('listitem')).toHaveText(['Coffee · £4.50Drinks', 'Biscuits · £5.49Not sorted'])
  await expect(sheet).not.toContainText('Its items don’t add up to this total')
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£59.39 spent')
  await expect(check.locator('details > summary')).toHaveText([/Date not read/])

  // Back to as read: the reading's own items and total again, held again.
  await line(page, '5 receipts from 3 shops').click()
  await page.getByRole('button', { name: /Mon 5 Oct ALDI/ }).click()
  await page.getByRole('dialog', { name: 'ALDI' }).getByRole('button', { name: 'Correct this receipt' }).click()
  await page.getByRole('dialog', { name: 'Correct this receipt' }).getByRole('button', { name: 'Back to as read' }).click()
  const again = page.getByRole('dialog', { name: 'ALDI' })
  await expect(again).toContainText('Not counted as spent yet.')
  await expect(again).not.toContainText('Corrected by you.')
  await again.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£49.40 spent')
})

// Step 3 (owner-approved plan, 2026-11-23, the picture shown as a mock first): what you paid for a product at each shop. The
// milk is Tesco's three times; Asda's "Milk Semi Skimmed 2.27L" looks the same, and only your word makes it so.
test('Prices you’ve paid: a product’s price per litre, joined to another shop only when you say so, kept as regular', async ({ page }, testInfo) => {
  const asda = receiptEntry('as1', '2026-10-05', reading('Asda', '2026-10-05', [['Milk Semi Skimmed 2.27L', 155]]))
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: [...ENTRIES, asda] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()

  const prices = page.getByRole('region', { name: 'Prices you’ve paid' })
  const milk = prices.getByRole('button', { name: new RegExp(`${MILK}`) })
  await expect(milk).toContainText('£1.65 · £0.73 a litre')
  await expect(milk).toContainText('▲ £0.20')
  await milk.click()

  const sheet = page.getByRole('dialog', { name: MILK })
  await expect(sheet).toContainText('Up £0.20 at')
  await expect(sheet).toContainText('£1.45 → £1.65')
  // Alike by name only: suggested, never joined; no comparison until you say so.
  await expect(sheet).toContainText('Asda’s “Milk Semi Skimmed 2.27L” looks like the same thing, but a similar name isn’t proof.')
  await expect(sheet.getByRole('heading', { name: 'Price a litre' })).toHaveCount(0)

  // The price over time at Tesco: a dot for each time it was bought, each read in words.
  await sheet.getByRole('button', { name: /12 Sep · £1\.45 · £0\.64 a litre/ }).click()
  await expect(sheet.locator('.chart-readout')).toHaveText('Sat 12 Sep · £1.45 · £0.64 a litre')
  await sheet.getByRole('button', { name: 'Show as table' }).click()
  await expect(sheet.locator('tbody tr')).toHaveText([/12 Sep.*£1\.45.*£0\.64 a litre/, /3 Oct.*£1\.45/, /17 Oct.*£1\.65.*£0\.73 a litre/])

  await sheet.getByRole('button', { name: 'Same product' }).click()
  await expect(sheet.getByRole('heading', { name: 'Price a litre' })).toBeVisible()
  await expect(sheet).toContainText('was £0.05 a litre less when last bought; it may have changed since.')
  await expect(sheet.locator('.product-shop')).toHaveCount(2)
  await expect(sheet).not.toContainText('looks like the same thing')

  // The switch follows what is saved, so it turns a moment after the tap.
  await sheet.getByRole('switch', { name: /On my regular list/ }).click()
  await expect(sheet.getByRole('switch', { name: /On my regular list/ })).toBeChecked()
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(prices.getByRole('button').first()).toContainText('★')
  await expect(prices.getByRole('button').first()).toContainText('2 shops')

  // It's kept: the joined product and its star are still there after a reload.
  await page.reload()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(prices.getByRole('button').first()).toContainText('★')
  await prices.getByRole('button').first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Not the same product' }).first().click()
  await expect(page.getByRole('dialog').locator('.product-shop')).toHaveCount(1)
})

// Worth buying (v0.60.0, owner 2026-12-06): what you'd buy again, or not, kept for one shop's item, in a list for each shop.
test('Worth buying: marked from a receipt and from a product, listed by shop with its price and note, changed and removed', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const row = page.getByRole('button', { name: /^Worth buying/ })
  await expect(row).toContainText('What you liked, by shop')
  await row.click()
  const list = page.getByRole('dialog', { name: 'Worth buying' })
  await expect(list).toContainText('Nothing marked yet.')
  await list.getByRole('button', { name: 'Close', exact: true }).click()

  // From a receipt's item: nothing is kept until an answer is chosen and saved.
  await line(page, /^ALDI/).click()
  await page.getByRole('region', { name: 'Shops' }).getByRole('button', { name: /5 Oct/ }).first().click()
  await page.getByRole('dialog', { name: 'ALDI' }).getByRole('button', { name: /Coffee/ }).click()
  const item = page.getByRole('dialog', { name: 'Coffee' })
  await item.getByRole('button', { name: '+ Buy it again?' }).click()
  const sheet = page.getByRole('dialog', { name: 'Buy it again?' })
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
  await expectNoScores(page, 'Buy it again?')
  await sheet.getByRole('radio', { name: 'Not again' }).check()
  await sheet.getByRole('textbox').fill('too bitter')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(item.getByRole('button', { name: 'You said: Not again' })).toBeVisible()
  await item.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('dialog', { name: 'ALDI' }).getByRole('button', { name: 'Close', exact: true }).click()

  // From a product's sheet.
  await page.getByRole('region', { name: 'Prices you’ve paid' }).getByRole('button', { name: new RegExp(MILK) }).click()
  const product = page.getByRole('dialog', { name: MILK })
  await product.getByRole('button', { name: /^\+ Buy it again\?/ }).click()
  await sheet.getByRole('radio', { name: 'Buy again' }).check()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(product.getByRole('button', { name: /^You said: Buy again/ })).toBeVisible()

  // Kept over a reload, each under its own shop.
  await page.reload()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(row).toContainText('1 to buy again · 1 not again')
  await row.click()
  await expect(list.getByRole('region', { name: 'Not again' }).getByRole('button')).toContainText(['Coffee'])
  await expect(list.getByRole('region', { name: 'Not again' })).toContainText('£4.50')
  await expect(list.getByRole('region', { name: 'Not again' })).toContainText('“too bitter”')
  await expect(list).not.toContainText(MILK)
  await expectNoScores(page, 'Worth buying')
  await list.getByRole('button', { name: 'Tesco' }).click()
  const milk = list.getByRole('region', { name: 'Buy again' }).getByRole('button', { name: new RegExp(MILK) })
  await expect(milk).toContainText('£1.65')
  await expect(list).not.toContainText('Coffee')

  // Changed, then removed on a second tap.
  await milk.click()
  await sheet.getByRole('radio', { name: 'Not again' }).check()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await list.getByRole('region', { name: 'Not again' }).getByRole('button', { name: new RegExp(MILK) }).click()
  await sheet.getByRole('button', { name: 'Remove the mark' }).click()
  await sheet.getByRole('button', { name: 'Tap again to remove it' }).click()
  await expect(list.getByRole('button', { name: 'Tesco' })).toHaveCount(0)
  await expect(list).toContainText('Coffee')
})

// What you call an item (v0.61.0, owner 2026-12-06: your AI's names were too general): every time the shop prints it, or on one receipt.
test('an item is renamed for every receipt at its shop, or on one receipt alone, and goes back to the name read', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const openItem = async (day: RegExp, name: RegExp) => {
    await page.getByRole('region', { name: 'Shops' }).getByRole('button', { name: day }).first().click()
    await page.getByRole('dialog').getByRole('button', { name }).click()
  }
  const closeAll = async () => {
    for (let n = 0; n < 2; n++) await page.getByRole('dialog').last().getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  const prices = page.getByRole('region', { name: 'Prices you’ve paid' })
  const sheet = page.getByRole('dialog', { name: 'Rename item' })
  await line(page, /^TESCO/).click()

  await openItem(/17 Oct/, /Pasta/)
  await page.getByRole('dialog', { name: 'Pasta' }).getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(sheet).toContainText('The receipt says “Pasta”.')
  await expect(sheet.getByRole('radio', { name: /^Every time/ })).toBeChecked()
  await expect(sheet).toContainText('2 items on 2 receipts, £0.80 each, and later ones')
  // The same price is no proof it's the same thing (owner, 2026-12-06: cheeses in a similar price range): listed, with no warning.
  await expect(sheet).not.toContainText('two products')
  await expect(sheet.getByRole('checkbox', { name: /^£0\.80/ })).toHaveCount(2)
  await expect(sheet).toContainText('Untick any that are something else.')
  await sheet.getByRole('textbox').fill('Wholewheat penne, 500g')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog', { name: 'Wholewheat penne, 500g' })).toBeVisible()
  await closeAll()
  // One product still, on both its receipts, and the size you typed gives a price per kg.
  await expect(prices.getByRole('button', { name: /Wholewheat penne/ })).toContainText('£1.60 a kg')
  await expect(prices).not.toContainText('Pasta')

  // The earlier receipt has it too; there it was something else.
  await openItem(/10 Oct/, /Wholewheat penne/)
  await page.getByRole('dialog', { name: 'Wholewheat penne, 500g' }).getByRole('button', { name: 'Rename', exact: true }).click()
  await sheet.getByRole('radio', { name: /^Only this receipt/ }).check()
  await sheet.getByRole('textbox').fill('Lasagne sheets')
  await sheet.getByRole('button', { name: 'Save' }).click()
  const other = page.getByRole('dialog', { name: 'Lasagne sheets' })
  await expect(other).toBeVisible()
  await expect(page.getByRole('strong').filter({ hasText: 'spent' })).toHaveText('£59.39 spent')
  await other.getByRole('button', { name: 'Rename', exact: true }).click()
  await sheet.getByRole('button', { name: 'Undo for this receipt' }).click()
  await expect(page.getByRole('dialog', { name: 'Wholewheat penne, 500g' })).toBeVisible()
})

// Owner, 2026-12-06: one of three alike was renamed in "Correct this receipt", and the others kept the old name.
test('Correct this receipt: a new name goes to the same item on this receipt and the shop’s others; one named alone before is spread by Rename', async ({ page }, testInfo) => {
  const DRINK = 'Lemonade - 330ml x 6'
  const alike = receiptEntry('as1', '2026-10-05', reading('Asda', '2026-10-05', [['Lemonade', 396], ['Lemonade', 396], ['Lemonade', 396]]))
  // As v0.60.0 kept it: the first of the two was named on its receipt alone.
  const before = receiptEntry('as2', '2026-10-06', reading('Asda', '2026-10-06', [['Cola', 396], ['Cola', 396]]), { items: [{ key: 'Cola#1', name: 'Cola - 330ml x 6' }] })
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: [...ENTRIES, alike, before] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, /^Asda/).click()
  const receipt = page.getByRole('dialog', { name: 'Asda' })
  const shop = page.getByRole('region', { name: 'Shops' })

  await shop.getByRole('button', { name: /5 Oct/ }).last().click()
  await receipt.getByRole('button', { name: 'Correct this receipt' }).click()
  await page.getByLabel('Name of item 1').fill(DRINK)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(receipt.getByRole('button', { name: new RegExp(DRINK) })).toHaveCount(3)
  await receipt.getByRole('button', { name: 'Close', exact: true }).click()

  await shop.getByRole('button', { name: /6 Oct/ }).last().click()
  await receipt.getByRole('button', { name: /Cola - 330ml x 6/ }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Rename item' })
  await sheet.getByRole('radio', { name: /^Every time/ }).check()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog', { name: 'Cola - 330ml x 6' }).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(receipt.getByRole('button', { name: /Cola - 330ml x 6/ })).toHaveCount(2)
})

// Owner, 2026-12-06: a name is matched, never a price, so prices that look like two products are said before it's saved.
test('Rename warns when a name would take in two products, and Correct this receipt then renames only its own line', async ({ page }, testInfo) => {
  const [one, two] = [receiptEntry('as1', '2026-10-05', reading('Asda', '2026-10-05', [['Crackers', 120]])), receiptEntry('as2', '2026-10-06', reading('Asda', '2026-10-06', [['Crackers', 450]]))]
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: [...ENTRIES, one, two] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, /^Asda/).click()
  const receipt = page.getByRole('dialog', { name: 'Asda' })
  const shop = page.getByRole('region', { name: 'Shops' })

  await shop.getByRole('button', { name: /5 Oct/ }).last().click()
  await receipt.getByRole('button', { name: /Crackers/ }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Rename item' })
  await expect(sheet).toContainText('2 items on 2 receipts, £1.20 to £4.50 each, and later ones')
  await expect(sheet).toContainText('these may be two products. Untick any that are something else.')
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('dialog', { name: 'Crackers' }).getByRole('button', { name: 'Close', exact: true }).click()

  await receipt.getByRole('button', { name: 'Correct this receipt' }).click()
  await page.getByLabel('Name of item 1').fill('Rye crackers')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(receipt.getByRole('button', { name: /Rye crackers/ })).toBeVisible()
  await receipt.getByRole('button', { name: 'Close', exact: true }).click()
  await shop.getByRole('button', { name: /6 Oct/ }).last().click()
  await expect(receipt.getByRole('button', { name: /^Crackers/ })).toBeVisible()
})

// Owner, 2026-12-06: "I should be able to de-select the ones which I do not want from the list".
test('Rename: one unticked in the list keeps its name', async ({ page }, testInfo) => {
  const asda = ([['as1', '05', 120], ['as2', '06', 450], ['as3', '07', 130]] as const).map(([id, day, pence]) => receiptEntry(id, `2026-10-${day}`, reading('Asda', `2026-10-${day}`, [['Crackers', pence]])))
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: [...ENTRIES, ...asda] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, /^Asda/).click()
  const receipt = page.getByRole('dialog', { name: 'Asda' })
  const open = (day: RegExp) => page.getByRole('region', { name: 'Shops' }).getByRole('button', { name: day }).last().click()
  await open(/5 Oct/)
  await receipt.getByRole('button', { name: /Crackers/ }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Rename item' })
  await sheet.getByRole('textbox').fill('Rye crackers')
  await expect(sheet.getByRole('checkbox', { name: /^£1\.20/ })).toBeDisabled()
  await expect(sheet.getByRole('checkbox', { name: 'Later receipts' })).toBeChecked()
  await sheet.getByRole('checkbox', { name: /^£4\.50/ }).uncheck()
  await expect(sheet).toContainText('2 of 3 items, and later ones')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog', { name: 'Rye crackers' }).getByRole('button', { name: 'Close', exact: true }).click()
  await receipt.getByRole('button', { name: 'Close', exact: true }).click()
  for (const [day, name] of [[/6 Oct/, /^Crackers/], [/7 Oct/, /^Rye crackers/]] as const) {
    await open(day)
    await expect(receipt.getByRole('button', { name })).toBeVisible()
    await receipt.getByRole('button', { name: 'Close', exact: true }).click()
  }
})

// Audit 2026-11-23 (high): the form's running line added shelf prices and ignored an offer, so a receipt that added up said "over", and a correction
// beside an offer could hold it back.
test('Correct this receipt: an offer is kept with its item, the running line counts what was paid, and the receipt still counts', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, '5 receipts from 3 shops').click()
  await page.getByRole('button', { name: /Sat 10 Oct Tesco/ }).click()
  await page.getByRole('dialog', { name: 'Tesco' }).getByRole('button', { name: 'Correct this receipt' }).click()
  const form = page.getByRole('dialog', { name: 'Correct this receipt' })
  await expect(form).toContainText('Offer £0.50 off, kept with it')
  await expect(form.getByRole('status')).toHaveText('Items come to £1.25; the receipt printed £1.25. They add up.')
  // A real correction beside the offer: the pasta costs 70p and the total is 10p less; it still adds up and still counts.
  await form.getByLabel('Price of Pasta').fill('0.70')
  await expect(form.getByRole('status')).toContainText('£0.10 short')
  await form.getByLabel('Total it printed').fill('1.15')
  await expect(form.getByRole('status')).toHaveText('Items come to £1.15; the receipt printed £1.15. They add up.')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog', { name: 'Tesco' }).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£59.29 spent')
  await expect(page.getByRole('region', { name: 'Receipts to check' }).getByText('Sat 10 Oct')).toHaveCount(0)
})

// Owner, 2026-10-31: "i cannot see the item in that receipt or which category the item … is assigned to", and things
// "returned … whose refund is obtained" should not count in the expense.
test('a receipt opens to its items, each with its price and kind; you can choose another kind, or say you returned it', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, '5 receipts from 3 shops').click()
  await page.getByRole('button', { name: /Sat 3 Oct TESCO/ }).click()

  const receipt = page.getByRole('dialog', { name: 'TESCO' })
  const items = receipt.getByRole('list', { name: 'Items' }).getByRole('listitem')
  await expect(items).toHaveText([`${MILK} · £1.45Dairy and eggs`, 'Bananas · £0.95Fruit and veg', 'Bread · £1.20Bread and bakery'])
  await expect(receipt.getByText('Total £3.60', { exact: true })).toBeVisible()

  // Another kind: Bread moves to Cupboard.
  await items.nth(2).getByRole('button').click()
  const bread = page.getByRole('dialog', { name: 'Bread' })
  await expect(bread.getByRole('radio', { name: 'Bread and bakery' })).toBeChecked()
  await bread.getByText('Cupboard', { exact: true }).click()
  await expect(items.nth(2)).toHaveText('Bread · £1.20Cupboard')

  // Returned: the milk comes off what was spent, its row says so, and it stays on the receipt.
  await items.nth(0).getByRole('button').click()
  await page.getByRole('dialog', { name: MILK }).getByText('I returned it').click()
  await expect(items.nth(0)).toHaveText(`${MILK} · £1.45Dairy and eggs · Returned`)
  await expect(receipt.getByText('Total £3.60 · £1.45 returned · £2.15 spent')).toBeVisible()
  await receipt.getByRole('button', { name: 'Close', exact: true }).click()

  await expect(page.getByRole('strong')).toHaveText('£57.94 spent')
  await expect(page.getByRole('button', { name: /Sat 3 Oct TESCO/ })).toHaveText('Sat 3 Oct TESCO · £2.15 · 1 returned')
  const kinds = page.getByRole('region', { name: 'By kind' })
  await expect(kinds.locator('summary', { hasText: 'Dairy and eggs' })).toHaveText('Dairy and eggs · 1 item · £1.65')
  await expect(kinds.locator('summary', { hasText: 'Cupboard' })).toHaveText('Cupboard · 3 items · £2.30')

  // Kept: after a reload, and the entry still opens from the receipt.
  await page.reload()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£57.94 spent')
  await line(page, '5 receipts from 3 shops').click()
  await page.getByRole('button', { name: /Sat 3 Oct TESCO/ }).click()
  await page.getByRole('dialog', { name: 'TESCO' }).getByRole('button', { name: 'Open the entry' }).click()
  await expect(page.getByRole('dialog', { name: 'Photo' })).toBeVisible()
})

// Owner, 2026-11-01: "the infant's formula milk goes into 'dairy and eggs'". A kind chosen for an item is kept for that
// item at that shop, on every receipt, so it is fixed once.
test('a kind chosen for an item follows it on every receipt at that shop, and not at another; "Back to the AI’s guess" undoes it', async ({ page }, testInfo) => {
  const FORMULA = 'EXAMPLE INFANT MILK 800G'
  const entries = [
    receiptEntry('f1', '2026-10-03', reading('Tesco Express', '2026-10-03', [[FORMULA, 1450, 'Dairy and eggs'], ['Bananas', 95, 'Fruit and veg']])),
    receiptEntry('f2', '2026-10-10', reading('TESCO', '2026-10-10', [[FORMULA, 1450, 'Dairy and eggs']])),
    receiptEntry('f3', '2026-10-17', reading('ASDA', '2026-10-17', [[FORMULA, 1399, 'Dairy and eggs']])),
  ]
  await restoreBackup(page, testInfo.outputPath('formula.json'), backupWith({ entries }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const kinds = page.getByRole('region', { name: 'By kind' })
  await expect(kinds.locator('summary', { hasText: 'Dairy and eggs' })).toHaveText('Dairy and eggs · 3 items · £42.99')
  await expect(kinds.locator('summary', { hasText: 'Baby and toddler' })).toHaveCount(0)

  // Chosen on one Tesco receipt: both Tesco receipts follow it, the ASDA one stays as read.
  await line(page, /3 receipts from 2 shops/).click()
  await page.getByRole('button', { name: /Sat 10 Oct TESCO/ }).click()
  const receipt = page.getByRole('dialog', { name: 'TESCO' })
  await receipt.getByRole('list', { name: 'Items' }).getByRole('listitem').nth(0).getByRole('button').click()
  const item = page.getByRole('dialog', { name: FORMULA })
  await expect(item).toContainText('Later receipts with this item at TESCO follow its kind and who it was for.')
  await expect(item.getByRole('radio', { name: /Back to the AI/ })).toHaveCount(0)
  await item.getByText('Baby and toddler', { exact: true }).click()
  await expect(receipt.getByRole('list', { name: 'Items' }).getByRole('listitem').nth(0)).toHaveText(`${FORMULA} · £14.50Baby and toddler`)
  await receipt.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(kinds.locator('summary', { hasText: 'Baby and toddler' })).toHaveText('Baby and toddler · 2 items · £29.00')
  await expect(kinds.locator('summary', { hasText: 'Dairy and eggs' })).toHaveText('Dairy and eggs · 1 item · £13.99')

  // Kept after a reload.
  await page.reload()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('region', { name: 'By kind' }).locator('summary', { hasText: 'Baby and toddler' })).toHaveText('Baby and toddler · 2 items · £29.00')

  // From the other Tesco receipt it can be given back to the AI's guess, for them all.
  await line(page, /3 receipts from 2 shops/).click()
  await page.getByRole('button', { name: /Sat 3 Oct Tesco Express/ }).click()
  await page.getByRole('dialog', { name: 'Tesco Express' }).getByRole('list', { name: 'Items' }).getByRole('listitem').nth(0).getByRole('button').click()
  const again = page.getByRole('dialog', { name: FORMULA })
  await expect(again.getByRole('radio', { name: 'Baby and toddler' })).toBeChecked()
  await again.getByText('Back to the AI’s guess', { exact: true }).click()
  await page.getByRole('dialog', { name: 'Tesco Express' }).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('region', { name: 'By kind' }).locator('summary', { hasText: 'Dairy and eggs' })).toHaveText('Dairy and eggs · 3 items · £42.99')
})

// v0.20.39 (owner, 2026-11-01: what goes on one person): an item is filed under who it was for, for that item at that
// shop on every receipt; what was bought is then totalled by name. Receipts and accounts are never added.
test('an item can be filed under who it was for, on every receipt at that shop, and what was bought is totalled by name', async ({ page }, testInfo) => {
  const FORMULA = 'EXAMPLE INFANT MILK 800G'
  const entries = [
    receiptEntry('f1', '2026-10-03', reading('Tesco Express', '2026-10-03', [[FORMULA, 1450, 'Baby and toddler'], ['Bananas', 95, 'Fruit and veg']])),
    receiptEntry('f2', '2026-10-10', reading('TESCO', '2026-10-10', [[FORMULA, 1450, 'Baby and toddler']])),
    receiptEntry('f3', '2026-10-17', reading('ASDA', '2026-10-17', [[FORMULA, 1399, 'Baby and toddler']])),
  ]
  // Priya is in an entry: offered as a name.
  const withPeople = [...entries, { ...freeWriting('e-people', '', 3, SATURDAY), people: ['Priya'] }]
  await restoreBackup(page, testInfo.outputPath('items-for.json'), backupWith({ entries: withPeople }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  // Nothing is filed: no block.
  await openFold(page, 'Who it was for')
  await expect(page.getByRole('region', { name: 'Who it was for' })).toHaveCount(0)

  // On one Tesco receipt: both Tesco receipts follow, the ASDA one does not.
  await line(page, /3 receipts from 2 shops/).click()
  await page.getByRole('button', { name: /Sat 10 Oct TESCO/ }).click()
  const receipt = page.getByRole('dialog', { name: 'TESCO' })
  await receipt.getByRole('list', { name: 'Items' }).getByRole('listitem').nth(0).getByRole('button').click()
  const item = page.getByRole('dialog', { name: FORMULA })
  await item.getByRole('button', { name: '+ Who was it for?' }).click()
  const forSheet = page.getByRole('dialog', { name: 'Who was it for?' })
  await expect(forSheet.getByRole('radiogroup', { name: 'Applies to' })).toHaveCount(0)
  await expect(forSheet.getByRole('button', { name: 'Priya' })).toBeVisible()
  await forSheet.getByRole('textbox', { name: 'A new name' }).fill('Riya')
  await forSheet.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(item.getByRole('button', { name: 'For: Riya' })).toBeVisible()
  await item.getByRole('button', { name: 'Close' }).click()
  await receipt.getByRole('button', { name: 'Close', exact: true }).click()
  await openFold(page, 'Who it was for')
  const who = page.getByRole('region', { name: 'Who it was for' })
  await expect(who.locator('summary')).toHaveText(['Riya · 2 items · £29.00', 'Nobody in particular · 2 items · £14.94'])

  // It opens to its items, is kept after a reload, and the ASDA one is filed from its own receipt, from the list.
  await who.locator('summary', { hasText: 'Riya' }).click()
  await expect(who.locator('details', { hasText: 'Riya' }).getByRole('button')).toHaveCount(2)
  await page.reload()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await openFold(page, 'Who it was for')
  await expect(page.getByRole('region', { name: 'Who it was for' }).locator('summary')).toHaveText(['Riya · 2 items · £29.00', 'Nobody in particular · 2 items · £14.94'])
  await line(page, /3 receipts from 2 shops/).click()
  await page.getByRole('button', { name: /Sat 17 Oct ASDA/ }).click()
  await page.getByRole('dialog', { name: 'ASDA' }).getByRole('list', { name: 'Items' }).getByRole('listitem').nth(0).getByRole('button').click()
  await page.getByRole('dialog', { name: FORMULA }).getByRole('button', { name: '+ Who was it for?' }).click()
  await page.getByRole('dialog', { name: 'Who was it for?' }).getByRole('radio', { name: 'Riya' }).click()
  await page.getByRole('dialog', { name: FORMULA }).getByRole('button', { name: 'Close' }).click()
  await page.getByRole('dialog', { name: 'ASDA' }).getByRole('button', { name: 'Close', exact: true }).click()
  // Three items now: ranked, with what no name was given to last.
  await openFold(page, 'Who it was for')
  await expect(page.getByRole('region', { name: 'Who it was for' }).locator('summary')).toHaveText(['Riya · 3 items · £42.99', 'Nobody in particular · 1 item · £0.95'])
})

// Owner, 2026-11-01: a multi-buy offer printed as a saving said "Offer on the whole receipt" and only what it took off; it is
// for those 2 items, and says what the pair cost. The sums are as they were.
test('a "2 for £3.00" offer says it is for 2 items and what they cost together, and the receipt still adds up', async ({ page }, testInfo) => {
  const entries = [
    receiptEntry('c1', '2026-10-12', reading('EXAMPLE CASH & CARRY', '2026-10-12', [
      ['Example snack A, 200g', 199, 'Snacks and sweets'],
      ['Example snack B, 200g', 199, 'Snacks and sweets'],
      ['Snack, 2 for £3.00', -98],
      ['Example snack C, 200g', 199, 'Snacks and sweets'],
      ['Example snack D, 200g', 229, 'Snacks and sweets'],
      ['Snack, 2 for £3.00', -128],
      ['Clubcard saving', -10],
    ])),
  ]
  await restoreBackup(page, testInfo.outputPath('multibuy.json'), backupWith({ entries }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, /1 receipt from 1 shop/).click()
  await page.getByRole('button', { name: /Mon 12 Oct EXAMPLE CASH/ }).click()
  const receipt = page.getByRole('dialog', { name: 'EXAMPLE CASH & CARRY' })
  const items = receipt.getByRole('list', { name: 'Items' }).getByRole('listitem')
  await expect(items).toHaveText([
    'Example snack A, 200g · £1.99Snacks and sweets',
    'Example snack B, 200g · £1.99Snacks and sweets',
    'Snack, 2 for £3.00 · -£0.98Offer on 2 items: £3.00 for the pair',
    'Example snack C, 200g · £1.99Snacks and sweets',
    'Example snack D, 200g · £2.29Snacks and sweets',
    'Snack, 2 for £3.00 · -£1.28Offer on 2 items: £3.00 for the pair',
    'Clubcard saving · -£0.10Offer on the whole receipt',
  ])
  // £8.26 of items less £2.36 of offers: unchanged by the wording.
  await expect(receipt.getByText(/Total £5\.90/)).toBeVisible()
})

// Owner, 2026-11-01: a return slip showed as spent; "just show it as refund receipt at max, don't include in any
// calculation, as I will also be marking it as returned in the original receipt".
test('a refund slip is shown as money back, counted nowhere, and opens to what came back', async ({ page }, testInfo) => {
  // As an AI may read one: plus amounts, its total "the total paid", the slip's own words in its text.
  const slip = { ...reading('ASDA', '2026-10-22', [['Kids Coat', 750, 'Clothes and shoes'], ['Kids Socks', 325, 'Clothes and shoes']]), text: REFUND_SLIP }
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: [...ENTRIES, receiptEntry('r1', '2026-10-22', slip)] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()

  // The month as it was without it.
  await expect(page.getByRole('strong')).toHaveText('£59.39 spent')
  await expect(line(page, '5 receipts from 3 shops')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Shops' }).locator('summary', { hasText: 'ASDA' })).toHaveCount(0)

  await line(page, '1 refund · £10.75 back').click()
  await expect(line(page, '1 refund · £10.75 back')).toHaveText('1 refund · £10.75 back · not counted')
  await page.getByRole('button', { name: /Thu 22 Oct ASDA/ }).click()
  const refund = page.getByRole('dialog', { name: 'ASDA refund' })
  await expect(refund.getByRole('list', { name: 'Items' }).getByRole('listitem')).toHaveText(['Kids Coat · £7.50 backClothes and shoes', 'Kids Socks · £3.25 backClothes and shoes'])
  await expect(refund.getByText('Total £10.75 back · to a gift card', { exact: true })).toBeVisible()
  await expect(refund.getByRole('list', { name: 'Items' }).getByRole('button')).toHaveCount(0)
})

// Owner, 2026-11-01: a saving "is just amount saved on that product"; show what was paid, what it was, and the saving.
test('a saving joins the item it follows: what was paid, what it was and what came off, never a row of its own', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await line(page, '5 receipts from 3 shops').click()
  await page.getByRole('button', { name: /Sat 10 Oct Tesco/ }).click()
  const receipt = page.getByRole('dialog', { name: 'Tesco' })
  await expect(receipt.getByRole('list', { name: 'Items' }).getByRole('listitem')).toHaveText(['Bananas · £0.95Fruit and veg', 'Pasta · £0.30Was £0.80 · £0.50 offCupboard'])
  await expect(receipt.getByText('Total £1.25 · £0.50 off with offers', { exact: true })).toBeVisible()
})

test('the chart has a table and a readout, and an earlier month has its own page', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  // An old link to Shopping opens Money.
  await page.goto('./#/shopping')
  await expect(page.getByRole('button', { name: 'Receipts', exact: true })).toHaveAttribute('aria-pressed', 'true')

  const chart = page.locator('figure.chart', { hasText: 'Receipts each month' })
  await chart.getByText('Show as table').click()
  await expect(chart.locator('tbody tr')).toHaveText([/^May 2026–0$/, /^June 2026–0$/, /^July 2026–0$/, /^August 2026–0$/, /^September 2026£2\.401$/, /^October so far£59\.395$/])
  // A tapped month says what it came to, and opens.
  await chart.locator('.chart-hit').nth(4).click()
  await expect(chart.locator('.chart-readout')).toHaveText('September 2026: £2.40 · 1 receipt')
  await chart.getByRole('link', { name: 'Open September 2026' }).click()
  await expect(page).toHaveURL(/#\/money\/2026-09$/)
  await expect(page.getByRole('paragraph').filter({ hasText: /^September 2026$/ })).toBeVisible()
  await expect(page.getByRole('strong')).toHaveText('£2.40 spent')
  // The page's month has its amount on its column's cap, in pounds and pence.
  await expect(page.locator('figure.chart svg text', { hasText: '£2.' })).toHaveText('£2.40')
  await expectNoScores(page, 'Money → September')

  // From this month, Earlier months lists it too.
  await page.getByRole('link', { name: 'This month' }).click()
  await expect(page.getByRole('region', { name: 'Earlier months' }).getByRole('link')).toHaveText([/September 2026\s*£2\.40 on 1 receipt/])
})

test('Share as a spreadsheet gives every item, a row each, through the share menu', async ({ page }, testInfo) => {
  await captureShareSheet(page)
  await restoreReceipts(page, testInfo.outputPath('receipts.json'))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await page.getByRole('button', { name: 'Share as a spreadsheet' }).click()
  const dialog = page.getByRole('dialog', { name: 'Receipts as a spreadsheet' })
  await expect(dialog.getByText('11 items on 6 receipts')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save or share…' }).click()
  const file = await sharedFile(page)
  expect(file.name).toBe('life-design-shopping-2026-10-24.csv')
  const rows = file.text.replace(/^﻿/, '').trimEnd().split('\r\n')
  expect(rows[0]).toBe('date,shop,item,as_printed,kind,quantity,price,currency,receipt_total,adds_up,date_read,read_by,returned,saving')
  expect(rows).toHaveLength(12)
  // The Clubcard saving joins the Pasta before it (v0.20.19): what was paid, and what the offer took off.
  expect(rows).toContain('2026-10-10,Tesco,Pasta,Pasta,Cupboard,1,0.30,£,1.25,yes,yes,Gemini · gemini-2.5-flash,,0.50')
  expect(rows).toContain('2026-10-03,TESCO,Bananas,Bananas,Fruit and veg,1,0.95,£,3.60,yes,yes,Gemini · gemini-2.5-flash,,')
})

// Owner, 2026-10-25: "if i upload the same receipt twice, it counts it twice".
test('a duplicate receipt identifies the extra entry, explains deletion, and leaves the original counted', async ({ page }, testInfo) => {
  const tea = reading('Corner Shop', '2026-10-20', [['Tea', 300, 'Drinks'], ['Milk', 120, 'Dairy and eggs']])
  const first = receiptEntry('first', '2026-10-20', tea)
  const again = receiptEntry('again', '2026-10-22', tea) // the same photo, added two days later
  await restoreBackup(page, testInfo.outputPath('receipts.json'), backupWith({ entries: [first, again] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£4.20 spent')
  const check = page.getByRole('region', { name: 'Receipts to check' }).locator('li')
  await expect(check.locator('details > summary')).toContainText('Duplicate · counted once')
  await expect(check).not.toContainText('This deletes the whole entry')
  await check.locator('summary').click()
  await expect(check).toContainText('Extra entry Thu 22 Oct · kept Tue 20 Oct.')
  await check.getByRole('button', { name: 'Open extra entry' }).click()
  const duplicate = page.getByRole('dialog', { name: 'Photo' })
  await expect(duplicate.getByText('Already in Money from an earlier photo: counted once.')).toBeVisible()
  await duplicate.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(duplicate.getByText('Delete this entry and its photos?')).toBeVisible()
  await duplicate.getByRole('button', { name: 'Yes, delete' }).click()
  await expect(page.getByRole('strong')).toHaveText('£4.20 spent')
  await expect(page.getByRole('region', { name: 'Receipts to check' })).toHaveCount(0)
})

test('a duplicate photo in the same entry says no action is needed', async ({ page }, testInfo) => {
  const tea = reading('Corner Shop', '2026-10-20', [['Tea', 300, 'Drinks'], ['Milk', 120, 'Dairy and eggs']])
  const first = receiptEntry('same-entry', '2026-10-20', tea)
  const sameEntry = { ...first, photos: [...first.photos!, { ...first.photos![0]!, id: 'same-entry-copy' }] }
  await restoreBackup(page, testInfo.outputPath('same-entry.json'), backupWith({ entries: [sameEntry] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Receipts to check' })).toHaveCount(0)
})

test('an undated receipt can be accepted or matched to a statement payment, then unlinked', async ({ page }, testInfo) => {
  const undated = receiptEntry('undated', '2026-10-23', reading('Corner Shop', null, [['Tea and milk', 420]]))
  const payment = {
    id: 'statement-payment',
    account: 'Example Current',
    date: '2026-10-24',
    amount: -420,
    description: 'CORNER SHOP',
    type: 'DEB',
    balance: 10000,
    adds: true,
    createdAt: SATURDAY.getTime(),
    updatedAt: SATURDAY.getTime(),
  }
  await restoreBackup(page, testInfo.outputPath('undated-receipt.json'), backupWith({ entries: [undated], bankLines: [payment] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const check = page.getByRole('region', { name: 'Receipts to check' })
  await expect(check.locator('details > summary')).toHaveText(/Date not read · using Fri 23 Oct.*Corner Shop · £4\.20/)
  await check.locator('summary').click()
  await expect(check).toContainText('Using the day this entry was added.')
  await check.getByRole('button', { name: 'Match a payment' }).click()
  const match = page.getByRole('dialog', { name: 'Match a payment' })
  await expect(match.getByRole('radio', { name: /Corner Shop · Sat 24 Oct/ })).toBeVisible()
  await match.getByRole('radio', { name: /Corner Shop · Sat 24 Oct/ }).check()
  await match.getByRole('button', { name: 'Match receipt' }).click()
  await expect(check).toHaveCount(0)

  // Money out is under Spending (v0.20.14); one payment is its own row (v0.20.17), opening directly.
  await page.getByRole('group', { name: 'Money sections' }).getByRole('button', { name: 'Spending', exact: true }).click()
  await openFold(page, 'Money out')
  const moneyOut = page.getByRole('region', { name: 'Money out' })
  await moneyOut.getByRole('button', { name: /Corner Shop.*Receipt £4\.20/i }).click()
  const paymentSheet = page.getByRole('dialog', { name: 'Corner Shop' })
  await paymentSheet.getByRole('button', { name: 'Unlink receipt' }).click()
  await expect(page.getByRole('dialog', { name: 'Corner Shop' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const needsDate = page.getByRole('region', { name: 'Receipts to check' })
  await needsDate.locator('summary').click()
  await needsDate.getByRole('button', { name: 'Use Fri 23 Oct' }).click()
  await expect(needsDate).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Receipts to check' })).toHaveCount(0)
})

// Audit 2026-11-20 (high): with no statement brought in a month of receipts said "0 of 2 receipts matched to your bank" and listed
// every receipt as having no payment, as if matching had failed against a bank never added.
test('with no statement brought in, receipts say nothing of matching to your bank', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(SATURDAY)
  await restoreReceipts(page, testInfo.outputPath('no-statements.json'))
  await page.goto('./#/money')
  await page.getByRole('group', { name: 'Money sections' }).getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByRole('region', { name: 'From your receipts' })).toBeVisible()
  await expect(page.getByText(/matched to your bank/)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Receipts and payments' })).toHaveCount(0)
})

test('a dated receipt can be matched to a smaller debit with an owner-recorded reason', async ({ page }, testInfo) => {
  const datedReceipt = receiptEntry('dated-mismatch', '2026-10-10', reading('Corner Shop', '2026-10-10', [['Groceries', 8850]]))
  const payment = {
    id: 'discounted-card-payment',
    account: 'Example Current',
    date: '2026-10-11',
    amount: -8271,
    description: 'CORNER SHOP',
    type: 'DEB',
    balance: 10000,
    adds: true,
    createdAt: SATURDAY.getTime(),
    updatedAt: SATURDAY.getTime(),
  }
  await restoreBackup(page, testInfo.outputPath('dated-receipt-mismatch.json'), backupWith({ entries: [datedReceipt], bankLines: [payment] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()

  await expect(page.getByRole('strong')).toHaveText('£88.50 spent')
  const check = page.getByRole('region', { name: 'Receipts to check' })
  await expect(check.locator('details > summary')).toContainText('Payment differs')
  await check.locator('summary').click()
  await expect(check).toContainText('receipt £88.50 · debit £82.71 · difference £5.79')
  // The likely payment is a payment like any other (audit 2026-11-20): one tap opens its sheet, with Rename, Category, Who it was for.
  await check.locator('.receipt-check-candidates').getByRole('button', { name: /Corner Shop/ }).click()
  await expect(page.getByRole('dialog', { name: 'Corner Shop' }).getByRole('button', { name: 'Rename transaction' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Corner Shop' }).getByRole('button', { name: 'Close' }).click()
  await check.getByRole('button', { name: 'Review payment' }).click()

  const match = page.getByRole('dialog', { name: 'Match a payment' })
  await expect(match).toContainText('Receipt total: £88.50')
  await expect(match).toContainText('Debit £82.71')
  await expect(match).toContainText('difference £5.79')
  await expect(match.getByRole('button', { name: 'Match receipt' })).toBeDisabled()
  await match.getByRole('radio', { name: /Corner Shop/ }).check()
  await expect(match.getByRole('button', { name: 'Match receipt' })).toBeDisabled()
  await match.getByRole('radio', { name: 'Gift-card discount' }).check()
  await expect(match.getByRole('button', { name: 'Match receipt' })).toBeEnabled()
  await match.getByRole('button', { name: 'Match receipt' }).click()
  await expect(check).toHaveCount(0)

  await expect(page.getByRole('strong')).toHaveText('£88.50 spent')
  await page.getByRole('group', { name: 'Money sections' }).getByRole('button', { name: 'Overview', exact: true }).click()
  await expect(page.getByRole('strong')).toHaveText('£82.71 out')
  await page.getByRole('group', { name: 'Money sections' }).getByRole('button', { name: 'Spending', exact: true }).click()
  await openFold(page, 'Money out')
  const moneyOut = page.getByRole('region', { name: 'Money out' })
  // The row says it has a receipt, at the debit's amount; the sheet gives both amounts and why they differ.
  await moneyOut.getByRole('button', { name: /Corner Shop.*Receipt £82\.71$/i }).click()
  const paymentSheet = page.getByRole('dialog', { name: 'Corner Shop' })
  await expect(paymentSheet).toContainText('Receipt £88.50 · debit £82.71 · difference £5.79 · Gift-card discount')
  await paymentSheet.getByRole('button', { name: 'Unlink receipt' }).click()
  await expect(paymentSheet).toHaveCount(0)
  await expect(moneyOut).toContainText('£82.71')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(check).toContainText('Payment differs')
  await check.locator('summary').click()
  await check.getByRole('button', { name: 'Review payment' }).click()
  const secondMatch = page.getByRole('dialog', { name: 'Match a payment' })
  await secondMatch.getByRole('radio', { name: /Corner Shop/ }).check()
  await secondMatch.getByRole('radio', { name: 'Another reason' }).check()
  const reason = secondMatch.getByRole('textbox', { name: 'Explain the difference' })
  await expect(reason).toBeFocused()
  await reason.fill('Part paid with a stored-value card')
  await secondMatch.getByRole('button', { name: 'Match receipt' }).click()
  await page.getByRole('group', { name: 'Money sections' }).getByRole('button', { name: 'Spending', exact: true }).click()
  await openFold(page, 'Money out')
  await moneyOut.getByRole('button', { name: /Corner Shop.*Receipt £82\.71$/i }).click()
  await expect(paymentSheet).toContainText('Receipt £88.50 · debit £82.71 · difference £5.79 · Part paid with a stored-value card')
})

test('with no receipts, Money says where they come from', async ({ page }) => {
  await page.goto('./#/money')
  await expect(page.getByRole('heading', { level: 1, name: 'Money' })).toBeVisible()
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByText('Receipts you photograph show here.')).toBeVisible()
})

// A receipt's entry in Today and Logs (v0.32.0, owner 2026-11-19: "not easily identified, and it fills up with unnecessary
// text"): its shop and what it came to, not the words read from its photo.
test('a receipt’s entry is listed by its shop and what it came to, with no text read from the photo, in Today and in Logs', async ({ page }, testInfo) => {
  const NOON = new Date(2026, 9, 24, 12, 0)
  await page.clock.setFixedTime(NOON)
  const ai = (text: string, shop: string, items: Item[]) => ({ ...reading(shop, '2026-10-24', items), text })
  const entries = [
    { ...freeWriting('r-read', '', 0, NOON), photos: [{ id: 'p-read', text: null, ai: ai('GREENLEAF MARKET TEL: 0116 000 0000 VAT 123 4567 89', 'Greenleaf Market', [['Oat milk', 165], ['Bread', 120], ['Eggs', 249]]) }] },
    { ...freeWriting('r-two', '', 0, NOON), photos: [{ id: 'p-two-a', text: null, ai: ai('CORNER CHEMIST', 'Corner Chemist', [['Plasters', 299]]) }, { id: 'p-two-b', text: null, ai: ai('GREENLEAF MARKET', 'Greenleaf Market', [['Soap', 150]]) }] },
    { ...freeWriting('r-slip', '', 0, NOON), photos: [{ id: 'p-slip', text: '***For a chance to win £1,000!*** Please tell us how we did today', receipt: true, ai: { by: 'Gemini · gemini-2.5-flash', at: NOON.getTime(), text: '***For a chance to win £1,000!*** Please tell us how we did today', description: '', receipt: null } }] },
    { ...freeWriting('r-view', '', 0, NOON), photos: [{ id: 'p-view', text: 'A view of the sea from the cliff path' }] },
  ]
  await restoreBackup(page, testInfo.outputPath('receipt-rows.json'), backupWith({ entries }, NOON))
  for (const route of ['./#/today', './#/entries']) {
    await page.goto(route)
    const rows = page.locator('.entry-row')
    await expect(rows).toHaveCount(4)
    // Newest first, as they were written: each says what it is, and none carries the text read from its photo.
    const text = (await rows.allInnerTexts()).join('\n')
    expect(text).toContain('Greenleaf Market')
    expect(text).toContain('Receipt · £5.34 · 3 items')
    expect(text).toContain('2 receipts')
    expect(text).toContain('Corner Chemist · Greenleaf Market · £4.49')
    expect(text).toContain('Receipt photo')
    expect(text).toContain('No items or total found')
    expect(text).not.toMatch(/TEL: 0116|VAT 123|chance to win/)
    // A photo that is not a receipt keeps its text.
    expect(text).toContain('A view of the sea from the cliff path')
  }
})

// Owner, 2026-11-25: "under receipts section there is no side arrow on top to navigate to previous month". Receipts steps between its
// months with the arrows Accounts has, and a receipt read as dated in a later month is reachable too (it appeared nowhere).
test('Receipts steps between months with the arrows in the title row, later ones included, and an empty month still has them', async ({ page }, testInfo) => {
  // Read as dated 5 November though it was added today, the 24th of October.
  const misdated = receiptEntry('f1', '2026-10-24', reading('Lidl', '2026-11-05', [['Bread', 120]]))
  await restoreBackup(page, testInfo.outputPath('stepper.json'), backupWith({ entries: [...ENTRIES, misdated] }, SATURDAY))
  await page.goto('./#/money')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  const months = page.getByRole('navigation', { name: 'Months' })
  // This month: back to September, and on to the November one that was dated ahead.
  await expect(page.getByRole('paragraph').filter({ hasText: /^October so far$/ })).toBeVisible()
  await expect(months.getByRole('link', { name: 'Later: November 2026' })).toBeVisible()
  await months.getByRole('link', { name: 'Earlier: September 2026' }).click()
  await expect(page.getByRole('paragraph').filter({ hasText: /^September 2026$/ })).toBeVisible()
  await expect(page.getByRole('strong')).toHaveText('£2.40 spent')
  // Still on Receipts, and the arrows go back to this month.
  await months.getByRole('link', { name: 'Later: October 2026' }).click()
  await expect(page).toHaveURL(/#\/money$/)
  await expect(page.getByRole('strong')).toHaveText('£59.39 spent')
  // The later month holds the misdated receipt, and a way back.
  await months.getByRole('link', { name: 'Later: November 2026' }).click()
  await expect(page.getByRole('strong')).toHaveText('£1.20 spent')
  await expect(months.getByRole('link', { name: 'Earlier: October 2026' })).toBeVisible()
  await expect(months.getByRole('link', { name: /^Later/ })).toHaveCount(0)
})

test('a month with nothing in it still has the arrows on Receipts, so there is a way back', async ({ page }, testInfo) => {
  await restoreReceipts(page, testInfo.outputPath('empty-month.json'))
  await page.goto('./#/money/2026-07')
  await page.getByRole('button', { name: 'Receipts', exact: true }).click()
  await expect(page.getByText('No receipts counted in July 2026.')).toBeVisible()
  const months = page.getByRole('navigation', { name: 'Months' })
  await months.getByRole('link', { name: 'Later: September 2026' }).click()
  await expect(page.getByRole('strong')).toHaveText('£2.40 spent')
})
