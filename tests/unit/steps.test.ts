import { describe, expect, it } from 'vitest'
import type { Step } from '../../src/db/types'
import {
  dayLabel,
  findLookAlike,
  isStale,
  kindFor,
  lookAlike,
  lookAlikePairs,
  splitToDos,
  STALE_DAYS,
  stepLine,
  stepsForActivity,
  stepsFromIntentions,
  comingSaturday, openInOrder, todayToDos,
} from '../../src/domain/steps'

// Next steps you can manage (v0.11). Fictional example data.
const DAY = 86_400_000
let n = 0
const step = (text: string, over: Partial<Step> = {}): Step => {
  n += 1
  return { id: `s${n}`, text, when: '', kind: 'once', status: 'active', entryIds: [], activity: '', createdAt: n, updatedAt: n, finishedAt: null, ...over }
}

describe('kindFor: once or ongoing, from what you chose', () => {
  it('makes "Do it again" and "Make time…" ongoing, and trying or exploring something once', () => {
    expect(kindFor('again')).toBe('ongoing')
    expect(kindFor('time')).toBe('ongoing')
    expect(kindFor('differently')).toBe('once')
    expect(kindFor('explore')).toBe('once')
  })
})

describe('stepsFromIntentions: next steps kept on entries before v0.11', () => {
  const entry = (id: string, activity: string, intention: unknown) => ({ id, activity: ` ${activity} `, createdAt: 5, updatedAt: 9, intention })

  it('becomes one step each, linked to its entry and its activity, keeping where it stood', () => {
    const steps = stepsFromIntentions([
      entry('e1', 'Team meeting', { kind: 'differently', text: 'Ask for an agenda first', status: 'open', updatedAt: 20 }),
      entry('e2', 'Evening run', { kind: 'again', text: '', status: 'done', updatedAt: 30 }),
      entry('e3', 'Commute', { kind: 'explore', text: 'Why Mondays?', status: 'dropped', updatedAt: 40 }),
    ])
    expect(steps).toEqual([
      { id: 'from-e1', text: 'Ask for an agenda first', when: '', kind: 'once', status: 'active', entryIds: ['e1'], activity: 'team meeting', createdAt: 20, updatedAt: 20, finishedAt: null },
      { id: 'from-e2', text: 'Do it again', when: '', kind: 'ongoing', status: 'done', entryIds: ['e2'], activity: 'evening run', createdAt: 30, updatedAt: 30, finishedAt: 30 },
      { id: 'from-e3', text: 'Why Mondays?', when: '', kind: 'once', status: 'stopped', entryIds: ['e3'], activity: 'commute', createdAt: 40, updatedAt: 40, finishedAt: 40 },
    ])
  })

  it('leaves "Remember this", entries without a next step, and anything malformed alone', () => {
    expect(
      stepsFromIntentions([
        entry('e1', 'Walk', { kind: 'remember', text: 'Small steps', status: 'open', updatedAt: 1 }),
        entry('e2', 'Walk', null),
        entry('e3', 'Walk', { kind: 'again' }),
        'not an entry',
      ]),
    ).toEqual([])
  })
})

describe('lookAlike: two steps that say the same thing in similar words', () => {
  it('matches the same words, a few changed, or one inside the other', () => {
    expect(lookAlike('Walk 10 minutes every evening', 'walk 10 min each evening')).toBe(true)
    expect(lookAlike('Ask for an agenda first', 'Ask for an agenda')).toBe(true)
    expect(lookAlike('Walking after dinner', 'Walk after dinner')).toBe(true)
  })

  it('keeps different steps apart, and never matches on small words alone', () => {
    expect(lookAlike('Walk after dinner', 'Call Mum on Sundays')).toBe(false)
    expect(lookAlike('Go for a walk', 'Go for a swim')).toBe(false)
    expect(lookAlike('Do it', 'Do it again')).toBe(false)
    expect(lookAlike('', 'Walk')).toBe(false)
  })

  it('finds a step you already have, only among those you are working on', () => {
    const walk = step('Walk 10 minutes every evening', { updatedAt: 50 })
    const done = step('Walk after dinner', { status: 'done' })
    expect(findLookAlike('walk 10 min each evening', [done, walk])).toBe(walk)
    expect(findLookAlike('Walk after dinner', [done])).toBeUndefined()
  })

  it('lists look-alike pairs on the page, each once', () => {
    const a = step('Ask for an agenda first')
    const b = step('Ask for an agenda')
    const c = step('Walk after dinner')
    expect(lookAlikePairs([a, b, c]).map(([x, y]) => [x.id, y.id])).toEqual([[a.id, b.id]])
  })
})

describe('steps in their place', () => {
  it('read with their cue first: "After dinner: Walk 10 minutes"', () => {
    expect(stepLine(step('Walk 10 minutes', { when: ' after dinner ' }))).toBe('After dinner: Walk 10 minutes')
    expect(stepLine(step('Walk 10 minutes'))).toBe('Walk 10 minutes')
  })

  it('come back when you write about the same activity, while you are working on them', () => {
    const agenda = step('Ask for an agenda first', { activity: 'team meeting' })
    const finished = step('Take notes', { activity: 'team meeting', status: 'done' })
    const byHand = step('Read more', { activity: '' })
    expect(stepsForActivity([agenda, finished, byHand], ' Team Meeting ')).toEqual([agenda])
    expect(stepsForActivity([byHand], '')).toEqual([])
  })

  it(`count as not touched lately after ${STALE_DAYS} days, only while you are working on them`, () => {
    const now = 100 * DAY
    expect(isStale(step('A', { updatedAt: now - (STALE_DAYS + 1) * DAY }), now)).toBe(true)
    expect(isStale(step('B', { updatedAt: now - 2 * DAY }), now)).toBe(false)
    expect(isStale(step('C', { updatedAt: 0, status: 'done' }), now)).toBe(false)
  })
})

// The to-do list on Today (v0.67). Fictional example data.
describe('splitToDos: one to-do for each line typed or dictated', () => {
  it('keeps each line, trimmed, and drops empty ones and list marks', () => {
    expect(splitToDos('  Pay the water bill \n\n- Call the dentist\r\n• Buy stamps\n   \n')).toEqual(['Pay the water bill', 'Call the dentist', 'Buy stamps'])
    expect(splitToDos('  \n ')).toEqual([])
  })

  it('leaves a number or a dash that is part of the words alone', () => {
    expect(splitToDos('2 eggs for Sunday\n-5 degrees: wrap the tap')).toEqual(['2 eggs for Sunday', '-5 degrees: wrap the tap'])
  })
})

describe('openInOrder: due ones first, then no day, then later', () => {
  const TODAY = '2026-12-16'

  it('puts due today or earlier first (oldest day first), then those with no day (newest first), then later days', () => {
    const steps = [
      step('No day, older', { createdAt: 1 }),
      step('Due today', { due: TODAY, createdAt: 2 }),
      step('Next week', { due: '2026-12-23', createdAt: 3 }),
      step('No day, newer', { createdAt: 4 }),
      step('Due Monday', { due: '2026-12-14', createdAt: 5 }),
    ]
    expect(openInOrder(steps, TODAY).map((s) => s.text)).toEqual(['Due Monday', 'Due today', 'No day, newer', 'No day, older', 'Next week'])
  })

  it('leaves out ongoing, done and stopped ones, and what to buy from Today', () => {
    const steps = [step('Walk each evening', { kind: 'ongoing' }), step('Posted it', { status: 'done' }), step('Let it go', { status: 'stopped' })]
    expect(openInOrder(steps, TODAY)).toEqual([])
    expect(todayToDos([step('Oat drink', { list: 'shopping' })], TODAY, Date.parse(TODAY))).toEqual([])
  })

  it('gives Today what could be done today, High first, and leaves out later days and ones not touched lately', () => {
    const now = new Date(2026, 11, 16, 12).getTime()
    const at = { updatedAt: now }
    const steps = [
      step('Plain, older', { ...at, createdAt: 1 }),
      step('Low', { ...at, priority: 'low' }),
      step('Next week', { ...at, due: '2026-12-23', priority: 'high' }),
      step('High', { ...at, priority: 'high' }),
      step('Plain, due', { ...at, due: TODAY }),
      step('Medium', { ...at, priority: 'medium' }),
      step('Forgotten', { updatedAt: now - (STALE_DAYS + 1) * DAY }),
    ]
    expect(todayToDos(steps, TODAY, now).map((s) => s.text)).toEqual(['High', 'Medium', 'Low', 'Plain, due', 'Plain, older'])
  })
})

describe('a to-do with a day', () => {
  const now = new Date(2026, 11, 16, 12).getTime()

  it('never asks Keep or Finish about a grocery, however long it has waited', () => {
    const old = now - (STALE_DAYS + 5) * DAY
    expect(isStale(step('Rice', { updatedAt: old, list: 'shopping' }), now)).toBe(false)
  })

  it('is not "not touched lately" while its day is still to come', () => {
    const old = now - (STALE_DAYS + 5) * DAY
    expect(isStale(step('Renew the card', { updatedAt: old, due: '2027-02-01' }), now)).toBe(false)
    expect(isStale(step('Renew the card', { updatedAt: old, due: '2026-12-16' }), now)).toBe(false)
    expect(isStale(step('Renew the card', { updatedAt: old, due: '2026-12-01' }), now)).toBe(true)
  })

  it('names its day plainly', () => {
    expect(dayLabel('2026-12-16', '2026-12-16')).toBe('Today')
    expect(dayLabel('2026-12-17', '2026-12-16')).toBe('Tomorrow')
    expect(dayLabel('2026-12-18', '2026-12-16')).toMatch(/18/)
  })
})

describe('one-tap days and Someday (v0.73)', () => {
  const now = new Date(2026, 9, 14, 10).getTime()

  it('takes Weekend as the coming Saturday, and next Saturday once the weekend is here', () => {
    expect(comingSaturday('2026-10-14')).toBe('2026-10-17')
    expect(comingSaturday('2026-10-16')).toBe('2026-10-17')
    expect(comingSaturday('2026-10-17')).toBe('2026-10-24')
    expect(comingSaturday('2026-10-18')).toBe('2026-10-24')
  })

  it('keeps a Someday one off the list and off Today, and never asks Keep or Finish about it', () => {
    const later = step('Learn to juggle', { someday: true, updatedAt: now - (STALE_DAYS + 5) * DAY })
    expect(openInOrder([later], '2026-10-14')).toEqual([])
    expect(todayToDos([{ ...later, updatedAt: now }], '2026-10-14', now)).toEqual([])
    expect(isStale(later, now)).toBe(false)
  })
})
