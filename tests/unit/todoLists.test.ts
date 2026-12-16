// Lists for to-dos, and what's offered for the shopping one (v0.69). Fictional example data.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyImport, createBackup, detectFile } from '../../src/db/backup'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import { addList, addStep, addToDos, mergeSteps, removeList, renameList } from '../../src/db/repo'
import type { Step } from '../../src/db/types'
import type { KnownReceipt } from '../../src/domain/shopping'
import { productKey } from '../../src/domain/shopping'
import { boughtBefore, suggest } from '../../src/domain/shoppingList'
import { lookAlikePairs, toDosForToday } from '../../src/domain/steps'
import { DEFAULT_LISTS, listNameProblem, listsOf, TODO_LISTS_SETTING } from '../../src/domain/todoLists'

let n = 0
const open: LifeDesignDB[] = []
const fresh = () => {
  const database = openDb(`todo-lists-${++n}`)
  open.push(database)
  return database
}
let database: LifeDesignDB
beforeEach(() => {
  database = fresh()
})
afterEach(async () => {
  await Promise.all(open.splice(0).map((d) => d.delete()))
})

const lists = async (d = database) => listsOf((await d.settings.get(TODO_LISTS_SETTING))?.value)
const byText = async (d = database) => Object.fromEntries((await d.steps.toArray()).map((s) => [s.text, s.list]))

describe('lists', () => {
  it('start as Shopping, Work and Health, and always keep Shopping', async () => {
    expect(await lists()).toEqual(DEFAULT_LISTS)
    expect(listsOf([{ id: 'a', name: ' Garden ' }, { id: 'a', name: 'Twice' }, { id: '', name: 'No id' }, null]).map((l) => l.name)).toEqual(['Shopping', 'Garden'])
  })

  it('refuses a name already used, and says why', async () => {
    expect(listNameProblem('work', DEFAULT_LISTS)).toBe('You already have a list called Work.')
    expect(listNameProblem('All', DEFAULT_LISTS)).toContain('already used')
    expect(listNameProblem('  ', DEFAULT_LISTS)).toBe('Give the list a name.')
    expect(listNameProblem('Work', DEFAULT_LISTS, 'work')).toBeNull()
  })

  it('are added, renamed, and deleted without losing their to-dos, and Undo puts both back', async () => {
    const garden = await addList('Garden', database)
    await renameList(garden.id, 'Allotment', database)
    await addToDos('Order seeds', undefined, database, garden.id)
    await addToDos('Ring the plumber', undefined, database)
    const undo = await removeList(garden.id, database)
    expect((await lists()).map((l) => l.name)).toEqual(['Shopping', 'Work', 'Health'])
    expect(await byText()).toEqual({ 'Order seeds': undefined, 'Ring the plumber': undefined })
    await undo()
    expect((await lists()).map((l) => l.name)).toEqual(['Shopping', 'Work', 'Health', 'Allotment'])
    expect((await byText())['Order seeds']).toBe(garden.id)
    await removeList('shopping', database)
    expect((await lists()).map((l) => l.id)).toContain('shopping')
  })

  it('go into a backup with their to-dos, and a merge keeps a list', async () => {
    const garden = await addList('Garden', database)
    await addStep({ text: 'Order seeds', kind: 'once', list: garden.id }, database)
    const loose = await addStep({ text: 'Order the seeds', kind: 'once' }, database)
    const listed = (await database.steps.toArray()).find((s) => s.list)!
    await mergeSteps(loose.id, listed.id, database)
    expect((await database.steps.get(loose.id))?.list).toBe(garden.id)

    const file = detectFile(JSON.stringify(await createBackup(database)))
    if (file.format !== 'backup') throw new Error(file.format)
    const other = fresh()
    await applyImport(file.raw, other)
    expect((await lists(other)).map((l) => l.name)).toContain('Garden')
    expect((await other.steps.toArray())[0]?.list).toBe(garden.id)
  })

  it('shows every to-do of a chosen list, later days last, and three of all of them', async () => {
    await addToDos('One\nTwo\nThree\nFour', undefined, database, 'work')
    await addToDos('Next week', '2026-12-23', database, 'work')
    await addToDos('Elsewhere', undefined, database)
    const steps = await database.steps.toArray()
    expect(toDosForToday(steps, '2026-12-16').shown).toHaveLength(3)
    expect(toDosForToday(steps, '2026-12-16', 'work').shown.map((s) => s.text)).toEqual(['One', 'Two', 'Three', 'Four', 'Next week'])
    expect(toDosForToday(steps, '2026-12-16', 'health')).toEqual({ shown: [], done: [], total: 0 })
  })
})

const receipt = (date: string, names: string[]): KnownReceipt =>
  ({ id: date, entryId: date, date, shop: 'Corner Shop', currency: '£', items: names.map((name) => ({ name, price: 100, quantity: 1 })) }) as unknown as KnownReceipt
const listed = (text: string, day: number): Step =>
  ({ id: `${text}-${day}`, text, when: '', kind: 'once', status: 'done', entryIds: [], activity: '', list: 'shopping', createdAt: new Date(2026, 11, day).getTime(), updatedAt: 0, finishedAt: 0 })

describe('what you buy often', () => {
  const receipts = [
    receipt('2026-12-01', ['OAT DRINK', 'OAT DRINK', 'Bananas', 'Carrier bag', 'Batteries']),
    receipt('2026-12-08', ['OAT DRINK', 'Bananas', 'Carrier bag', 'Sponges']),
    receipt('2026-05-01', ['Charcoal']),
    receipt('2026-05-02', ['Charcoal']),
  ]
  const names = (typed = '', onList: string[] = [], marks = {}, steps: Step[] = []) =>
    suggest(boughtBefore(receipts, steps, marks, '2026-12-16'), typed, onList).map((b) => b.name)

  it('offers what was bought twice in three months, not old things, one-offs or bags', () => {
    expect(names()).toEqual(['Bananas', 'Oat drink'])
  })

  it('counts two of a thing on one receipt once', () => {
    expect(boughtBefore(receipts, [], {}, '2026-12-16').find((b) => b.name === 'Oat drink')?.receipts).toBe(2)
  })

  it('leaves out what is on the list already, and what you marked Not again', () => {
    expect(names('', ['bananas '])).toEqual(['Oat drink'])
    const marks = { [productKey('Corner Shop', { name: 'Bananas' })]: { mark: 'not' as const, note: '', shop: 'Corner Shop', name: 'Bananas', at: 1 } }
    expect(names('', [], marks)).toEqual(['Oat drink'])
  })

  it('finds anything bought before as you type, by the start of a word', () => {
    expect(names('spo')).toEqual(['Sponges'])
    expect(names('dri')).toEqual(['Oat drink'])
    expect(names('ana')).toEqual([])
  })

  it('learns from what you put on the shopping list, with no receipts at all', () => {
    expect(names('', [], {}, [listed('Rice', 1), listed('rice', 9)])).toEqual(['rice', 'Bananas', 'Oat drink'])
  })

  it('never calls two things to buy the same', () => {
    expect(lookAlikePairs([listed('Milk', 1), listed('Oat milk', 2)].map((s) => ({ ...s, status: 'active' as const })))).toEqual([])
  })
})
