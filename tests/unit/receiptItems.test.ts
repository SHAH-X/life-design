import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import { createBackup } from '../../src/db/backup'
import { approveReceipt, changeItem, correctReceipt, fileItem, ITEM_FOR_SETTING, ITEM_KINDS_SETTING, rememberItemKind } from '../../src/db/receiptItems'
import { productViews } from '../../src/domain/products'
import { type KnownReceipt, ITEM_NAMES_SETTING, namesOnReceipt, printedAlike, receiptChanges, receiptsAndCopies, rememberedKey, rememberedKindsOf, rememberedNamesOf, spentOn } from '../../src/domain/shopping'
import type { Entry } from '../../src/db/types'
import { nameAlike, nameItem, nameOnReceipt, resetCorrection } from '../../src/db/receiptItems'
import { itemShown } from '../../src/domain/receipts'
import { areaEntry } from '../fixtures/areas'

// Fictional receipts only.

describe('changeItem: your changes to a receipt’s items (v0.20.18)', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })

  const withReceipt = (): Entry => ({ ...areaEntry({ id: 'e1', text: '', expect: [] }, '2026-10-20'), updatedAt: 3, photos: [{ id: 'p1', text: 'SHOP\nBread 1.20\nMilk 0.90\nTOTAL 2.10' }, { id: 'p2', text: null }] })
  const items = async () => (await phone.entries.get('e1'))?.photos[0]?.items

  it('keeps a kind and a return on the item’s photo, both together, and makes it an edit', async () => {
    await phone.entries.put(withReceipt())
    await changeItem('e1', 'p1', 'Milk#1', { kind: 'Drinks' }, phone)
    await changeItem('e1', 'p1', 'Milk#1', { returned: true }, phone)
    expect(await items()).toEqual([{ key: 'Milk#1', kind: 'Drinks', returned: true }])
    expect((await phone.entries.get('e1'))!.updatedAt).toBeGreaterThan(3)
    expect((await phone.entries.get('e1'))!.photos[1]).toEqual({ id: 'p2', text: null })
  })

  it('takes a change back: not returned, then your AI’s kind again, leaving nothing behind', async () => {
    await phone.entries.put(withReceipt())
    await changeItem('e1', 'p1', 'Bread#1', { kind: 'Drinks', returned: true }, phone)
    await changeItem('e1', 'p1', 'Bread#1', { returned: false }, phone)
    expect(await items()).toEqual([{ key: 'Bread#1', kind: 'Drinks' }])
    await changeItem('e1', 'p1', 'Bread#1', { kind: null }, phone)
    expect((await phone.entries.get('e1'))!.photos[0]).toEqual({ id: 'p1', text: 'SHOP\nBread 1.20\nMilk 0.90\nTOTAL 2.10' })
  })

  it('does nothing when the photo is gone', async () => {
    await phone.entries.put(withReceipt())
    await changeItem('e1', 'gone', 'Bread#1', { returned: true }, phone)
    expect((await phone.entries.get('e1'))!.updatedAt).toBe(3)
  })
})

describe('rememberItemKind: a kind kept for an item at a shop (v0.20.37)', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })
  const kept = async () => rememberedKindsOf((await phone.settings.get(ITEM_KINDS_SETTING))?.value)

  it('keeps one per item and shop, in a backup, and takes it back, leaving nothing behind', async () => {
    await rememberItemKind('Tesco Express', 'Infant Milk 800G', 'Baby and toddler', phone)
    await rememberItemKind('ASDA', 'Infant Milk 800G', 'Baby and toddler', phone)
    await rememberItemKind('ASDA', 'infant  milk 800g', 'Household', phone)
    expect(await kept()).toEqual({ [rememberedKey('Tesco', 'Infant Milk 800G')]: 'Baby and toddler', [rememberedKey('ASDA', 'Infant Milk 800G')]: 'Household' })
    const backup = await createBackup(phone, new Date('2026-11-01T12:00:00Z'))
    expect(backup.data.settings.find((row) => row.key === 'itemKinds')?.value).toEqual(await kept())
    await rememberItemKind('ASDA', 'Infant Milk 800G', null, phone)
    await rememberItemKind('Tesco', 'Infant Milk 800G', null, phone)
    expect(await kept()).toEqual({})
  })
})

describe('fileItem: who an item was for, kept for it at a shop (v0.20.39)', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })
  const kept = async () => rememberedNamesOf((await phone.settings.get(ITEM_FOR_SETTING))?.value)

  it('keeps one name per item and shop, in a backup, and takes it back, leaving nothing behind', async () => {
    await fileItem('Tesco Express', 'Infant Milk 800G', ' Riya ', phone)
    await fileItem('ASDA', 'Infant Milk 800G', 'Home', phone)
    await fileItem('ASDA', 'infant  milk 800g', 'Sam', phone)
    expect(await kept()).toEqual({ [rememberedKey('Tesco', 'Infant Milk 800G')]: 'Riya', [rememberedKey('ASDA', 'Infant Milk 800G')]: 'Sam' })
    const backup = await createBackup(phone, new Date('2026-11-01T12:00:00Z'))
    expect(backup.data.settings.find((row) => row.key === 'itemFor')?.value).toEqual(await kept())
    await fileItem('ASDA', 'Infant Milk 800G', '', phone)
    await fileItem('Tesco', 'Infant Milk 800G', '', phone)
    expect(await kept()).toEqual({})
  })
})

describe('approveReceipt: counting a receipt whose items do not add up (step 1, 2026-11-23)', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })

  const withReceipt = (): Entry => ({ ...areaEntry({ id: 'e1', text: '', expect: [] }, '2026-10-20'), updatedAt: 3, photos: [{ id: 'p1', text: 'SHOP\nBread 1.20\nTOTAL 9.99' }] })

  it('keeps the figures you approved on the photo, and makes it an edit', async () => {
    await phone.entries.put(withReceipt())
    await approveReceipt('e1', 'p1', { total: 999, sum: 120 }, phone)
    const entry = (await phone.entries.get('e1'))!
    expect(entry.photos[0]!.approved).toEqual({ total: 999, sum: 120 })
    expect(entry.updatedAt).toBeGreaterThan(3)
  })

  it('takes the approval back with null, leaving nothing behind', async () => {
    await phone.entries.put(withReceipt())
    await approveReceipt('e1', 'p1', { total: 999, sum: 120 }, phone)
    await approveReceipt('e1', 'p1', null, phone)
    expect((await phone.entries.get('e1'))!.photos[0]).toEqual({ id: 'p1', text: 'SHOP\nBread 1.20\nTOTAL 9.99' })
  })

  it('does nothing when the photo is gone', async () => {
    await phone.entries.put(withReceipt())
    await approveReceipt('e1', 'gone', { total: 999, sum: 120 }, phone)
    expect((await phone.entries.get('e1'))!.updatedAt).toBe(3)
  })

  it('is in a backup, and a damaged one is refused', async () => {
    await phone.entries.put(withReceipt())
    await approveReceipt('e1', 'p1', { total: null, sum: 120 }, phone)
    const backup = await createBackup(phone)
    expect(backup.data.entries[0]!.photos[0]!.approved).toEqual({ total: null, sum: 120 })
    const { isEntry } = await import('../../src/db/validate')
    const damaged = (approved: unknown) => isEntry({ ...backup.data.entries[0]!, photos: [{ id: 'p1', text: null, approved }] })
    expect([damaged({ total: 999, sum: 120 }), damaged({ total: null, sum: 120 }), damaged({ total: 'x', sum: 120 }), damaged({ total: 999 }), damaged(true)]).toEqual([true, true, false, false, false])
  })
})

describe('correctReceipt: putting a receipt right, with a note of what changed (step 2, 2026-11-23)', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })

  const withReceipt = (): Entry => ({ ...areaEntry({ id: 'e1', text: '', expect: [] }, '2026-10-20'), updatedAt: 3, photos: [{ id: 'p1', text: 'SHOP\nBread 1.20\nTOTAL 9.99', items: [{ key: 'Bread#1', kind: 'Cupboard' }] }] })
  const photo = async () => (await phone.entries.get('e1'))!.photos[0]!

  it('keeps the corrections on the photo beside what was read, merged with the kind already chosen, and makes it an edit', async () => {
    await phone.entries.put(withReceipt())
    await correctReceipt('e1', 'p1', { fix: { shop: 'Corner Shop', total: 420 }, items: [{ key: 'Bread#1', price: 300 }], extra: [{ name: 'Milk', price: 120, quantity: 1 }] }, ['Total £9.99 → £4.20'], phone)
    expect(await photo()).toMatchObject({ text: 'SHOP\nBread 1.20\nTOTAL 9.99', fix: { shop: 'Corner Shop', total: 420 }, items: [{ key: 'Bread#1', kind: 'Cupboard', price: 300 }], extra: [{ name: 'Milk', price: 120, quantity: 1 }] })
    expect((await phone.entries.get('e1'))!.updatedAt).toBeGreaterThan(3)
  })

  it('writes a note of the change in the same moment, with what changed in words', async () => {
    await phone.entries.put(withReceipt())
    await correctReceipt('e1', 'p1', { fix: { total: 420 }, items: [], extra: [] }, ['Total £9.99 → £4.20'], phone)
    const [note] = await phone.auditLog.toArray()
    expect(note).toMatchObject({ kind: 'receipt-corrected', entryId: 'e1', photoId: 'p1', changes: ['Total £9.99 → £4.20'] })
    expect(note!.createdAt).toBe(note!.updatedAt)
  })

  it('goes back to the reading with resetCorrection, keeping a kind and a return, and notes that too', async () => {
    await phone.entries.put(withReceipt())
    await correctReceipt('e1', 'p1', { fix: { total: 420 }, items: [{ key: 'Bread#1', name: 'Loaf', price: 300, quantity: 2, removed: true }], extra: [{ name: 'Milk', price: 120, quantity: 1 }] }, ['x'], phone)
    await resetCorrection('e1', 'p1', ['Back to as read'], phone)
    expect(await photo()).toEqual({ id: 'p1', text: 'SHOP\nBread 1.20\nTOTAL 9.99', items: [{ key: 'Bread#1', kind: 'Cupboard' }] })
    expect((await phone.auditLog.toArray()).map((n) => n.kind).sort()).toEqual(['receipt-corrected', 'receipt-reset'])
  })

  it('puts an item back with removed: false, and a later correction keeps the earlier ones', async () => {
    await phone.entries.put(withReceipt())
    await correctReceipt('e1', 'p1', { fix: { shop: 'Corner Shop' }, items: [{ key: 'Bread#1', removed: true }], extra: [] }, ['x'], phone)
    expect((await photo()).items).toEqual([{ key: 'Bread#1', kind: 'Cupboard', removed: true }])
    await correctReceipt('e1', 'p1', { fix: { total: 420 }, items: [{ key: 'Bread#1', removed: false }], extra: [] }, ['y'], phone)
    expect(await photo()).toMatchObject({ fix: { shop: 'Corner Shop', total: 420 }, items: [{ key: 'Bread#1', kind: 'Cupboard' }] })
    expect((await photo()).items![0]).not.toHaveProperty('removed')
  })

  it('does nothing, and writes no note, when the photo is gone', async () => {
    await phone.entries.put(withReceipt())
    await correctReceipt('e1', 'gone', { fix: { total: 1 }, items: [], extra: [] }, ['x'], phone)
    await resetCorrection('e1', 'gone', ['x'], phone)
    expect(await phone.auditLog.count()).toBe(0)
    expect((await phone.entries.get('e1'))!.updatedAt).toBe(3)
  })

  it('notes an approval and taking it back', async () => {
    await phone.entries.put(withReceipt())
    await approveReceipt('e1', 'p1', { total: 999, sum: 120 }, phone)
    await approveReceipt('e1', 'p1', null, phone)
    expect((await phone.auditLog.toArray()).map((n) => n.kind).sort()).toEqual(['receipt-approved', 'receipt-unapproved'])
  })

  it('describes what changed between two readings of a receipt, in words', () => {
    const before = { shop: 'ALDI', date: '2026-10-05', total: 999, items: [{ name: 'Coffee', price: 450, quantity: 1 }, { name: 'Milk', price: 120, quantity: 1 }] }
    const after = { shop: 'Aldi', date: '2026-10-06', total: 570, items: [{ name: 'Coffee', price: 450, quantity: 1 }, { name: 'Bread', price: 120, quantity: 1 }] }
    expect(receiptChanges(before, after, '£')).toEqual(['Shop ALDI → Aldi', 'Day 2026-10-05 → 2026-10-06', 'Total £9.99 → £5.70', 'Removed Milk £1.20', 'Added Bread £1.20'])
    expect(receiptChanges(before, before, '£')).toEqual([])
    expect(receiptChanges({ ...before, items: [{ name: 'Coffee', price: 450, quantity: 1 }] }, { ...before, items: [{ name: 'Coffee', price: 400, quantity: 2 }] }, '£')).toEqual(['Coffee £4.50 → £4.00 × 2'])
  })
})

// Found 2026-12-06, since v0.54.0: a kind or a name chosen for an item you had renamed was kept under its new name and looked for
// under the one read, so it never showed; an item you had added was never looked for at all.
describe('a kind and who it was for, on an item you renamed or added', () => {
  let phone: LifeDesignDB
  beforeEach(async () => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
    await phone.entries.put({ ...areaEntry({ id: 'e1', text: '', expect: [] }, '2026-10-20'), photos: [{ id: 'p1', text: 'ALDI\nBre4d 1.20\nMilk 0.90\nTOTAL 2.10' }] })
  })
  afterEach(async () => {
    await phone.delete()
  })
  const shown = async () => {
    const [kinds, names] = [rememberedKindsOf((await phone.settings.get(ITEM_KINDS_SETTING))?.value), rememberedNamesOf((await phone.settings.get(ITEM_FOR_SETTING))?.value)]
    const { receipts, held } = receiptsAndCopies(await phone.entries.toArray(), kinds, names)
    return [...receipts, ...held][0]!.items.map((i) => [i.name, i.kind, i.forWho])
  }

  it('shows what you chose after renaming it', async () => {
    await correctReceipt('e1', 'p1', { items: [{ key: 'Bre4d#1', name: 'Bread' }], extra: [] }, ['x'], phone)
    await rememberItemKind('ALDI', 'Bread', 'Bread and bakery', phone)
    await fileItem('ALDI', 'Bread', 'Sam', phone)
    expect((await shown())[0]).toEqual(['Bread', 'Bread and bakery', 'Sam'])
  })

  it('keeps what you chose before renaming it', async () => {
    await rememberItemKind('ALDI', 'Bre4d', 'Bread and bakery', phone)
    await fileItem('ALDI', 'Bre4d', 'Sam', phone)
    await correctReceipt('e1', 'p1', { items: [{ key: 'Bre4d#1', name: 'Bread' }], extra: [] }, ['x'], phone)
    expect((await shown())[0]).toEqual(['Bread', 'Bread and bakery', 'Sam'])
  })

  it('shows what you chose for an item you added', async () => {
    await correctReceipt('e1', 'p1', { fix: { total: 330 }, items: [], extra: [{ name: 'Eggs', price: 120, quantity: 1 }] }, ['x'], phone)
    await rememberItemKind('ALDI', 'Eggs', 'Dairy and eggs', phone)
    await fileItem('ALDI', 'Eggs', 'Sam', phone)
    expect((await shown()).at(-1)).toEqual(['Eggs', 'Dairy and eggs', 'Sam'])
  })
})

// Found 2026-12-06, since v0.54.0: "I returned it" on an item you had added was kept and never looked at, so it still counted as spent.
describe('an item you added, returned', () => {
  let phone: LifeDesignDB
  const EGGS = { name: 'Eggs', price: 120, quantity: 1 }
  const MILK = { name: 'Milk', price: 80, quantity: 1 }
  beforeEach(async () => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
    await phone.entries.put({ ...areaEntry({ id: 'e1', text: '', expect: [] }, '2026-10-20'), photos: [{ id: 'p1', text: 'ALDI\nBread 1.20\nMilk 0.90\nTOTAL 2.10' }] })
    await correctReceipt('e1', 'p1', { fix: { total: 410 }, items: [], extra: [MILK, EGGS] }, ['x'], phone)
  })
  afterEach(async () => {
    await phone.delete()
  })
  const receipt = async () => receiptsAndCopies(await phone.entries.toArray()).receipts[0]!
  const returned = async () => (await receipt()).items.filter((i) => i.returned).map((i) => [i.name, i.price])

  it('no longer counts as spent, and counts again when taken back', async () => {
    await changeItem('e1', 'p1', 'added#2', { returned: true }, phone)
    expect([await returned(), spentOn(await receipt())]).toEqual([[['Eggs', 120]], 290])
    await changeItem('e1', 'p1', 'added#2', { returned: false }, phone)
    expect(spentOn(await receipt())).toBe(410)
  })

  it('is told apart from an item that was read with the same name', async () => {
    await changeItem('e1', 'p1', 'Milk#1', { returned: true }, phone)
    expect(await returned()).toEqual([['Milk', 90]])
    await changeItem('e1', 'p1', 'Milk#1', { returned: false }, phone)
    await changeItem('e1', 'p1', 'added#1', { returned: true }, phone)
    expect(await returned()).toEqual([['Milk', 80]])
  })

  it('stays with its item when another you added is taken off, and goes with it when it is', async () => {
    await changeItem('e1', 'p1', 'added#2', { returned: true }, phone)
    await correctReceipt('e1', 'p1', { fix: { total: 330 }, items: [], extra: [{ ...EGGS, from: 'added#2' }] }, ['x'], phone)
    expect(await returned()).toEqual([['Eggs', 120]])
    expect((await phone.entries.get('e1'))!.photos[0]!.extra).toEqual([EGGS])
    await correctReceipt('e1', 'p1', { fix: { total: 290 }, items: [], extra: [MILK] }, ['x'], phone)
    expect(await returned()).toEqual([])
  })

  it('leaves nothing behind when the receipt goes back to as read', async () => {
    await changeItem('e1', 'p1', 'added#2', { returned: true }, phone)
    await resetCorrection('e1', 'p1', ['Back to as read'], phone)
    expect((await phone.entries.get('e1'))!.photos[0]!.items).toBeUndefined()
  })
})

// Found 2026-12-06, since v0.54.0: choosing a kind or a return rewrote the item's changes without the corrections beside them, so a
// price you had put right went back to the misread one.
it('a kind or a return chosen on an item you corrected keeps the correction', async () => {
  const phone = openDb(`phone-${crypto.randomUUID()}`)
  await phone.entries.put({ ...areaEntry({ id: 'e1', text: '', expect: [] }, '2026-10-20'), photos: [{ id: 'p1', text: 'ALDI\nBread 1.20\nTOTAL 2.10' }] })
  const items = async () => (await phone.entries.get('e1'))!.photos[0]!.items
  await correctReceipt('e1', 'p1', { items: [{ key: 'Bread#1', name: 'Loaf', price: 210 }], extra: [] }, ['x'], phone)
  await changeItem('e1', 'p1', 'Bread#1', { kind: 'Cupboard', returned: true }, phone)
  expect(await items()).toEqual([{ key: 'Bread#1', name: 'Loaf', price: 210, kind: 'Cupboard', returned: true }])
  await changeItem('e1', 'p1', 'Bread#1', { kind: null, returned: false }, phone)
  expect(await items()).toEqual([{ key: 'Bread#1', name: 'Loaf', price: 210 }])
  await phone.delete()
})

describe('what you call an item (v0.61.0)', () => {
  let phone: LifeDesignDB
  beforeEach(async () => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
    for (const [id, shop, day, price] of [['1', 'ALDI', '20', '1.20'], ['2', 'Aldi Stores', '21', '1.40'], ['3', 'ICELAND', '22', '1.50']] as const) {
      await phone.entries.put({ ...areaEntry({ id: `e${id}`, text: '', expect: [] }, `2026-10-${day}`), photos: [{ id: `p${id}`, text: `${shop}\nCrackers ${price}\nTOTAL ${price}` }] })
    }
  })
  afterEach(async () => {
    await phone.delete()
  })
  const receipts = async () => {
    const called = rememberedNamesOf((await phone.settings.get(ITEM_NAMES_SETTING))?.value)
    return receiptsAndCopies(await phone.entries.toArray(), {}, {}, called).receipts
  }
  const shown = async () => (await receipts()).map((r) => itemShown(r.items[0]!))

  it('shows on every receipt at that shop and no other, the price history whole, in a backup, and goes back', async () => {
    await nameItem('ALDI', 'Crackers', ' Rye crackers ', phone)
    expect(await shown()).toEqual(['Rye crackers', 'Rye crackers', 'Crackers'])
    expect(productViews(await receipts(), []).map((v) => [v.title, v.times])).toEqual([['Crackers', 1], ['Rye crackers', 2]])
    expect((await createBackup(phone)).data.settings.find((s) => s.key === ITEM_NAMES_SETTING)?.value).toEqual({ [rememberedKey('Aldi', 'Crackers')]: 'Rye crackers' })
    await nameItem('ALDI', 'Crackers', '', phone)
    expect(await shown()).toEqual(['Crackers', 'Crackers', 'Crackers'])
  })

  it('named on one receipt is a thing of its own there, over the name for the rest, and goes back', async () => {
    await nameItem('ALDI', 'Crackers', 'Rye crackers', phone)
    await nameOnReceipt('e2', 'p2', 'Crackers#1', 'Prawn crackers', 'x', phone)
    expect(await shown()).toEqual(['Rye crackers', 'Prawn crackers', 'Crackers'])
    expect(productViews(await receipts(), [])).toHaveLength(3)
    expect((await phone.auditLog.toArray()).map((n) => n.kind)).toEqual(['receipt-corrected'])
    await nameOnReceipt('e2', 'p2', 'Crackers#1', null, 'x', phone)
    expect(await shown()).toEqual(['Rye crackers', 'Rye crackers', 'Crackers'])
    expect((await phone.entries.get('e2'))!.photos[0]!.items).toBeUndefined()
  })

  it('a name on one receipt keeps the price you corrected and the kind you chose', async () => {
    await correctReceipt('e1', 'p1', { items: [{ key: 'Crackers#1', price: 130 }], extra: [] }, ['x'], phone)
    await changeItem('e1', 'p1', 'Crackers#1', { kind: 'Snacks and treats' as never }, phone)
    await nameOnReceipt('e1', 'p1', 'Crackers#1', 'Rye crackers', 'x', phone)
    expect((await phone.entries.get('e1'))!.photos[0]!.items).toMatchObject([{ price: 130, name: 'Rye crackers', kind: 'Snacks and treats' }])
  })
})

// Owner, 2026-12-06: one of three alike was renamed in "Correct this receipt", and the others kept the old name.
describe('namesOnReceipt: a name typed in "Correct this receipt"', () => {
  const item = (key: string, name: string, price: number, more: object = {}) => ({ key, name, price, quantity: 1, ...more })
  const names = (items: ReturnType<typeof item>[], typed: Record<string, string>) => Object.fromEntries(namesOnReceipt(items, new Map(Object.entries(typed))))

  it('goes to the lines alike at the same price each, and not to one at another price', () => {
    const lines = [item('Lemonade#1', 'Lemonade', 300), item('Lemonade#2', 'Lemonade', 300), item('LEMONADE#1', 'LEMONADE', 600, { quantity: 2 }), item('Lemonade#3', 'Lemonade', 450), item('added#1', 'Lemonade', 300)]
    expect(names(lines, { 'Lemonade#1': 'Fizzy' })).toEqual({ 'Lemonade#1': 'Fizzy', 'Lemonade#2': 'Fizzy', 'LEMONADE#1': 'Fizzy' })
  })

  it('stays with its own line when lines alike are given two names', () => {
    const lines = [item('Crackers#1', 'Crackers', 120), item('Crackers#2', 'Crackers', 120), item('Crackers#3', 'Crackers', 120)]
    const typed = { 'Crackers#1': 'Rye crackers', 'Crackers#2': 'Prawn crackers' }
    expect(names(lines, typed)).toEqual(typed)
  })
})

// Owner, 2026-12-06: a name for every time is matched by the name alone, so what it takes in is said first.
describe('printedAlike: what a name for every time would rename', () => {
  type Line = [name: string, price: number, more?: object]
  const receipt = (id: string, shop: string, date: string, lines: Line[]) =>
    ({ id, entryId: `e-${id}`, shop, date, currency: '£', total: null, adds: true, items: lines.map(([name, price, more], i) => ({ key: `${name}#${i + 1}`, name, price, quantity: 1, ...more })) }) as unknown as KnownReceipt

  it('counts the shop’s items of that name at one’s price, other shops left out, and a small rise is one product', () => {
    const all = [receipt('1', 'Asda', '2026-10-01', [['Lemonade', 300], ['Lemonade', 600, { quantity: 2 }]]), receipt('2', 'ASDA', '2026-10-09', [['LEMONADE', 330]]), receipt('3', 'Aldi', '2026-10-10', [['Lemonade', 900]])]
    expect(printedAlike(all, 'Asda', 'Lemonade')).toMatchObject({ items: 3, receipts: 2, low: { each: 300, date: '2026-10-01' }, high: { each: 330, date: '2026-10-09' }, apart: false })
    expect(printedAlike(all, 'Asda', 'Cola')).toBeNull()
  })

  it('says they may be two products: two prices on one receipt, or prices far apart', () => {
    expect(printedAlike([receipt('1', 'Asda', '2026-10-01', [['Crackers', 120], ['Crackers', 130]])], 'Asda', 'Crackers')?.apart).toBe(true)
    const far = (price: number) => printedAlike([receipt('1', 'Asda', '2026-10-01', [['Crackers', 100]]), receipt('2', 'Asda', '2026-10-02', [['Crackers', price]])], 'Asda', 'Crackers')?.apart
    expect([far(149), far(150)]).toEqual([false, true])
  })

  it('leaves out an item you added or named on its own receipt, but not the one being named', () => {
    const all = [receipt('1', 'Asda', '2026-10-01', [['Crackers', 120], ['Prawn crackers', 400, { readAs: 'Crackers', key: 'Crackers#2' }], ['Crackers', 900, { key: 'added#1' }]])]
    expect(printedAlike(all, 'Asda', 'Crackers')).toMatchObject({ items: 1, apart: false })
    expect(printedAlike(all, 'Asda', 'Crackers', { receiptId: '1', key: 'Crackers#2' })).toMatchObject({ items: 2, apart: true })
  })
})

// Owner, 2026-12-06: "I should be able to de-select the ones which I do not want from the list".
describe('nameAlike: naming the ones you ticked', () => {
  let phone: LifeDesignDB
  const add = (id: string, day: string, price: string) => phone.entries.put({ ...areaEntry({ id: `e${id}`, text: '', expect: [] }, `2026-10-${day}`), photos: [{ id: `p${id}`, text: `ALDI\nCrackers ${price}\nTOTAL ${price}` }] })
  beforeEach(async () => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
    await add('1', '20', '1.20')
    await add('2', '21', '4.50')
    await add('3', '22', '1.30')
  })
  afterEach(async () => {
    await phone.delete()
  })
  const receipts = async () => receiptsAndCopies(await phone.entries.toArray(), {}, {}, rememberedNamesOf((await phone.settings.get(ITEM_NAMES_SETTING))?.value)).receipts
  const shown = async () => (await receipts()).map((r) => itemShown(r.items[0]!))
  const products = async () => productViews(await receipts(), []).map((v) => `${v.title} ${v.times}`).sort()
  /** Names them, the 4.50 one left out. */
  const name = async (to: string, later: boolean) => {
    const { list } = printedAlike(await receipts(), 'Aldi', 'Crackers')!
    await nameAlike('Aldi', 'Crackers', to, { chosen: list.filter((a) => a.each !== 450), left: list.filter((a) => a.each === 450), later }, phone)
  }

  it('leaves one out as it was, a product of its own, and later receipts take the name', async () => {
    await name('Rye crackers', true)
    await add('4', '23', '1.25')
    expect(await shown()).toEqual(['Rye crackers', 'Crackers', 'Rye crackers', 'Rye crackers'])
    expect(await products()).toEqual(['Crackers 1', 'Rye crackers 3'])
  })

  it('without later receipts, names only the ticked ones', async () => {
    await name('Rye crackers', false)
    await add('4', '23', '4.60')
    expect(await shown()).toEqual(['Rye crackers', 'Crackers', 'Rye crackers', 'Crackers'])
    expect(await products()).toEqual(['Crackers 2', 'Rye crackers 2'])
  })

  it('takes one out after you had named them all: it goes to the name read', async () => {
    for (const later of [true, false]) {
      await nameItem('Aldi', 'Crackers', 'Rye crackers', phone)
      expect(await shown()).toEqual(['Rye crackers', 'Rye crackers', 'Rye crackers'])
      await name('Rye crackers', later)
      expect(await shown()).toEqual(['Rye crackers', 'Crackers', 'Rye crackers'])
      for (const id of ['1', '2', '3']) await nameOnReceipt(`e${id}`, `p${id}`, 'Crackers#1', null, 'x', phone)
    }
  })

  it('takes in those named alike on their own receipts, so they are one product again', async () => {
    for (const id of ['1', '3']) await nameOnReceipt(`e${id}`, `p${id}`, 'Crackers#1', 'Rye crackers', 'x', phone)
    const list = printedAlike(await receipts(), 'Aldi', 'Crackers', { receiptId: 'p1', key: 'Crackers#1' })!.list
    expect(list.map((a) => a.each)).toEqual([120, 130, 450])
    await nameAlike('Aldi', 'Crackers', 'Rye crackers', { chosen: list.slice(0, 2), left: list.slice(2), later: true }, phone)
    expect(await shown()).toEqual(['Rye crackers', 'Crackers', 'Rye crackers'])
    expect((await phone.entries.get('e3'))!.photos[0]!.items).toBeUndefined()
    expect(await products()).toEqual(['Crackers 1', 'Rye crackers 2'])
  })

  it('keeps an earlier name on one left out of a new one', async () => {
    for (const later of [true, false]) {
      await nameItem('Aldi', 'Crackers', 'Biscuits', phone)
      await name('Rye crackers', later)
      expect(await shown()).toEqual(['Rye crackers', 'Biscuits', 'Rye crackers'])
      for (const id of ['1', '2', '3']) await nameOnReceipt(`e${id}`, `p${id}`, 'Crackers#1', null, 'x', phone)
    }
  })
})
