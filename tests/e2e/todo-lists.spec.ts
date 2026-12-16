import { expect, type Page, test } from '@playwright/test'
import { backupWith, freeWriting, restoreBackup } from './seed'
import { expectCleanLayout } from './layout'

// Lists on Today, and what you buy often (v0.69). Fictional example data.

const NOW = new Date(2026, 9, 14, 10)

// Without the service worker: its first-visit banner covers the foot of the page until it's tapped away.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await page.goto('./#/today')
})

const todos = (page: Page) => page.getByRole('region', { name: 'To do' })
const tabs = (page: Page) => page.getByRole('group', { name: 'Lists' })
const tab = (page: Page, name: string) => tabs(page).getByRole('button', { name, exact: true })
const addSheet = (page: Page) => page.getByRole('dialog', { name: 'Something to do' })
const box = (page: Page) => addSheet(page).getByLabel(/^What (needs doing|do you need)/)

async function add(page: Page, words: string) {
  await todos(page).getByRole('button', { name: '+ Something to do' }).click()
  await box(page).fill(words)
  await addSheet(page).getByRole('button', { name: 'Add', exact: true }).click()
  await expect(box(page)).toHaveValue('')
  await addSheet(page).getByRole('button', { name: 'Close' }).click()
  await expect(addSheet(page)).toHaveCount(0)
}

test('each list shows its own, is remembered, and can be moved between', async ({ page }) => {
  await add(page, 'Ring the plumber')
  await tab(page, 'Work').click()
  await add(page, 'Send the slides\nBook the room\nOrder toner\nWater the office plant')
  await expect(todos(page).locator('.todo-words')).toHaveCount(4)
  await tab(page, 'All').click()
  await expect(todos(page).locator('.todo-words')).toHaveCount(3)
  await expect(todos(page).getByRole('button', { name: /^Send the slides/ })).toContainText('Work')
  await expectCleanLayout(page, 'today with lists')

  await tab(page, 'Health').click()
  await expect(todos(page).locator('.todo-words')).toHaveCount(0)
  await page.reload()
  await expect(tab(page, 'Health')).toHaveAttribute('aria-pressed', 'true')

  await tab(page, 'All').click()
  await todos(page).getByRole('button', { name: /^Send the slides/ }).click()
  const sheet = page.getByRole('dialog', { name: 'To-do' })
  await sheet.getByLabel('List').selectOption({ label: 'Health' })
  await sheet.getByRole('button', { name: 'Save' }).click()
  await tab(page, 'Health').click()
  await expect(todos(page).locator('.todo-words')).toHaveText(['Send the slides'])

  // The whole list follows the same choice, and goes back to Today.
  await todos(page).getByRole('link', { name: 'See all (1)' }).click()
  await expect(page.getByRole('button', { name: /^Send the slides/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Book the room/ })).toHaveCount(0)
  await expectCleanLayout(page, 'one list, whole')
  await page.getByRole('link', { name: 'Back to Today' }).click()
  await expect(page).toHaveURL(/#\/today$/)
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

  await todos(page).getByRole('button', { name: 'Edit list' }).click()
  sheet = page.getByRole('dialog', { name: 'Edit list' })
  await sheet.getByLabel('List name').fill('Allotment')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(tab(page, 'Allotment')).toBeVisible()

  await todos(page).getByRole('button', { name: 'Edit list' }).click()
  await sheet.getByRole('button', { name: 'Delete list' }).click()
  await expect(tab(page, 'Allotment')).toHaveCount(0)
  await expect(todos(page).locator('.todo-words')).toHaveText(['Order seeds'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(tab(page, 'Allotment')).toBeVisible()

  // One tap on an idea makes it.
  await tabs(page).getByRole('button', { name: 'New list' }).click()
  await page.getByRole('dialog', { name: 'New list' }).getByRole('button', { name: 'Travel' }).click()
  await expect(tab(page, 'Travel')).toHaveAttribute('aria-pressed', 'true')
  // Shopping can be renamed, not deleted.
  await tab(page, 'Shopping').click()
  await todos(page).getByRole('button', { name: 'Edit list' }).click()
  await expect(sheet.getByRole('button', { name: 'Delete list' })).toHaveCount(0)
})

test('on Shopping, what you buy often is one tap, and typing finds the rest', async ({ page }, testInfo) => {
  const items = (names: string[]) => names.map((name) => ({ name, price: 100, quantity: 1 }))
  const bought = (id: string, daysAgo: number, names: string[]) => ({
    ...freeWriting(id, '', daysAgo, NOW),
    photos: [{ id: `${id}-photo`, text: null, receipt: true, ai: { by: 'Gemini · gemini-test', at: 1, text: '', description: '', receipt: { shop: 'Corner Shop', date: null, currency: '£', items: items(names), total: names.length * 100 } } }],
  })
  await restoreBackup(page, testInfo.outputPath('bought.json'), backupWith({ entries: [bought('r1', 2, ['OAT DRINK', 'Bananas', 'Sponges']), bought('r2', 9, ['OAT DRINK', 'Bananas'])] }, NOW))
  await page.goto('./#/today')

  await tab(page, 'Shopping').click()
  await todos(page).getByRole('button', { name: '+ Something to do' }).click()
  const often = addSheet(page).getByRole('group', { name: 'Often bought' })
  await expect(often.getByRole('button')).toHaveText(['Bananas', 'Oat drink'])
  await expectCleanLayout(page, 'add to the shopping list')

  await often.getByRole('button', { name: 'Add Bananas' }).click()
  await expect(often.getByRole('button', { name: 'Bananas, added' })).toBeDisabled()
  await expect(addSheet(page).getByRole('status')).toHaveText('Added: Bananas')

  await box(page).fill('spo')
  await often.getByRole('button', { name: 'Add Sponges' }).click()
  await expect(box(page)).toHaveValue('')
  await addSheet(page).getByRole('button', { name: 'Close' }).click()
  await expect(todos(page).locator('.todo-words')).toHaveText([/Sponges|Bananas/, /Sponges|Bananas/])

  // Already on the list, so not offered again; another list is offered nothing.
  await todos(page).getByRole('button', { name: '+ Something to do' }).click()
  await expect(often.getByRole('button')).toHaveText(['Oat drink'])
  await addSheet(page).getByLabel('List').selectOption({ label: 'Work' })
  await expect(often).toHaveCount(0)
})
