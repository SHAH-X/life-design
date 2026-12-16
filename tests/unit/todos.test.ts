// Saving to-dos, and keeping their day through a backup (v0.67). Fictional example data.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyImport, BACKUP_SCHEMA_VERSION, createBackup, detectFile, planImport } from '../../src/db/backup'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import { addToDos, mergeSteps, setStepStatus, updateStep } from '../../src/db/repo'
import { openInOrder } from '../../src/domain/steps'

let n = 0
const open: LifeDesignDB[] = []
const fresh = () => {
  const database = openDb(`todos-${++n}`)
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

describe('addToDos', () => {
  it('saves a one-off to-do for each line, with the day, listed in the order typed', async () => {
    await addToDos('Pay the water bill\nCall the dentist', '2026-12-16', database)
    const saved = await database.steps.toArray()
    expect(saved).toHaveLength(2)
    for (const s of saved) expect(s).toMatchObject({ kind: 'once', status: 'active', due: '2026-12-16', entryIds: [], activity: '' })
    expect(openInOrder(saved, '2026-12-16').map((s) => s.text)).toEqual(['Pay the water bill', 'Call the dentist'])
  })

  it('saves no day when none was chosen, and nothing for empty words', async () => {
    await addToDos('Buy stamps', undefined, database)
    await addToDos(' \n ', undefined, database)
    const saved = await database.steps.toArray()
    expect(saved).toHaveLength(1)
    expect('due' in saved[0]!).toBe(false)
  })

  it('a day can be changed or taken away, and survives a merge', async () => {
    await addToDos('Buy stamps\nBuy some stamps', undefined, database)
    const [a, b] = (await database.steps.toArray()).sort((x, y) => y.createdAt - x.createdAt)
    await updateStep(b!.id, { due: '2026-12-20' }, database)
    await mergeSteps(a!.id, b!.id, database)
    expect((await database.steps.get(a!.id))?.due).toBe('2026-12-20')
    await updateStep(a!.id, { due: undefined }, database)
    expect('due' in (await database.steps.get(a!.id))!).toBe(false)
  })
})

describe('a backup', () => {
  it('keeps the day, and has a new format so an older version does not drop it', async () => {
    await addToDos('Pay the water bill', '2026-12-18', database)
    const backup = await createBackup(database)
    expect(BACKUP_SCHEMA_VERSION).toBeGreaterThanOrEqual(21)
    const file = detectFile(JSON.stringify(backup))
    if (file.format !== 'backup') throw new Error(file.format)
    const other = fresh()
    await applyImport(file.raw, other)
    expect((await other.steps.toArray())[0]?.due).toBe('2026-12-18')
  })

  it('leaves out a to-do whose day is not a date', async () => {
    await addToDos('Pay the water bill', '2026-12-18', database)
    const backup = await createBackup(database)
    ;(backup.data.steps[0] as unknown as Record<string, unknown>).due = 'soon'
    const file = detectFile(JSON.stringify(backup))
    if (file.format !== 'backup') throw new Error(file.format)
    const plan = await planImport(file.raw, fresh())
    expect(plan.tables.steps.skipped).toBe(1)
  })
})

describe('Someday (v0.73)', () => {
  it('is saved with no day, and a day or none takes it back off Someday', async () => {
    await addToDos('Learn to juggle', undefined, database, undefined, { someday: true })
    const [made] = await database.steps.toArray()
    expect(made?.someday).toBe(true)
    await updateStep(made!.id, { due: '2026-12-20', someday: undefined }, database)
    const after = await database.steps.get(made!.id)
    expect(after?.due).toBe('2026-12-20')
    expect('someday' in after!).toBe(false)
  })

  it('a repeating one ticked off Someday has its next on a day, not on Someday', async () => {
    await addToDos('Sort the photos', undefined, database, undefined, { someday: true, repeat: 'week' })
    const [made] = await database.steps.toArray()
    await setStepStatus(made!.id, 'done', database)
    const next = (await database.steps.toArray()).find((s) => s.status === 'active')
    expect(next?.due).toBeDefined()
    expect('someday' in next!).toBe(false)
  })

  it('is kept by a backup, in a new format so an older version does not drop it', async () => {
    await addToDos('Learn to juggle', undefined, database, undefined, { someday: true })
    const backup = await createBackup(database)
    expect(BACKUP_SCHEMA_VERSION).toBeGreaterThanOrEqual(24)
    const file = detectFile(JSON.stringify(backup))
    if (file.format !== 'backup') throw new Error(file.format)
    const other = fresh()
    await applyImport(file.raw, other)
    expect((await other.steps.toArray())[0]?.someday).toBe(true)
  })
})
