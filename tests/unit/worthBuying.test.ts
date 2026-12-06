import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyImport, createBackup, type RawData } from '../../src/db/backup'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import { markItem } from '../../src/db/receiptItems'
import type { Product } from '../../src/db/types'
import { productViews } from '../../src/domain/products'
import { type KnownReceipt, rememberedKey } from '../../src/domain/shopping'
import { ITEM_MARKS_SETTING, type ItemMark, markFor, marksOf, worthBuying } from '../../src/domain/worthBuying'

// Fictional receipts only.
const receipt = (id: string, shop: string, date: string, items: [name: string, price: number][]): KnownReceipt =>
  ({ id, entryId: `e-${id}`, shop, date, currency: '£', total: null, adds: true, items: items.map(([name, price]) => ({ name, price, quantity: 1 })) }) as unknown as KnownReceipt
const mark = (shop: string, name: string, said: ItemMark['mark'] = 'again', note = ''): Record<string, ItemMark> => ({ [rememberedKey(shop, name)]: { mark: said, note, shop, name, at: 1 } })

describe('worthBuying: your marks, by shop', () => {
  it('puts a chain’s names under one shop, with what you last paid', () => {
    const views = productViews([receipt('1', 'Tesco Express', '2026-10-01', [['Hummus', 120]]), receipt('2', 'TESCO', '2026-10-09', [['Hummus', 135], ['Crackers', 90]])], [])
    const shops = worthBuying({ ...mark('Tesco Express', 'Hummus'), ...mark('TESCO', 'Crackers', 'not', 'stale') }, views)
    expect(shops).toHaveLength(1)
    expect(shops[0]!.again.map((i) => [i.name, i.last?.each, i.last?.date])).toEqual([['Hummus', 135, '2026-10-09']])
    expect(shops[0]!.not.map((i) => [i.name, i.mark.note])).toEqual([['Crackers', 'stale']])
  })

  it('never carries a mark to another shop’s item, joined as the same product or not', () => {
    const joined: Product = { id: 'p', members: [rememberedKey('Aldi', 'Hummus'), rememberedKey('Tesco', 'Hummus')], notSame: [], regular: true, createdAt: 1, updatedAt: 1 }
    const views = productViews([receipt('1', 'Aldi', '2026-10-01', [['Hummus', 99]]), receipt('2', 'Tesco', '2026-10-09', [['Hummus', 135]])], [joined])
    expect(views).toHaveLength(1)
    const shops = worthBuying(mark('Aldi', 'Hummus'), views)
    expect(shops.map((s) => [s.shop, s.again.map((i) => i.last?.each)])).toEqual([['Aldi', [99]]])
  })

  it('stays, by the name and shop you marked, when its receipt is gone', () => {
    expect(worthBuying(mark('Aldi', 'Hummus', 'again', 'the smooth one'), [])).toMatchObject([{ shop: 'Aldi', again: [{ name: 'Hummus', last: null, mark: { note: 'the smooth one' } }], not: [] }])
  })

  it('leaves out anything malformed', () => {
    const good = mark('Aldi', 'Hummus')
    expect(marksOf({ ...good, a: null, b: 'again', c: { mark: 'maybe', note: '', shop: 'Aldi', name: 'x', at: 1 }, d: { mark: 'again', note: '', shop: ' ', name: 'x', at: 1 } })).toEqual(good)
    expect([marksOf(undefined), marksOf([good]), marksOf('x')]).toEqual([{}, {}, {}])
  })
})

describe('markItem', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })
  const kept = async (database = phone) => marksOf((await database.settings.get(ITEM_MARKS_SETTING))?.value)

  it('keeps a mark and its note, and takes it back, leaving nothing behind', async () => {
    const target = { keys: [rememberedKey('Aldi', 'Hummus')], shop: 'Aldi', name: 'Hummus' }
    await markItem(target, { mark: 'again', note: ' the smooth one ' }, phone)
    expect(markFor(await kept(), target.keys)).toMatchObject({ mark: 'again', note: 'the smooth one', shop: 'Aldi', name: 'Hummus' })
    await markItem(target, null, phone)
    expect(await kept()).toEqual({})
  })

  it('moves a mark made before you corrected the item’s name', async () => {
    const [read, yours] = [rememberedKey('Aldi', 'Humnus'), rememberedKey('Aldi', 'Hummus')]
    await markItem({ keys: [read], shop: 'Aldi', name: 'Humnus' }, { mark: 'again', note: '' }, phone)
    expect(markFor(await kept(), [yours, read])?.mark).toBe('again')
    await markItem({ keys: [yours, read], shop: 'Aldi', name: 'Hummus' }, { mark: 'not', note: '' }, phone)
    expect(Object.keys(await kept())).toEqual([yours])
  })

  it('comes back from a backup', async () => {
    await markItem({ keys: ['aldi|hummus'], shop: 'Aldi', name: 'Hummus' }, { mark: 'not', note: 'too salty' }, phone)
    const other = openDb(`phone-${crypto.randomUUID()}`)
    const { data } = await createBackup(phone)
    await applyImport(JSON.parse(JSON.stringify(data)) as RawData, other)
    expect(data.settings.some((s) => s.key === ITEM_MARKS_SETTING)).toBe(true)
    expect(await kept(other)).toEqual(await kept())
    await other.delete()
  })
})
