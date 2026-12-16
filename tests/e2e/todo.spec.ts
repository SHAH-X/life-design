import { expect, type Page, test } from '@playwright/test'
import { toDateKey } from '../../src/lib/dates'
import { captureBox, swipe } from './helpers'
import { expectCleanLayout } from './layout'

// The to-do list on Today (v0.67). Fictional example data.

// Without the service worker: its first-visit banner covers the foot of the page until it's tapped away.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 14, 10))
  await page.goto('./#/today')
})

const TODAY = toDateKey(new Date(2026, 9, 14))
const list = (page: Page) => page.getByRole('region', { name: 'To do' })

async function add(page: Page, lines: string, day?: 'Today' | 'Tomorrow') {
  await list(page).getByRole('button', { name: '+ Something to do' }).click()
  const sheet = page.getByRole('dialog', { name: 'Something to do' })
  await expect(sheet.getByLabel(/^What needs doing/)).toBeFocused()
  await sheet.getByLabel(/^What needs doing/).fill(lines)
  if (day) await sheet.getByLabel('Day').selectOption(day.toLowerCase())
  await sheet.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(sheet.getByLabel(/^What needs doing/)).toHaveValue('')
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toHaveCount(0)
}

test('a to-do a line; three show, a later day waits in the whole list, and a tick can be undone', async ({ page }) => {
  await add(page, 'Pay the water bill\n\nCall the dentist\nBuy stamps')
  const rows = list(page).locator('.todo-words:not(.done)')
  await expect(rows).toHaveText(['Pay the water bill', 'Call the dentist', 'Buy stamps'])

  await add(page, 'Post the parcel', 'Today')
  await add(page, 'Water the plants', 'Tomorrow')
  await expect(rows).toHaveText(['Post the parcelToday', 'Pay the water bill', 'Call the dentist'])
  await expect(list(page).getByRole('link', { name: 'See all (5)' })).toBeVisible()
  await expectCleanLayout(page, 'today with to-dos')

  await list(page).getByRole('button', { name: 'Tick off Post the parcel' }).click()
  await expect(rows).toHaveText(['Pay the water bill', 'Call the dentist', 'Buy stamps'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveText(['Post the parcelToday', 'Pay the water bill', 'Call the dentist'])

  // Kept after a restart; the writing box is still first.
  await page.reload()
  await expect(rows).toHaveCount(3)
  await expect(captureBox(page)).toBeVisible()

  await list(page).getByRole('link', { name: 'See all (5)' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'To do' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Water the plants/ })).toContainText('Tomorrow · Once')
})

test('tap one to give it a day or take it off; swipe to delete, with Undo', async ({ page }) => {
  await add(page, 'Renew the library card')
  const words = list(page).getByRole('button', { name: /^Renew the library card/ })
  await words.click()
  let sheet = page.getByRole('dialog', { name: 'To-do' })
  // It opens on its rows, with no "I did it" (the circle does that) and no keyboard over them.
  await expect(sheet.getByRole('button', { name: 'I did it' })).toHaveCount(0)
  await expect(sheet.getByRole('textbox', { name: 'What will you do?' })).not.toBeFocused()
  await sheet.getByLabel('Day').selectOption('date')
  await sheet.getByLabel('Date', { exact: true }).fill(TODAY)
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue(TODAY)
  await expectCleanLayout(page, 'to-do sheet with a day')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(words).toContainText('Today')

  // "Any day" takes it off.
  await words.click()
  sheet = page.getByRole('dialog', { name: 'To-do' })
  await sheet.getByLabel('Day').selectOption('any')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(words).toHaveText('Renew the library card')

  // A later day moves it off Today, to wait under All.
  await words.click()
  sheet = page.getByRole('dialog', { name: 'To-do' })
  await sheet.getByLabel('Day').selectOption('tomorrow')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(words).toHaveCount(0)
  await expect(list(page).getByRole('link', { name: 'All (1)' })).toBeVisible()
  await add(page, 'Renew the bus pass')
  await expect(list(page).getByRole('link', { name: 'All (2)' })).toBeVisible()
  const pass = list(page).getByRole('button', { name: /^Renew the bus pass/ })

  await swipe(page, pass, -150)
  await page.getByRole('button', { name: 'Delete Renew the bus pass' }).click()
  await expect(pass).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(pass).toBeVisible()
})

test('a ticked one stays crossed out until the day ends, and its circle brings it back', async ({ page }) => {
  await add(page, 'Buy stamps')
  await list(page).getByRole('button', { name: 'Tick off Buy stamps' }).click()
  const crossed = list(page).locator('.todo-words.done')
  await expect(crossed).toHaveText('Buy stamps')
  await expect(crossed.locator('span').first()).toHaveCSS('text-decoration-line', 'line-through')
  // With nothing left to do, the way to the whole list is still there.
  await expect(list(page).getByRole('link', { name: 'See all', exact: true })).toBeVisible()

  await page.reload()
  await expect(crossed).toHaveCount(1)
  // After the reload, so the check is of the list and not of the messages floating over it.
  await expectCleanLayout(page, 'today with a ticked to-do')
  await list(page).getByRole('button', { name: 'Bring back Buy stamps' }).click()
  await expect(crossed).toHaveCount(0)
  await expect(list(page).getByRole('button', { name: 'Tick off Buy stamps' })).toBeVisible()

  // A moment later (a double tap is ignored), tick it again; the next day it is under Finished only.
  await page.clock.setFixedTime(new Date(2026, 9, 14, 10, 1))
  await list(page).getByRole('button', { name: 'Tick off Buy stamps' }).click()
  await expect(crossed).toHaveCount(1)
  await page.clock.setFixedTime(new Date(2026, 9, 15, 10))
  await page.reload()
  await expect(list(page).getByRole('button', { name: '+ Something to do' })).toBeVisible()
  await expect(crossed).toHaveCount(0)
  await page.goto('./#/insights/steps')
  await page.getByText('Finished (1)').click()
  await expect(page.getByRole('button', { name: /^Buy stamps/ })).toContainText('Done')
})

test('the add box stays open: send by Return or the arrow, one after another, each once', async ({ page }) => {
  await list(page).getByRole('button', { name: '+ Something to do' }).click()
  const sheet = page.getByRole('dialog', { name: 'Something to do' })
  const box = sheet.getByLabel(/^What needs doing/)
  const send = sheet.getByRole('button', { name: 'Add', exact: true })
  await expect(send).toBeDisabled()

  await box.fill('Buy stamps')
  await box.press('Enter')
  await expect(box).toHaveValue('')
  await expect(box).toBeFocused()
  await expect(sheet.getByRole('status')).toHaveText('Added: Buy stamps')

  await box.fill('Post the parcel\nCall the dentist')
  await send.dblclick()
  await expect(sheet.getByRole('status')).toHaveText('Added 2 to-dos')
  await expectCleanLayout(page, 'add box')

  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(list(page).locator('.todo-words')).toHaveCount(3)
})

test('the whole list opened from Today goes back to Today', async ({ page }) => {
  await add(page, 'Renew the bus pass')
  await list(page).getByRole('link', { name: /^See all/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'To do' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Today' }).click()
  await expect(page).toHaveURL(/#\/today$/)
  await expect(list(page)).toContainText('Renew the bus pass')
})

test('another day has no to-do list: it is what to do now', async ({ page }) => {
  await add(page, 'Buy stamps')
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Yesterday' })).toBeVisible()
  await expect(list(page)).toHaveCount(0)
})
