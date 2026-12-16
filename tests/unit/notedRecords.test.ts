import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import { answerNoted, removeNoted, restoreNoted, saveNoted } from '../../src/db/noted'

// The payments you noted, kept as your own records (v0.65.0). Fictional data only.

let phone: LifeDesignDB
beforeEach(() => {
  phone = openDb(`noted-${crypto.randomUUID()}`)
})

const draft = { date: '2026-10-05', amount: 450, name: ' Coffee ', kind: '', account: null, forWho: '' }

describe('saving a payment you noted', () => {
  it('trims its name, keeps the pence, and refuses what is not a payment, saying why', async () => {
    const id = await saveNoted(draft, null, phone)
    expect(await phone.noted.get(id)).toMatchObject({ name: 'Coffee', amount: 450, date: '2026-10-05', account: null, matched: null, notThese: [], sameAs: null, notSame: [] })
    await expect(saveNoted({ ...draft, name: '  ' }, null, phone)).rejects.toThrow('needs a name')
    await expect(saveNoted({ ...draft, amount: 0 }, null, phone)).rejects.toThrow('above nothing')
    await expect(saveNoted({ ...draft, amount: 4.5 }, null, phone)).rejects.toThrow('above nothing')
    await expect(saveNoted({ ...draft, date: 'today' }, null, phone)).rejects.toThrow('needs a day')
    expect(await phone.noted.count()).toBe(1)
  })

  it('keeps what you said about which payment it was while only its name or kind change, and forgets it when the payment itself changes', async () => {
    const id = await saveNoted(draft, null, phone)
    await answerNoted(id, { matched: 'line-1', notThese: ['line-2'], sameAs: 'r1', notSame: ['r2'] }, phone)
    await saveNoted({ ...draft, name: 'Flat white', kind: 'Eating out', forWho: 'Sam' }, id, phone)
    expect(await phone.noted.get(id)).toMatchObject({ name: 'Flat white', kind: 'Eating out', forWho: 'Sam', matched: 'line-1', notThese: ['line-2'], sameAs: 'r1', notSame: ['r2'] })
    await saveNoted({ ...draft, amount: 460 }, id, phone)
    expect(await phone.noted.get(id)).toMatchObject({ amount: 460, matched: null, notThese: [], sameAs: 'r1', notSame: ['r2'] })
  })

  it('takes one off with Undo putting it back as it was', async () => {
    const id = await saveNoted(draft, null, phone)
    await answerNoted(id, { matched: 'line-1' }, phone)
    const was = await removeNoted(id, phone)
    expect(await phone.noted.count()).toBe(0)
    await restoreNoted(was!, phone)
    expect(await phone.noted.get(id)).toEqual(was)
    expect(was?.matched).toBe('line-1')
  })
})
