import { expect, type Page, test } from '@playwright/test'
import { backupWith, freeWriting, restoreBackup } from './seed'
import { expectCleanLayout } from './layout'

// Lists on To do, and groceries to search and pick from (v0.69; its own tab v0.70). Fictional example data.

const NOW = new Date(2026, 9, 14, 10)

// Without the service worker: its first-visit banner covers the foot of the page until it's tapped away.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await page.goto('./#/todo')
})

const shown = (page: Page) => page.locator('main .todo-list:not(.suggestions .todo-list):not(details .todo-list) .todo-text')
const tabs = (page: Page) => page.getByRole('group', { name: 'Lists' })
const tab = (page: Page, name: string) => tabs(page).getByRole('button', { name, exact: true })
const addRow = (page: Page) => page.getByRole('button', { name: 'Add it to your list +' })
const bar = (page: Page) => page.getByRole('dialog', { name: 'Add to your list' })
const box = (page: Page) => bar(page).getByLabel('What needs doing?')

async function close(page: Page) {
  // A second tap straight after sending is meant for the arrow, so Done waits a moment.
  await page.waitForTimeout(350)
  await bar(page).getByRole('button', { name: 'Done', exact: true }).click()
  await expect(bar(page)).toHaveCount(0)
}

async function add(page: Page, words: string) {
  await addRow(page).click()
  await box(page).fill(words)
  await bar(page).getByRole('button', { name: 'Add', exact: true }).click()
  await expect(box(page)).toHaveValue('')
  await close(page)
}

test('each list shows its own, is remembered, and can be moved between', async ({ page }) => {
  await add(page, 'Ring the plumber')
  await tab(page, 'Work').click()
  await add(page, 'Send the slides\nBook the room')
  await expect(shown(page)).toHaveText(['Send the slides', 'Book the room'])
  await tab(page, 'All').click()
  await expect(shown(page)).toHaveCount(3)
  await expect(page.getByRole('button', { name: /^Send the slides/ })).toContainText('Work')
  await expectCleanLayout(page, 'to do with lists')

  await tab(page, 'Health').click()
  await expect(shown(page)).toHaveCount(0)
  await expect(page.getByText('Nothing on Health yet.')).toBeVisible()
  await page.reload()
  await expect(tab(page, 'Health')).toHaveAttribute('aria-pressed', 'true')

  await tab(page, 'All').click()
  await page.getByRole('button', { name: /^Send the slides/ }).click()
  const sheet = page.getByRole('dialog', { name: 'To-do' })
  await sheet.getByLabel('List').selectOption({ label: 'Health' })
  await sheet.getByRole('button', { name: 'Save' }).click()
  await tab(page, 'Health').click()
  await expect(shown(page)).toHaveText(['Send the slides'])
})

test('make your own list, rename it, delete it and undo', async ({ page }) => {
  await tabs(page).getByRole('button', { name: 'New list' }).click()
  let sheet = page.getByRole('dialog', { name: 'New list' })
  await expect(sheet.getByLabel('List name')).toBeFocused()
  await sheet.getByLabel('List name').fill('work')
  await sheet.getByRole('button', { name: 'Create' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('You already have a list called Work.')
  await expectCleanLayout(page, 'new list sheet')
  await sheet.getByLabel('List name').fill('Garden')
  await sheet.getByRole('button', { name: 'Create' }).click()
  await expect(tab(page, 'Garden')).toHaveAttribute('aria-pressed', 'true')
  await add(page, 'Order seeds')

  await page.getByRole('button', { name: 'Edit list' }).click()
  sheet = page.getByRole('dialog', { name: 'Edit list' })
  await sheet.getByLabel('List name').fill('Allotment')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(tab(page, 'Allotment')).toBeVisible()

  await page.getByRole('button', { name: 'Edit list' }).click()
  await sheet.getByRole('button', { name: 'Delete list' }).click()
  await expect(tab(page, 'Allotment')).toHaveCount(0)
  await expect(shown(page)).toHaveText(['Order seeds'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(tab(page, 'Allotment')).toBeVisible()

  // One tap on an idea makes it.
  await tabs(page).getByRole('button', { name: 'New list' }).click()
  await page.getByRole('dialog', { name: 'New list' }).getByRole('button', { name: 'Travel' }).click()
  await expect(tab(page, 'Travel')).toHaveAttribute('aria-pressed', 'true')
  // Shopping can be renamed, not deleted.
  await tab(page, 'Shopping').click()
  await page.getByRole('button', { name: 'Edit list' }).click()
  await expect(sheet.getByRole('button', { name: 'Delete list' })).toHaveCount(0)
})

test('on Shopping, what you buy often is one tap, every size is one thing, and the rest can be searched', async ({ page }, testInfo) => {
  const items = (names: string[]) => names.map((name) => ({ name, price: 100, quantity: 1 }))
  const bought = (id: string, daysAgo: number, names: string[]) => ({
    ...freeWriting(id, '', daysAgo, NOW),
    photos: [{ id: `${id}-photo`, text: null, receipt: true, ai: { by: 'Gemini · gemini-test', at: 1, text: '', description: '', receipt: { shop: 'Corner Shop', date: null, currency: '£', items: items(names), total: names.length * 100 } } }],
  })
  const once = ['Sponges', 'Rice', 'Honey', 'Lemons', 'Crackers', 'Yoghurt', 'Pasta', 'Onions', 'Carrots', 'Soap']
  await restoreBackup(page, testInfo.outputPath('bought.json'), backupWith({ entries: [bought('r1', 2, ['OAT DRINK 1L', 'Bananas', ...once]), bought('r2', 9, ['OAT DRINK 2L', 'Bananas'])] }, NOW))
  await page.goto('./#/todo')
  await tab(page, 'Shopping').click()

  const offered = page.getByRole('region', { name: 'Suggestions' })
  const names = offered.locator('.suggestion-name:visible')
  await expect(offered.getByRole('heading', { name: 'Often bought' })).toBeVisible()
  await expect(names).toHaveText(['Bananas', 'Oat drink'])
  await expectCleanLayout(page, 'shopping suggestions')
  // Everything bought is there too, folded by aisle.
  const fold = (aisle: string) => offered.locator('details', { has: page.locator('summary', { hasText: aisle }) })
  await fold('Fruit and veg').locator('summary').click()
  await expect(fold('Fruit and veg').locator('.suggestion-name')).toHaveText(['Bananas', 'Carrots', 'Lemons', 'Onions'])
  await expectCleanLayout(page, 'shopping, an aisle open')
  await fold('Fruit and veg').locator('summary').click()

  // One tap adds, and the row stays where it was, ticked.
  const row = offered.getByRole('button', { name: 'Add Bananas' })
  const before = (await row.boundingBox())!.y
  await row.click()
  const added = offered.getByRole('button', { name: 'Bananas, added' })
  await expect(added).toBeDisabled()
  await expect(shown(page)).toHaveText(['Bananas'])
  await expect.poll(async () => Math.abs((await added.boundingBox())!.y - before)).toBeLessThan(2)

  // Search finds what's bought once too.
  await offered.getByRole('searchbox', { name: "Search what you've bought" }).fill('car')
  await expect(names).toHaveText(['Carrots'])
  await offered.getByRole('button', { name: 'Add Carrots' }).click()
  await offered.getByRole('searchbox').fill('zzz')
  await expect(offered).toContainText('Nothing bought before matches.')

  // Typing in the add bar offers them too; what's on the list isn't offered again.
  await addRow(page).click()
  const matches = bar(page).getByRole('group', { name: 'Bought before' })
  await box(page).fill('spo')
  await matches.getByRole('button', { name: 'Add Sponges' }).click()
  await expect(box(page)).toHaveValue('')
  await expect(bar(page).getByRole('status')).toHaveText('Added: Sponges')
  await box(page).fill('ban')
  await expect(matches).toHaveCount(0)
  await expectCleanLayout(page, 'add to the shopping list')
  await box(page).fill('')
  await close(page)
  await expect(shown(page)).toHaveCount(3)

  // Another list is offered nothing.
  await tab(page, 'Work').click()
  await expect(offered).toHaveCount(0)
})

test('on Shopping, one taken off the list again can be added again', async ({ page }, testInfo) => {
  const items = ['Bananas', 'Rice'].map((name) => ({ name, price: 100, quantity: 1 }))
  const entry = {
    ...freeWriting('r1', '', 2, NOW),
    photos: [{ id: 'r1-photo', text: null, receipt: true, ai: { by: 'Gemini · gemini-test', at: 1, text: '', description: '', receipt: { shop: 'Corner Shop', date: null, currency: '£', items, total: 200 } } }],
  }
  await restoreBackup(page, testInfo.outputPath('bought.json'), backupWith({ entries: [entry] }, NOW))
  await page.goto('./#/todo')
  await tab(page, 'Shopping').click()
  const offered = page.getByRole('region', { name: 'Suggestions' })

  // Deleted.
  await offered.getByRole('button', { name: 'Add Bananas' }).click()
  await expect(shown(page)).toHaveText(['Bananas'])
  await shown(page).filter({ hasText: 'Bananas' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await offered.getByRole('button', { name: 'Add Bananas' }).click()
  await expect(shown(page)).toHaveText(['Bananas'])
  await expect(offered.getByRole('button', { name: 'Bananas, added' })).toBeDisabled()

  // Ticked off.
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Tick off Bananas' }).click()
  await expect(offered.getByRole('button', { name: 'Add Bananas' })).toBeEnabled()
})

test('Shopping is crossed off by aisle, and under All it is one card', async ({ page }) => {
  await add(page, 'Ring the plumber')
  await tab(page, 'Shopping').click()
  await add(page, 'Tomato soup\nChocolate milk\nBananas')
  const aisle = (name: string) => page.getByRole('region', { name, exact: true }).locator('.todo-text')
  await expect(aisle('Fruit and veg')).toHaveText(['Bananas'])
  await expect(aisle('Cupboard')).toHaveText(['Tomato soup'])
  await expect(aisle('Dairy and eggs')).toHaveText(['Chocolate milk'])
  await expectCleanLayout(page, 'shopping by aisle')

  await tab(page, 'All').click()
  await expect(shown(page)).toHaveText(['Ring the plumber'])
  await page.getByRole('button', { name: 'Shopping · 3 items' }).click()
  await expect(tab(page, 'Shopping')).toHaveAttribute('aria-pressed', 'true')
})

test('a ticked grocery is under no Done list; a ticked to-do is', async ({ page }) => {
  await add(page, 'Ring the plumber')
  await tab(page, 'Shopping').click()
  await add(page, 'Bananas\nRice')
  await page.getByRole('button', { name: 'Tick off Bananas' }).click()
  await expect(shown(page)).toHaveText(['Rice'])
  await expect(page.getByText(/^Done \(/)).toHaveCount(0)
  // A slip is taken back with Undo.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(shown(page)).toHaveCount(2)
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Tick off Bananas' }).click()

  await tab(page, 'All').click()
  await expect(page.getByText(/^Done \(/)).toHaveCount(0)
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Tick off Ring the plumber' }).click()
  await expect(page.getByText('Done (1)')).toBeVisible()
})

test('Sort with AI sends only the names the phone can’t place, and groups them', async ({ page }) => {
  const sent: string[] = []
  await page.route('https://api.groq.com/**', async (route) => {
    sent.push(route.request().postData() ?? '')
    const content = JSON.stringify({ items: [{ n: 1, aisle: 'Cupboard', emoji: '🍯' }] })
    await route.fulfill({ json: { choices: [{ message: { content } }] } })
  })
  await tab(page, 'Shopping').click()
  await add(page, 'Bananas\nJaggery')
  await expect(page.getByRole('region', { name: 'Other', exact: true }).locator('.todo-text')).toHaveText(['Jaggery'])
  await expect(page.getByRole('link', { name: 'Set up AI' })).toBeVisible()

  await page.evaluate(async () => {
    const open = indexedDB.open('life-design')
    await new Promise((resolve) => (open.onsuccess = resolve))
    const tx = open.result.transaction('settings', 'readwrite')
    tx.objectStore('settings').put({ key: 'aiKey', value: 'gsk_test_abcd', updatedAt: 1 })
    tx.objectStore('settings').put({ key: 'aiModel', value: 'test-model', updatedAt: 1 })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    open.result.close()
  })
  await page.reload()

  const sorting = page.getByRole('region', { name: 'Sort with AI' })
  await expect(sorting).toContainText('Sends their names to Groq when you tap.')
  expect(sent).toEqual([])
  await sorting.getByRole('button', { name: 'Sort 1 item with AI' }).click()
  await expect(page.getByRole('region', { name: 'Cupboard', exact: true }).locator('.todo-text')).toHaveText(['Jaggery'])
  await expect(sorting).toHaveCount(0)
  expect(sent).toHaveLength(1)
  expect(JSON.parse(sent[0]!).messages[1].content).toBe('1. Jaggery')
})
