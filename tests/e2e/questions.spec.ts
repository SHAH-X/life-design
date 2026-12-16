import { expect, type Page, test } from '@playwright/test'
import { addEveningWords, captureBox, closeSaved, entryButton, eveningWords } from './helpers'
import { expectCleanLayout } from './layout'

// "Questions to think about" on Today (v0.68), in place of the evening card. Fictional example data.

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 14, 20))
  await page.goto('./#/today')
})

const open = async (page: Page) => {
  await page.getByRole('button', { name: 'Questions to think about' }).click()
  return page.getByRole('dialog', { name: 'Questions to think about' })
}

test('Today asks nothing until you tap: pick a theme, tap a question, and write with it at the top', async ({ page }) => {
  await expect(page.getByText('Small joy of the day?')).toHaveCount(0)
  await expect(page.locator('main textarea')).toHaveCount(0)

  const sheet = await open(page)
  await expect(sheet.getByRole('group', { name: 'Theme' }).getByRole('button')).toHaveText(['Know myself', 'Feel calmer', 'Grow', 'Reach a goal', 'Learn', 'Joy'])
  await expect(sheet.getByRole('button', { name: 'Know myself' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.getByRole('listitem')).toHaveCount(5)
  await sheet.getByRole('button', { name: 'Joy', exact: true }).click()
  await expectCleanLayout(page, 'questions by theme')
  await sheet.getByRole('button', { name: 'What made you smile today?' }).click()
  await expect(sheet).toHaveCount(0)

  const writer = page.getByRole('dialog', { name: 'Write freely' })
  const box = writer.getByLabel('What made you smile today?')
  await expect(box).toBeFocused()
  await box.fill('The neighbour’s dog carrying its own lead.')
  await writer.getByRole('button', { name: 'Save' }).click()
  await closeSaved(page, 'Free writing')
  await entryButton(page, 'Free writing').click()
  await expect(page.getByRole('dialog', { name: 'Free writing' })).toContainText('What made you smile today?')
})

test('your purpose picks the first theme, and your goal is named in its questions', async ({ page }) => {
  await page.goto('./#/more/purpose')
  await page.getByRole('radio', { name: /^Achieve a goal/ }).check()
  await page.getByLabel('What are you working towards?').fill('Run a half marathon')
  await expect(page.getByText('Saved')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('radio', { name: /^Achieve a goal/ })).toBeChecked()
  await expect(page.getByLabel('What are you working towards?')).toHaveValue('Run a half marathon')
  await page.getByRole('link', { name: 'Back to More' }).click()
  await expect(page.getByRole('link', { name: /^Your purpose/ })).toContainText('Achieve a goal')

  await page.goto('./#/today')
  const sheet = await open(page)
  await expect(sheet.getByRole('button', { name: 'Reach a goal' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.getByRole('button', { name: 'What got in the way of run a half marathon today?' })).toBeVisible()
})

test('a day’s earlier small joy and evening answer are still there to read', async ({ page }) => {
  await expect(eveningWords(page)).toHaveCount(0)
  await addEveningWords(page, 'Coffee in the sun', 'Fixing the bike with the radio on.')
  await expect(eveningWords(page)).toContainText('Coffee in the sun')
  await expect(eveningWords(page)).toContainText('When did you feel most like yourself today?')
  await expect(eveningWords(page)).toContainText('Fixing the bike with the radio on.')
  await expectCleanLayout(page, 'today with earlier evening words')
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(eveningWords(page)).toHaveCount(0)
  await expect(captureBox(page)).toBeVisible()
})
