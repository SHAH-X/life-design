import { expect, type Page, test } from '@playwright/test'
import { captureBox, swipe } from './helpers'

// Next steps you can manage (v0.11). Fictional example data. Since v0.15 they're kept after writing in Today's box.

test.beforeEach(async ({ page }) => {
  await page.goto('./#/today')
})

/** Writes in Today's box and stays on what it reads back. */
async function write(page: Page, words: string) {
  await captureBox(page).click()
  const sheet = page.getByRole('dialog', { name: 'Write freely' })
  await sheet.getByLabel("What's on your mind?").fill(words)
  await sheet.getByRole('button', { name: 'Save' }).click()
  return page.getByRole('dialog', { name: 'Free writing' })
}

async function keepStep(page: Page, writing: string, choice: string, words: string, when = '') {
  const view = await write(page, writing)
  await view.getByRole('button', { name: choice }).click()
  await view.getByLabel('What exactly?').fill(words)
  if (when) await view.getByLabel('When').fill(when)
  await view.getByRole('button', { name: 'Keep this' }).click()
  return view
}

const stepsPage = (page: Page) => page.goto('./#/todo')

test('a next step joins the list, says where it came from, and a one-off is ticked off there', async ({ page }) => {
  const view = await keepStep(page, 'The team meeting ran over again', 'Try something differently', 'Ask for an agenda first', 'before the meeting')
  await expect(view.getByRole('region', { name: 'Next step' }).getByRole('link', { name: /^Next step/ })).toContainText('Before the meeting: Ask for an agenda first')
  await view.getByRole('button', { name: 'Done', exact: true }).click()

  // In Insights: on the first page, and in the whole list.
  await page.goto('./#/insights')
  await expect(page.getByRole('region', { name: 'To do' })).toContainText('Before the meeting: Ask for an agenda first')
  await page.getByRole('link', { name: 'All to-dos' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'To do' })).toBeVisible()
  const row = page.getByRole('button', { name: /^Before the meeting: Ask for an agenda first/ })
  await expect(row).toContainText('from Free writing')

  await page.getByRole('button', { name: 'Tick off Ask for an agenda first' }).click()
  await expect(page.getByText('Nothing yet.')).toBeVisible()
  await page.getByText('Done (1)').click()
  await expect(page.getByRole('button', { name: /^Before the meeting: Ask for an agenda first/ })).toContainText('Done')
})

test('keeping a step that looks like one you have joins it, instead of adding another', async ({ page }) => {
  const first = await keepStep(page, 'Evening walk', 'Do it again', 'Walk 10 minutes every evening')
  await first.getByRole('button', { name: 'Done', exact: true }).click()

  const second = await keepStep(page, 'Walk', 'Do it again', 'walk 10 min each evening')
  await expect(second.getByText('Same as “Walk 10 minutes every evening”?')).toBeVisible()
  await second.getByRole('button', { name: 'Same', exact: true }).click()
  await expect(second.getByRole('region', { name: 'Next step' }).getByRole('link', { name: /^Next step/ })).toContainText('Walk 10 minutes every evening')
  await second.getByRole('button', { name: 'Done', exact: true }).click()

  await stepsPage(page)
  const row = page.getByRole('button', { name: /^Walk 10 minutes every evening/ })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Ongoing')
  await row.click()
  const step = page.getByRole('dialog', { name: 'To-do' })
  await expect(step.locator('.evidence-list li')).toHaveCount(2)
})

test('add one by hand, change it, merge two that say the same, and swipe to delete with Undo', async ({ page }) => {
  await stepsPage(page)
  const add = async (words: string) => {
    await page.getByRole('button', { name: 'Add it to your list +' }).click()
    const bar = page.getByRole('dialog', { name: 'Add to your list' })
    await bar.getByLabel('What needs doing?').fill(words)
    await bar.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(bar.getByRole('status')).toHaveText(`Added: ${words}`)
    // A second tap straight after sending is meant for the arrow, so Done waits a moment.
    await page.waitForTimeout(350)
    await bar.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(bar).toHaveCount(0)
  }
  const sheet = page.getByRole('dialog', { name: 'To-do' })
  await add('Read before bed')
  await page.getByRole('button', { name: /^Read before bed/ }).click()
  await sheet.getByLabel('Moment').fill('at 10pm')
  await sheet.getByLabel('Repeats').selectOption('ongoing')
  await sheet.getByRole('button', { name: 'Save' }).click()
  const reading = page.getByRole('button', { name: /^At 10pm: Read before bed/ })
  await expect(reading).toContainText('Ongoing')

  // A look-alike, then merged.
  await add('Read for 20 minutes before bed')
  const alike = page.getByRole('region', { name: 'These look alike' })
  await expect(alike).toContainText('“Read before bed”')
  await expect(alike).toContainText('“Read for 20 minutes before bed”')
  await alike.getByRole('button', { name: 'Merge' }).click()
  await expect(alike).toHaveCount(0)
  await expect(page.locator('main .todo-list').getByRole('button', { name: /bed/ }).filter({ hasText: 'bed' })).toHaveCount(1)

  // Change it.
  await reading.click()
  await sheet.getByLabel('What will you do?').fill('Read a chapter before bed')
  await sheet.getByRole('button', { name: 'Save' }).click()
  const chapter = page.getByRole('button', { name: /^At 10pm: Read a chapter before bed/ })
  await expect(chapter).toBeVisible()

  // Swipe to delete, then Undo.
  await swipe(page, chapter, -150)
  await page.getByRole('button', { name: 'Delete Read a chapter before bed' }).click()
  await expect(chapter).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(chapter).toBeVisible()
})
