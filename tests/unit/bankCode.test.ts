import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type LifeDesignDB, openDb } from '../../src/db/db'
import { accountNamesOf, filePayment, markOwnPayee, namePayee, OWN_PAYEES, ownPayeesOf, PAYEE_FOR, PAYEE_KINDS, PAYEE_NAMES, PAYMENT_FOR, setPayeeKind } from '../../src/db/statements'
import type { BankLine, Bill } from '../../src/db/types'
import { isListed, paidAgainst } from '../../src/domain/bills'
import { classify, isGiftCardBuy, isTo, kindOf, linkReceipts, payeeOf, regularPayments, savedFor, withFor } from '../../src/domain/money'
import type { KnownReceipt } from '../../src/domain/shopping'

// A bank's own code before the shop ("IAP ASDA …", owner 2026-12-11) is no part of its name: the payment is the shop's. What
// you said about it while the code was in its name (a kind, a name, who for, yours, a bill) still holds for those payments,
// and is never spread to the shop's others. Fictional lines only.
let n = 0
const line = (date: string, pounds: number, description: string): BankLine => ({ id: `c${n++}`, account: 'Example ···1234', date, amount: Math.round(pounds * 100), description, type: '', balance: null, adds: true, createdAt: 1, updatedAt: 1 })
const none = new Set<string>()

describe('a payee without the bank’s code', () => {
  it('is the shop, with the name it was saved under before; a name that only begins alike is left alone', () => {
    expect(payeeOf('IAP ASDA SOMETOWN GBR')).toEqual({ key: 'asda', name: 'Asda', was: 'iap asda sometown' })
    expect(payeeOf('iap  Example Cafe')).toEqual({ key: 'example cafe', name: 'Example Cafe', was: 'iap example cafe' })
    expect(payeeOf('IAPETUS BOOKS')).toEqual({ key: 'iapetus books', name: 'Iapetus Books' })
    expect(payeeOf('IAP')).toEqual({ key: 'iap', name: 'Iap' })
  })

  it('matches its receipt, at a chain and at another shop', () => {
    const lines = classify([line('2026-10-05', -12, 'IAP ASDA SOMETOWN'), line('2026-10-06', -7.5, 'IAP EXAMPLE CAFE')], none)
    const receipt = (id: string, shop: string, date: string, total: number): KnownReceipt => ({ id, entryId: id, shop, date, currency: '£', total, adds: true, items: [{ name: 'Thing', price: total, quantity: 1 }], dated: true, readBy: null })
    const links = linkReceipts(lines, [receipt('a', 'ASDA', '2026-10-05', 1200), receipt('b', 'Example Cafe', '2026-10-06', 750)])
    expect(lines.map((l) => links.get(l.id)?.id)).toEqual(['a', 'b'])
  })

  it('is one payee with the same shop paid without the code, and a gift card is still known', () => {
    const lines = classify([line('2026-10-01', -5, 'IAP EXAMPLE CAFE'), line('2026-10-02', -5, 'EXAMPLE CAFE'), line('2026-10-03', -9.5, 'IAP BLC GIFTCARD DEMOTOWN')], none)
    expect(new Set(lines.slice(0, 2).map((l) => l.payee.key)).size).toBe(1)
    expect(isGiftCardBuy(lines[2]!)).toBe(true)
  })
})

describe('what was said about a payment while the code was in its payee’s name', () => {
  const banks = [line('2026-10-05', -12, 'IAP ASDA SOMETOWN'), line('2026-10-06', -20, 'ASDA SOMETOWN')]

  it('holds for those payments and is not spread to the shop’s others: kind, who for, yours', () => {
    const lines = classify(banks, none)
    expect(lines.map((l) => kindOf(l, { 'iap asda sometown': 'Giving' }))).toEqual(['Giving', 'Groceries'])
    expect(lines.map((l) => kindOf(l, { 'iap asda sometown': 'Giving', asda: 'Shopping' }))).toEqual(['Giving', 'Shopping'])
    expect(withFor(lines, { 'iap asda sometown': 'Sam' }, {}).map((l) => l.forWho)).toEqual(['Sam', undefined])
    expect(savedFor({ constructor: 'x' }, { key: 'toString', name: '' })).toBeUndefined()
    expect(classify(banks, new Set(['iap asda sometown'])).map((l) => l.moving)).toEqual(['own', null])
  })

  it('a name given to it is the shop’s, every payment alike; a chain goes by its own name; a newer name wins', () => {
    const cafe = [line('2026-10-05', -5, 'IAP EXAMPLE CAFE'), line('2026-10-06', -5, 'EXAMPLE CAFE')]
    expect(classify(cafe, none, { 'iap example cafe': 'Corner cafe' }).map((l) => l.payee.name)).toEqual(['Corner cafe', 'Corner cafe'])
    expect(classify(cafe, none, { 'iap example cafe': 'Corner cafe', 'example cafe': 'The cafe' }).map((l) => l.payee.name)).toEqual(['The cafe', 'The cafe'])
    expect(classify(banks, none, { 'iap asda sometown': 'Asda app' }).map((l) => l.payee.name)).toEqual(['Asda', 'Asda'])
  })

  it('a bill linked to it is still paid by it, and is not offered again', () => {
    const lines = classify(['2026-08-03', '2026-09-03', '2026-10-03'].map((d) => line(d, -8, 'IAP EXAMPLE STREAMING')), none)
    const bill = { payee: 'iap example streaming', amount: 800 } as Bill
    expect(paidAgainst(bill, lines)).toEqual({ date: '2026-10-03', amount: 800, differs: false })
    const found = regularPayments(lines, '2026-10', '2026-10-26')
    expect(found).toHaveLength(1)
    expect(isListed([bill], found[0]!)).toBe(true)
    expect(isListed([{ payee: 'example gym' }], found[0]!)).toBe(false)
    expect(isTo(lines[0]!, 'example streaming')).toBe(true)
  })
})

describe('changing it afterwards replaces what was saved under the old name', () => {
  let phone: LifeDesignDB
  beforeEach(() => {
    phone = openDb(`phone-${crypto.randomUUID()}`)
  })
  afterEach(async () => {
    await phone.delete()
  })
  const put = (key: string, value: unknown) => phone.settings.put({ key, value } as never)
  const read = async (key: string) => accountNamesOf(await phone.settings.get(key))

  it('a kind, a name, who for and yours: the old one never comes back', async () => {
    for (const key of [PAYEE_KINDS, PAYEE_NAMES, PAYEE_FOR]) await put(key, { 'iap asda sometown': 'Old', 'iap example cafe': 'Kept' })
    await put(OWN_PAYEES, ['iap asda sometown', 'iap example cafe'])
    await setPayeeKind('asda', null, phone)
    await namePayee('asda', '', phone)
    await filePayment('c1', 'asda', '', 'all', phone)
    await markOwnPayee('asda', false, phone)
    for (const key of [PAYEE_KINDS, PAYEE_NAMES, PAYEE_FOR]) expect(await read(key)).toEqual({ 'iap example cafe': 'Kept' })
    expect(ownPayeesOf(await phone.settings.get(OWN_PAYEES))).toEqual(['iap example cafe'])
    await setPayeeKind('example cafe', 'Eating out', phone)
    expect(await read(PAYEE_KINDS)).toEqual({ 'example cafe': 'Eating out' })
  })

  it('one payment filed under nobody stays so, over a name saved under the old one', async () => {
    await put(PAYEE_FOR, { 'iap asda sometown': 'Sam' })
    await filePayment('c1', 'asda', '', 'one', phone)
    expect(await read(PAYMENT_FOR)).toEqual({ c1: '' })
  })
})
