import { expect, type Locator, type Page, test } from '@playwright/test'
import { toDateKey } from '../../src/lib/dates'
import { captureBox, swipe } from './helpers'
import { expectCleanLayout } from './layout'

// To do, its own tab (v0.67 on Today; its own tab and add bar v0.70). Fictional example data.

// Without the service worker: its first-visit banner covers the foot of the page until it's tapped away.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 14, 10))
  await page.goto('./#/todo')
})

const TODAY = toDateKey(new Date(2026, 9, 14))
const open = (page: Page) => page.locator('main .todo-words:not(.done) .todo-text')
const addRow = (page: Page) => page.getByRole('button', { name: 'Add it to your list +' })
const bar = (page: Page) => page.getByRole('dialog', { name: 'Add to your list' })
const box = (page: Page) => bar(page).getByLabel('What needs doing?')
const send = (page: Page) => bar(page).getByRole('button', { name: 'Add', exact: true })
const done = (page: Page) => bar(page).getByRole('button', { name: 'Done', exact: true })
const whenChip = (dialog: Locator, name: string) => dialog.getByRole('group', { name: 'When' }).getByRole('button', { name, exact: true })

interface More {
  day?: 'Today' | 'Tomorrow' | 'Weekend' | 'Someday'
  priority?: 'High' | 'Medium' | 'Low'
  repeats?: 'Weekly' | 'Monthly'
}

async function add(page: Page, lines: string, { day, priority, repeats }: More = {}) {
  await addRow(page).click()
  await expect(box(page)).toBeFocused()
  await box(page).fill(lines)
  if (day) await whenChip(bar(page), day).click()
  if (priority) await bar(page).getByLabel('Priority').selectOption({ label: priority })
  if (repeats) await bar(page).getByLabel('Repeats').selectOption({ label: repeats })
  await send(page).click()
  await expect(box(page)).toHaveValue('')
  // A second tap straight after sending is meant for the arrow, so Done waits a moment.
  await page.waitForTimeout(350)
  await done(page).click()
  await expect(bar(page)).toHaveCount(0)
}

test('the list stays in view while adding; send by Return or the arrow, each once, then Done', async ({ page }) => {
  await addRow(page).click()
  await expect(box(page)).toBeFocused()
  await expect(done(page)).toBeVisible()
  await expect(send(page)).toHaveCount(0)

  await box(page).fill('Buy stamps')
  await box(page).press('Enter')
  await expect(box(page)).toHaveValue('')
  await expect(box(page)).toBeFocused()
  await expect(bar(page).getByRole('status')).toHaveText('Added: Buy stamps')
  await expect(open(page)).toHaveText(['Buy stamps'])
  await expect(open(page).first()).toBeInViewport()

  // Twice on the arrow adds once, and doesn't close the bar with the second.
  await box(page).fill('Post the parcel\nCall the dentist')
  await send(page).dblclick()
  await expect(bar(page).getByRole('status')).toHaveText('Added 2 to-dos')
  await expect(bar(page)).toBeVisible()
  await expect(open(page)).toHaveCount(3)
  // The bar is at the foot: the rows just added are above it, not behind it.
  const last = await open(page).last().boundingBox()
  const barBox = await bar(page).boundingBox()
  expect(last!.y + last!.height).toBeLessThanOrEqual(barBox!.y)
  await expectCleanLayout(page, 'add bar')

  await page.waitForTimeout(350)
  await done(page).click()
  await expect(bar(page)).toHaveCount(0)
})

test('High, Medium and Low head their own groups; a tick can be undone and is kept under Done', async ({ page }) => {
  await add(page, 'Pay the water bill')
  await add(page, 'Call the dentist', { priority: 'Low' })
  await add(page, 'Post the parcel', { priority: 'High', day: 'Today' })
  await expect(page.locator('h2.priority-head')).toHaveText(['High', 'Low', 'Other'])
  await expect(open(page)).toHaveText(['Post the parcel', 'Call the dentist', 'Pay the water bill'])
  await expectCleanLayout(page, 'to do with priorities')

  await page.getByRole('button', { name: 'Tick off Post the parcel' }).click()
  await expect(open(page)).toHaveText(['Call the dentist', 'Pay the water bill'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(open(page)).toHaveCount(3)

  // A moment later: a double tap is ignored.
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Tick off Post the parcel' }).click()
  await expect(open(page)).toHaveCount(2)
  await page.reload()
  await page.getByText('Done (1)').click()
  await expect(page.getByRole('button', { name: /^Post the parcel/ })).toContainText('Done')
  await page.getByRole('button', { name: 'Bring back Post the parcel' }).click()
  await expect(open(page)).toHaveCount(3)
})

test('a weekly one comes back when ticked, and Undo takes the new one off again', async ({ page }) => {
  await add(page, 'Water the plants', { day: 'Today', repeats: 'Weekly' })
  const row = page.getByRole('button', { name: /^Water the plants/ })
  await expect(row).toContainText('Today · Weekly')

  // Ticked: that one is done, and next week's is there in its place.
  const tick = page.getByRole('button', { name: 'Tick off Water the plants' })
  await tick.click()
  await expect(page.getByText('Done (1)')).toBeVisible()
  await expect(open(page)).toHaveText(['Water the plants'])
  await expect(page.locator('main .todo-words:not(.done)')).toContainText('Wed 21 · Weekly')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('main .todo-words:not(.done)')).toContainText('Today · Weekly')
  await expect(page.getByText(/^Done \(/)).toHaveCount(0)

  await page.waitForTimeout(350)
  await tick.click()
  await expect(page.getByText('Done (1)')).toBeVisible()
  // It comes round a week later.
  await page.clock.setFixedTime(new Date(2026, 9, 21, 10))
  await page.reload()
  await expect(page.locator('main .todo-words:not(.done)')).toContainText('Today · Weekly')
  await expect(open(page)).toHaveCount(1)
})

test('tap one to give it a day or take it off; swipe to delete, with Undo', async ({ page }) => {
  await add(page, 'Renew the library card')
  const words = page.getByRole('button', { name: /^Renew the library card/ })
  const sheet = page.getByRole('dialog', { name: 'To-do' })
  await words.click()
  // It opens on its rows, with no "I did it" (the circle does that) and no keyboard over them.
  await expect(sheet.getByRole('button', { name: 'I did it' })).toHaveCount(0)
  await expect(sheet.getByRole('textbox', { name: 'What will you do?' })).not.toBeFocused()
  await whenChip(sheet, 'Date…').click()
  await expect(sheet.getByLabel('Date', { exact: true })).toBeFocused()
  await sheet.getByLabel('Date', { exact: true }).fill(TODAY)
  await expect(sheet.getByLabel('Date', { exact: true })).toHaveValue(TODAY)
  await expectCleanLayout(page, 'to-do sheet with a day')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(words).toContainText('Today')

  // The chosen chip tapped again takes it off.
  await words.click()
  await expect(whenChip(sheet, 'Today')).toHaveAttribute('aria-pressed', 'true')
  await whenChip(sheet, 'Today').click()
  await expect(whenChip(sheet, 'Today')).toHaveAttribute('aria-pressed', 'false')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(words).toHaveText('Renew the library card')

  await swipe(page, words, -150)
  await page.getByRole('button', { name: 'Delete Renew the library card' }).click()
  await expect(words).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(words).toBeVisible()
})

test('one tap gives a day; Someday puts it aside, off the list and Today, until it has one', async ({ page }) => {
  await add(page, 'Fix the shelf', { day: 'Weekend' })
  const shelf = page.getByRole('button', { name: /^Fix the shelf/ })
  await expect(shelf).toContainText('Sat 17')
  await add(page, 'Water the plants', { day: 'Today' })

  await addRow(page).click()
  await whenChip(bar(page), 'Weekend').click()
  await whenChip(bar(page), 'Someday').click()
  await box(page).fill('Learn to juggle')
  await send(page).click()
  await expect(bar(page).getByRole('status')).toHaveText('Added to Someday: Learn to juggle')
  await page.waitForTimeout(350)
  await done(page).click()
  // Folded away under Someday, out of sight.
  await expect(open(page).filter({ visible: true })).toHaveText(['Water the plants', 'Fix the shelf'])

  // Put aside: not on Today either.
  await page.goto('./#/today')
  const card = page.getByRole('region', { name: 'To do' })
  await expect(card.locator('.todo-text')).toHaveText(['Water the plants'])

  await page.goto('./#/todo')
  await page.getByText('Someday (1)').click()
  const juggle = page.getByRole('button', { name: /^Learn to juggle/ })
  await juggle.click()
  const sheet = page.getByRole('dialog', { name: 'To-do' })
  await expect(whenChip(sheet, 'Someday')).toHaveAttribute('aria-pressed', 'true')
  await whenChip(sheet, 'Tomorrow').click()
  await expectCleanLayout(page, 'to-do sheet with its days')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/^Someday \(/)).toHaveCount(0)
  await expect(juggle).toContainText('Tomorrow')

  // What to buy has no day.
  await page.getByRole('group', { name: 'Lists' }).getByRole('button', { name: 'Shopping', exact: true }).click()
  await addRow(page).click()
  await expect(box(page)).toBeFocused()
  await expect(bar(page).getByRole('group', { name: 'When' })).toHaveCount(0)
})

test('Today shows up to three to-dos, most urgent first, to tick off or open there', async ({ page }) => {
  await add(page, 'Water the plants', { day: 'Tomorrow' })
  await add(page, 'Sort the bookshelf\nBuy stamps\nPost the parcel')
  await add(page, 'Call the dentist', { priority: 'High' })
  await page.goto('./#/today')
  await expect(captureBox(page)).toBeVisible()
  const card = page.getByRole('region', { name: 'To do' })
  const words = card.locator('.todo-text')
  // Four could be done today: three show, the High one first; tomorrow's doesn't count.
  await expect(words).toHaveCount(3)
  await expect(words.first()).toHaveText('Call the dentist')
  await expect(card.getByRole('link', { name: 'All 4 to-dos' })).toBeVisible()
  await expectCleanLayout(page, 'today with things to do')

  // Ticked here: gone, the next moves up, and Undo brings it back.
  await card.getByRole('button', { name: 'Tick off Call the dentist' }).click()
  await expect(card.getByText('Call the dentist')).toHaveCount(0)
  await expect(words).toHaveCount(3)
  await expect(card.getByRole('link', { name: 'All to-dos' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(words.first()).toHaveText('Call the dentist')

  // Its words open the same sheet as on the To do tab.
  await card.getByRole('button', { name: 'Call the dentist', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByLabel('Priority')).toHaveValue('high')
  await sheet.getByRole('button', { name: 'Close' }).click()

  // Another day has none of it; the last line leads to the tab.
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: 'Next day' }).click()
  await card.getByRole('link', { name: 'All 4 to-dos' }).click()
  await expect(page).toHaveURL(/#\/todo$/)
  await expect(open(page)).toHaveCount(5)
})

test('the add box keeps its days on one row, swiped sideways, and its choices on one row with the arrow', async ({ page }) => {
  await addRow(page).click()
  await box(page).fill('Buy stamps')
  const middle = async (l: Locator) => {
    const b = (await l.boundingBox())!
    return Math.round(b.y + b.height / 2)
  }
  const oneRow = async (ls: Locator[]) => expect(new Set(await Promise.all(ls.map(middle))).size).toBe(1)
  const days = ['Today', 'Tomorrow', 'Weekend', 'Date…', 'Someday'].map((n) => whenChip(bar(page), n))
  await oneRow(days)
  const picks = ['List', 'Priority', 'Repeats'].map((n) => bar(page).getByLabel(n))
  await oneRow([...picks, send(page)])
  // The last day is off to the side, and reachable.
  await days[4]!.click()
  await expect(days[4]!).toHaveAttribute('aria-pressed', 'true')
  await expect(days[4]!).toBeInViewport({ ratio: 1 })
  // Nothing else on the screen moved sideways with it.
  expect(await bar(page).evaluate((d) => d.querySelector('.sheet-body')!.scrollLeft)).toBe(0)
  await expectCleanLayout(page, 'add bar, one row each')
})
