import { useLiveQuery } from 'dexie-react-hooks'
import { type ReactNode, useId, useState } from 'react'
import { db } from '../../db/db'
import { changeItem, fileItem, ITEM_KINDS_SETTING, nameAlike, nameItem, nameOnReceipt, rememberItemKind } from '../../db/receiptItems'
import { nameCard } from '../../db/statements'
import { type CardPaid, ITEM_KINDS, itemShown, paidFor, type ReceiptItem } from '../../domain/receipts'
import { givenBack, isAddedKey, itemKeys, type KnownReceipt, money, namesOf, offerWords, paid, type AlikeItem, printedAlike, productKey, rememberedKey, rememberedKindsOf, returnedOn, spentOn } from '../../domain/shopping'
import type { ItemMarks } from '../../domain/worthBuying'
import { dayMonth, dayMonthLong } from '../../lib/dates'
import { Dialog } from '../../ui/Dialog'
import { CorrectReceipt } from './CorrectReceipt'
import { ForSheet } from './PaymentSheets'
import { markLabel, MarkSheet } from './WorthBuying'

// One receipt (v0.20.18, owner 2026-10-31: "i cannot see the item in that receipt or which category the item … is
// assigned to"): its items, each with its price and kind, and a tap to choose another kind or say you returned it. A
// returned item comes off what was spent; what was paid stays as printed, for matching a card payment. An item on
// offer shows what was paid, then what it was and what the offer took off (v0.20.19, owner's choice).

/** How a receipt was paid, for its sheet (v0.24.0, owner 2026-11-06: "so I know which account to look for the
 *  statement to see its transaction"): its card, the account you said that is, and the payment matched to it. */
export interface PaidWith {
  card?: CardPaid
  /** The account you said its card is, "" for none of them; undefined when you haven't said. */
  said?: string
  /** The account it was paid from, by the name it's shown by: its card's, else its payment's. */
  accountName?: string
  /** The payment matched to it, and the account that's in, by its name. */
  payment?: { date: string; amount: number; accountName: string }
  /** Its account has no statement for its day yet. */
  notIn: boolean
  /** Your accounts, to choose its card's from: each as its statement names it, and by the name it's shown by. */
  accounts: readonly (readonly [account: string, name: string])[]
  /** The account its matched payment is in. */
  paymentAccount?: string
  /** What went on a gift card (v0.24.1), what's left for a card, and the gift cards bought through Blue Light Card
   *  before it, newest first, each by the account it came out of. */
  byGiftCard?: number
  onCard?: number
  /** The gift card bought for it, as the statements show it: a little under what went on the card (owner 2026-11-20). */
  bought?: { date: string; amount: number; accountName: string }
  giftCards?: readonly { id: string; date: string; amount: number; accountName: string }[]
}

/** "Visa ending 4417": a card in words (a screen reader says "••" as dots). */
const cardWords = (card: CardPaid) => `${card.scheme ?? 'Card'} ending ${card.last4}`

/** A receipt's items and what it came to; "Open the entry" for its photo and journal. */
export function ReceiptSheet(props: { receipt: KnownReceipt; /** Every receipt, for what a new name would take in. */ all: readonly KnownReceipt[]; names: string[]; suggestions: string[]; marks: ItemMarks; paidWith?: PaidWith; onApprove: (approve: boolean) => Promise<void>; onOpenEntry: () => void; onClose: () => void }) {
  const { receipt, all, names, suggestions, marks, paidWith, onApprove, onOpenEntry, onClose } = props
  const [chosen, setChosen] = useState<number | null>(null)
  const [choosingCard, setChoosingCard] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const keys = itemKeys(receipt.items).map((key, i) => receipt.items[i]!.key ?? key)
  const item = chosen === null ? undefined : receipt.items[chosen]
  if (item && chosen !== null) return <ItemSheet receipt={receipt} all={all} item={item} itemKey={keys[chosen]!} names={names} suggestions={suggestions} marks={marks} onClose={() => setChosen(null)} />
  if (choosingCard && paidWith?.card) return <CardSheet card={paidWith.card} said={paidWith.said} accounts={paidWith.accounts} paymentAccount={paidWith.paymentAccount} onClose={() => setChoosingCard(false)} />
  if (correcting) return <CorrectReceipt receipt={receipt} all={all} onClose={() => setCorrecting(false)} />
  const returned = returnedOn(receipt)
  const offers = receipt.items.reduce((s, it) => s + (it.saving ?? (it.price < 0 ? -it.price : 0)), 0)
  const footer = (
    <button type="button" className="primary wide" onClick={onOpenEntry}>
      Open the entry
    </button>
  )
  if (receipt.refund) return <RefundSheet receipt={receipt} footer={footer} onClose={onClose} />
  return (
    <Dialog title={receipt.shop || 'No shop read'} onClose={onClose} footer={footer} full>
      <p className="muted small">
        {dayMonthLong(receipt.date)} · {receipt.readBy ? 'Read by your AI' : 'Read by the phone'}
      </p>
      {/* Paid with loyalty points (v0.25.1, owner 2026-11-07: listed, not counted). */}
      {receipt.points ? <p>Paid with {receipt.points} points · not counted as spent</p> : null}
      {paidWith ? <Paid paid={paidWith} date={receipt.date} currency={receipt.currency} onCard={() => setChoosingCard(true)} /> : null}
      {receipt.items.length ? (
        <ul className="plain-list compact receipt-items rc-items" aria-label="Items">
          {receipt.items.map((it, i) => (
            <li key={keys[i]}>
              {it.price > 0 ? (
                <button type="button" className="line-button rc-item-button" onClick={() => setChosen(i)}>
                  <ItemText item={it} currency={receipt.currency} />
                </button>
              ) : (
                <ItemText item={it} currency={receipt.currency} />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No items read.</p>
      )}
      <p className="rc-total">
        <span className="rc-total-main">
          Total <strong>{money(paid(receipt), receipt.currency)}</strong>
        </span>
        {receipt.adds ? null : <TotalNote>Its items don’t add up to this total</TotalNote>}
        {offers ? <TotalNote>{`${money(offers, receipt.currency)} off with offers`}</TotalNote> : null}
        {returned ? <TotalNote>{`${money(returned, receipt.currency)} returned`}</TotalNote> : null}
        {returned ? (
          <TotalNote strong>{`${money(spentOn(receipt), receipt.currency)} spent`}</TotalNote>
        ) : null}
      </p>
      {/* Step 1 (2026-11-23): items that don't reach the printed total aren't counted until you say so. */}
      {receipt.held ? <p>Not counted as spent yet.</p> : receipt.approved ? <p className="muted small">Counted, as you said, though its items don’t add up.</p> : null}
      {receipt.edited ? <p className="muted small">Corrected by you.</p> : null}
      <div className="doc-file-actions">
        {receipt.held ? (
          <button type="button" onClick={() => void onApprove(true)}>
            Count {money(paid(receipt), receipt.currency)} anyway
          </button>
        ) : receipt.approved ? (
          <button type="button" onClick={() => void onApprove(false)}>
            Stop counting it
          </button>
        ) : null}
        <button type="button" onClick={() => setCorrecting(true)}>
          Correct this receipt
        </button>
      </div>
    </Dialog>
  )
}

/** A refund slip (v0.20.20): what came back, item by item, in words; counted nowhere, so nothing on it to change. Its
 *  items' return is marked on the receipt they were bought on (owner, 2026-11-01). */
function RefundSheet(props: { receipt: KnownReceipt; footer: ReactNode; onClose: () => void }) {
  const { receipt, footer, onClose } = props
  return (
    <Dialog title={`${receipt.shop || 'No shop read'} refund`} onClose={onClose} footer={footer} full>
      <p className="muted small">
        {dayMonthLong(receipt.date)} · {receipt.readBy ? 'Read by your AI' : 'Read by the phone'}
      </p>
      <ul className="plain-list compact receipt-items rc-items" aria-label="Items">
        {receipt.items.map((it, i) => (
          <li key={`${it.name}#${i}`}>
            <span className="rc-item">
              <span className="rc-name">{itemShown(it)}</span>
              <span className="rc-price">
                <span className="rc-sep"> · </span>
                {money(it.price, receipt.currency)} back
              </span>
              <span className="rc-kind">{it.kind ?? 'Not sorted'}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="rc-total">
        <span className="rc-total-main">
          Total <strong>{money(givenBack(receipt), receipt.currency)}</strong> back
        </span>
        {receipt.giftCard ? <TotalNote>to a gift card</TotalNote> : null}
      </p>
      <p className="muted small">Not counted. Say “I returned it” on the receipt you bought them on.</p>
    </Dialog>
  )
}

/** What went on a gift card; which card paid the rest and the account that is, with a tap to say or change it; then its
 *  payment, or why there's none yet; and the gift cards bought through Blue Light Card before it, by account. */
function Paid({ paid, date, currency, onCard }: { paid: PaidWith; date: string; currency: string; onCard: () => void }) {
  const { card, said, accountName, payment, notIn, byGiftCard, bought, giftCards } = paid
  if (!card && !payment && !byGiftCard) return null
  const whole = Boolean(byGiftCard) && paid.onCard === 0
  const gift = byGiftCard ? (whole ? 'Paid by gift card' : `${money(byGiftCard, currency)} of it by gift card`) : null
  const how = whole
    ? ''
    : said === '' && card ? `Paid with ${cardWords(card)} · not one of your accounts` : accountName ? `Paid from ${accountName}${card ? ` · ${cardWords(card)}` : ''}` : card ? `Paid with ${cardWords(card)}` : ''
  const then = whole
    ? null
    : payment
    ? `Payment on ${dayMonth(payment.date)} · ${money(payment.amount, '£')}${payment.accountName !== accountName ? ` · ${payment.accountName}` : ''}`
    : notIn
      ? `${accountName} statement for ${dayMonth(date)} not in yet`
      : said
        ? 'No payment matched yet'
        : null
  return (
    <div>
      {gift ? <p>{gift}</p> : null}
      {how ? (
        <p>
          {how}
          {card ? (
            <>
              {' '}
              <button type="button" className="small-link" onClick={onCard}>
                {said === undefined ? 'Which account?' : 'Change'}
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {then ? <p className="muted small">{then}</p> : null}
      {gift && bought ? (
        <p className="muted small">
          Gift card bought on {dayMonth(bought.date)} · {money(bought.amount, '£')} · {bought.accountName}
        </p>
      ) : null}
      {gift && !bought && giftCards?.length ? (
        <>
          <p className="muted small">Gift cards bought through Blue Light Card before it</p>
          <ul className="plain-list compact" aria-label="Gift cards bought before it">
            {giftCards.map((g) => (
              <li key={g.id} className="muted small">
                {dayMonth(g.date)} · {money(g.amount, '£')} · {g.accountName}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

/** Which of your accounts a card is (v0.24.0): one tap is kept, for every receipt with that card, earlier ones too. */
function CardSheet(props: { card: CardPaid; said?: string; accounts: PaidWith['accounts']; paymentAccount?: string; onClose: () => void }) {
  const { card, said, accounts, paymentAccount, onClose } = props
  const name = useId()
  const choose = async (account: string) => {
    await nameCard(card.last4, account)
    onClose()
  }
  return (
    <Dialog title="Which account is it?" onClose={onClose}>
      <p className="muted small">{cardWords(card)} · every receipt with it follows</p>
      {accounts.length ? null : <p>Bring in a statement for its account, then choose it here.</p>}
      <div role="radiogroup" aria-label={`The account ${cardWords(card)} is`} className="purpose-list">
        {accounts.map(([account, shown]) => (
          <label key={account} className="purpose-option">
            <input type="radio" name={name} value={account} checked={said === account} onChange={() => void choose(account)} />
            <span className="purpose-text">
              <span className="purpose-label">{shown}</span>
              {account === paymentAccount ? <span className="muted small">Its payment is here</span> : null}
            </span>
          </label>
        ))}
        <label className="purpose-option">
          <input type="radio" name={name} value="" checked={said === ''} onChange={() => void choose('')} />
          <span className="purpose-text">
            <span className="purpose-label">Not one of my accounts</span>
            <span className="muted small">Its statements aren’t brought in</span>
          </span>
        </label>
      </div>
    </Dialog>
  )
}

/** What follows the total, set apart: an offer, a return, what was spent. */
function TotalNote({ children, strong }: { children: string; strong?: boolean }) {
  return (
    <span className={strong ? 'rc-total-note rc-total-spent' : 'rc-total-note'}>
      <span className="rc-sep"> · </span>
      {children}
    </span>
  )
}

/** One item: its name and price, what an offer took off, and its kind: the row's words, in a grid. */
function ItemText({ item, currency }: { item: ReceiptItem; currency: string }) {
  return (
    <span className="rc-item">
      <span className="rc-name">{item.returned ? <s>{itemShown(item)}</s> : itemShown(item)}</span>
      <span className="rc-price">
        <span className="rc-sep"> · </span>
        {item.quantity > 1 ? `${item.quantity} × ` : ''}
        {money(paidFor(item), currency)}
      </span>
      {item.saving ? (
        <span className="rc-was">
          Was {money(item.price, currency)} · {money(item.saving, currency)} off
        </span>
      ) : null}
      <span className="rc-kind" data-returned={item.returned ? 'true' : undefined}>
        {item.price < 0 ? offerWords(item, currency) : [item.kind ?? 'Not sorted', ...(item.returned ? ['Returned'] : [])].join(' · ')}
      </span>
    </span>
  )
}

/** One item: whether you returned it, and what kind it is. Each tap is kept, and goes back to the receipt. A kind you
 *  choose is kept for this item at this shop, on every receipt (v0.20.37); where no shop was read, for this receipt only. */
function ItemSheet(props: { receipt: KnownReceipt; all: readonly KnownReceipt[]; item: ReceiptItem; itemKey: string; names: string[]; suggestions: string[]; marks: ItemMarks; onClose: () => void }) {
  const { receipt, all, item, itemKey, names, suggestions, marks, onClose } = props
  const name = useId()
  const [choosingWho, setChoosingWho] = useState(false)
  const [marking, setMarking] = useState(false)
  const shop = receipt.shop.trim()
  const [naming, setNaming] = useState(false)
  const markKey = productKey(shop, item)
  const kept = useLiveQuery(async () => rememberedKindsOf((await db.settings.get(ITEM_KINDS_SETTING))?.value), [])
  const mine = namesOf(item).some((n) => kept?.[rememberedKey(shop, n)])
  const save = async (change: Parameters<typeof changeItem>[3]) => {
    await changeItem(receipt.entryId, receipt.id, itemKey, change)
    onClose()
  }
  const choose = async (kind: (typeof ITEM_KINDS)[number]) => {
    if (!shop) return save({ kind })
    // Kept for the item at its shop, so this receipt follows it: a choice of its own would stop it following a later one.
    await changeItem(receipt.entryId, receipt.id, itemKey, { kind: null })
    await rememberItemKind(shop, item.name, kind)
    onClose()
  }
  const backToAi = async () => {
    await changeItem(receipt.entryId, receipt.id, itemKey, { kind: null })
    for (const n of namesOf(item)) await rememberItemKind(shop, n, null)
    onClose()
  }
  // Taken back, it goes from the name that was read too, or that one would show again.
  const fileUnder = async (who: string) => {
    for (const n of who ? [item.name] : namesOf(item)) await fileItem(shop, n, who)
  }
  return (
    <>
      <Dialog title={itemShown(item)} onClose={onClose}>
        <p className="muted small">
          {receipt.shop || 'No shop read'} · {money(paidFor(item), receipt.currency)}
        </p>
        <div className="button-row" style={{ display: 'flex', gap: '8px', margin: '8px 0 16px', flexWrap: 'wrap' }}>
          <button type="button" className="small-link" onClick={() => setNaming(true)}>
            Rename
          </button>
          {shop ? (
            <>
            <button type="button" className="small-link" onClick={() => setChoosingWho(true)}>
              {item.forWho ? `For: ${item.forWho}` : '+ Who was it for?'}
            </button>
            <button type="button" className="small-link" onClick={() => setMarking(true)}>
              {markLabel(marks[markKey])}
            </button>
            </>
          ) : null}
        </div>
        <div className="purpose-list">
          <label className="purpose-option">
            <input type="checkbox" checked={Boolean(item.returned)} onChange={(event) => void save({ returned: event.target.checked })} />
            <span className="purpose-text">
              <span className="purpose-label">I returned it</span>
              <span className="muted small">Its price no longer counts as spent</span>
            </span>
          </label>
        </div>
        <p className="question-text" id={`${name}-kind`}>
          What kind is it?
        </p>
        <div role="radiogroup" aria-labelledby={`${name}-kind`} className="purpose-list">
          {ITEM_KINDS.map((kind) => (
            <label key={kind} className="purpose-option">
              <input type="radio" name={name} value={kind} checked={item.kind === kind} onChange={() => void choose(kind)} />
              <span className="purpose-text">
                <span className="purpose-label">{kind}</span>
              </span>
            </label>
          ))}
          {mine ? (
            <label className="purpose-option">
              <input type="radio" name={name} value="" checked={false} onChange={() => void backToAi()} />
              <span className="purpose-text">
                <span className="purpose-label">Back to the AI’s guess</span>
              </span>
            </label>
          ) : null}
        </div>
        {shop ? <p className="muted small">Later receipts with this item at {shop} follow its kind and who it was for.</p> : null}
      </Dialog>
      {choosingWho ? <ForSheet current={item.forWho ?? ''} names={names} suggestions={suggestions} onFile={fileUnder} onClose={() => setChoosingWho(false)} /> : null}
      {marking ? <MarkSheet target={{ key: markKey, shop, name: itemShown(item) }} marks={marks} onClose={() => setMarking(false)} /> : null}
      {naming ? <NameSheet receipt={receipt} all={all} item={item} itemKey={itemKey} onClose={() => setNaming(false)} /> : null}
    </>
  )
}

/** What you call an item (v0.61.0): every time this shop prints it, or on this receipt alone, as a shop may print one word for two
 *  things. An item you added, or one with no shop read, is named on its receipt alone. */
function NameSheet({ receipt, all, item, itemKey, onClose }: { receipt: KnownReceipt; all: readonly KnownReceipt[]; item: ReceiptItem; itemKey: string; onClose: () => void }) {
  const shop = receipt.shop.trim()
  const printed = item.readAs ?? item.name
  const everywhere = Boolean(shop) && !isAddedKey(itemKey)
  const alike = everywhere ? printedAlike(all, shop, printed, { receiptId: receipt.id, key: itemKey }) : null
  const price = (pence: number) => money(pence, receipt.currency)
  const was = itemShown(item)
  const [name, setName] = useState(was)
  const [every, setEvery] = useState(everywhere && !item.readAs)
  // The ones unticked in the list (v0.63.0), and whether later receipts take the name.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [later, setLater] = useState(true)
  const idOf = (a: AlikeItem) => `${a.receiptId}|${a.key}`
  const mine = `${receipt.id}|${itemKey}`
  const list = alike?.list ?? []
  const toggle = (one: string) => setOff((now) => new Set(now.has(one) ? [...now].filter((x) => x !== one) : [...now, one]))
  const id = useId()
  const here = (next: string | null) => nameOnReceipt(receipt.entryId, receipt.id, itemKey, next, `${was} is now ${next ?? 'named as read'}`)
  const save = async () => {
    const next = name.trim()
    if (!next) return
    if (every && (next !== was || item.readAs || off.size || !later)) {
      await nameAlike(shop, printed, next, { chosen: list.filter((a) => !off.has(idOf(a))), left: list.filter((a) => off.has(idOf(a))), later })
    } else if (!every && (next !== was || item.yours)) await here(next)
    onClose()
  }
  const back = async () => {
    if (item.readAs) await here(null)
    else await nameItem(shop, printed, '')
    onClose()
  }
  const saveButton = (wide: boolean) => (
    <button type="button" className={wide ? 'primary wide' : 'primary'} disabled={!name.trim()} onClick={() => void save()}>
      Save
    </button>
  )
  const footer =
    item.yours || item.readAs ? (
      <div className="footer-row">
        <button type="button" className="link" onClick={() => void back()}>
          {item.readAs ? 'Undo for this receipt' : 'Back to the name read'}
        </button>
        {saveButton(false)}
      </div>
    ) : (
      saveButton(true)
    )
  return (
    <Dialog title="Rename item" onClose={onClose} footer={footer} full>
      <label className="question-text" htmlFor={id}>
        What do you call it?
      </label>
      <input id={id} data-autofocus value={name} maxLength={80} autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} />
      <p className="muted small">{isAddedKey(itemKey) ? 'You added this item.' : `The receipt says “${printed}”.`}</p>
      {everywhere ? (
        <div role="radiogroup" aria-label="Applies to" className="purpose-list top-gap">
          <label className="purpose-option">
            <input type="radio" name={`${id}-scope`} value="every" checked={every} onChange={() => setEvery(true)} />
            <span className="purpose-text">
              <span className="purpose-label">Every time {shop} prints this</span>
              <span className="muted small">{off.size || !later ? `${list.length - off.size} of ${list.length} items${later ? ', and later ones' : ''}` : alike && alike.items > 1 ? `${alike.items} items on ${alike.receipts} ${alike.receipts === 1 ? 'receipt' : 'receipts'}, ${alike.low.each === alike.high.each ? price(alike.low.each) : `${price(alike.low.each)} to ${price(alike.high.each)}`} each, and later ones` : 'Only this one so far, and later ones'}</span>
            </span>
          </label>
          <label className="purpose-option">
            <input type="radio" name={`${id}-scope`} value="one" checked={!every} onChange={() => setEvery(false)} />
            <span className="purpose-text">
              <span className="purpose-label">Only this receipt</span>
              <span className="muted small">When the shop prints the same words for something else</span>
            </span>
          </label>
        </div>
      ) : null}
      {/* A name is matched, never a price (v0.62.0), and two products can cost the same (v0.63.1, owner 2026-12-06): every one is
          listed to untick, and prices far apart are said as well. */}
      {alike && alike.items > 1 && every ? (
        <>
          <p id={`${id}-alike`}>
            {alike.apart ? `${price(alike.low.each)} on ${dayMonth(alike.low.date)} and ${price(alike.high.each)} on ${dayMonth(alike.high.date)}: these may be two products. ` : ''}Untick any that are something else.
          </p>
          <div role="group" aria-labelledby={`${id}-alike`} className="purpose-list">
            {list.map((a) => (
              <label key={idOf(a)} className="purpose-option">
                <input type="checkbox" checked={!off.has(idOf(a))} disabled={idOf(a) === mine} onChange={() => toggle(idOf(a))} />
                <span className="purpose-text">
                  <span className="purpose-label">
                    {price(a.each)} · {dayMonth(a.date)}
                  </span>
                  <span className="muted small">{idOf(a) === mine ? 'The one you’re naming' : a.shown}</span>
                </span>
              </label>
            ))}
            <label className="purpose-option">
              <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />
              <span className="purpose-text">
                <span className="purpose-label">Later receipts</span>
                <span className="muted small">Any {shop} prints this way from now on</span>
              </span>
            </label>
          </div>
        </>
      ) : null}
    </Dialog>
  )
}
