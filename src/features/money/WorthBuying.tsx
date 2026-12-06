import { useId, useState } from 'react'
import { markItem } from '../../db/receiptItems'
import { titleCaseShouted } from '../../domain/money'
import { type ItemMark, type ItemMarks, MARK_WORDS, type MarkedItem, type MarkedShop, markFor, type MarkTarget } from '../../domain/worthBuying'
import { shortDayMonth } from '../../lib/dates'
import { money } from '../../lib/money'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'

// Worth buying (v0.60.0, owner 2026-12-06: "mark the products which I liked from various stores so that I can try to buy those
// products from those stores specifically"): a list for each shop, and the one sheet a mark is made in, wherever it's opened.

/** The link that opens the sheet: the question, or what you said. */
export const markLabel = (mark: ItemMark | undefined) => (mark ? `You said: ${MARK_WORDS[mark.mark]}` : '+ Buy it again?')

/** Would you buy it again, at this shop? Two answers and a note of your own, kept on Save. */
export function MarkSheet({ target, marks, onClose }: { target: MarkTarget; marks: ItemMarks; onClose: () => void }) {
  const was = markFor(marks, target.keys)
  const [mark, setMark] = useState<ItemMark['mark'] | null>(was?.mark ?? null)
  const [note, setNote] = useState(was?.note ?? '')
  const [sure, setSure] = useState(false)
  const id = useId()
  const save = async () => {
    if (!mark) return
    await markItem(target, { mark, note })
    onClose()
  }
  const remove = async () => {
    if (!sure) return setSure(true)
    await markItem(target, null)
    onClose()
  }
  const footer = was ? (
    <div className="footer-row">
      <button type="button" className="link" onClick={() => void remove()}>
        {sure ? 'Tap again to remove it' : 'Remove the mark'}
      </button>
      <button type="button" className="primary" onClick={() => void save()}>
        Save
      </button>
    </div>
  ) : (
    <button type="button" className="primary wide" disabled={!mark} onClick={() => void save()}>
      Save
    </button>
  )
  return (
    <Dialog title="Buy it again?" onClose={onClose} footer={footer} full>
      <p>
        {target.name} · {titleCaseShouted(target.shop)}
      </p>
      <div role="radiogroup" aria-label="Would you buy it again?" className="purpose-list">
        {(['again', 'not'] as const).map((m) => (
          <label key={m} className="purpose-option">
            <input type="radio" name={`${id}-mark`} value={m} checked={mark === m} onChange={() => setMark(m)} />
            <span className="purpose-text">
              <span className="purpose-label">{MARK_WORDS[m]}</span>
            </span>
          </label>
        ))}
      </div>
      <label className="question-text top-gap" htmlFor={id}>
        Anything to remember? (optional)
      </label>
      <input id={id} value={note} maxLength={80} autoCapitalize="sentences" onChange={(e) => setNote(e.target.value)} />
    </Dialog>
  )
}

/** The row in Receipts that opens the list. */
export function WorthBuyingRow({ shops, onOpen }: { shops: readonly MarkedShop[]; onOpen: () => void }) {
  const again = shops.reduce((n, s) => n + s.again.length, 0)
  const not = shops.reduce((n, s) => n + s.not.length, 0)
  const status = [again ? `${again} to buy again` : '', not ? `${not} not again` : ''].filter(Boolean).join(' · ') || 'What you liked, by shop'
  return (
    <button type="button" className="money-month-card worth-open" onClick={onOpen}>
      <span className="list-text">
        <span className="list-title">Worth buying</span>
        <span className="list-status">{status}</span>
      </span>
      <span className="list-chevron" aria-hidden="true">
        <Icon name="chevron-right" size={16} />
      </span>
    </button>
  )
}

/** A shop at a time: what you'd buy again there, then what you wouldn't. */
export function WorthBuyingSheet({ shops, marks, onClose }: { shops: readonly MarkedShop[]; marks: ItemMarks; onClose: () => void }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [changing, setChanging] = useState<MarkTarget | null>(null)
  const shop = shops.find((s) => s.key === chosen) ?? shops[0]
  const open = (item: MarkedItem) => setChanging({ keys: [item.key], shop: item.mark.shop, name: item.name })
  return (
    <>
      <Dialog title="Worth buying" onClose={onClose} full>
        {shop ? (
          <>
            <div role="group" aria-label="Shop" className="chip-row">
              {shops.map((s) => (
                <button key={s.key} type="button" className="chip" aria-pressed={s === shop} onClick={() => setChosen(s.key)}>
                  {titleCaseShouted(s.shop)}
                </button>
              ))}
            </div>
            <Marked title={MARK_WORDS.again} items={shop.again} onOpen={open} />
            <Marked title={MARK_WORDS.not} items={shop.not} onOpen={open} />
            <p className="muted small">Prices are what you last paid, not what the shop charges now.</p>
          </>
        ) : (
          <p>Nothing marked yet. Open a receipt, tap an item, then “Buy it again?”.</p>
        )}
      </Dialog>
      {changing ? <MarkSheet target={changing} marks={marks} onClose={() => setChanging(null)} /> : null}
    </>
  )
}

function Marked({ title, items, onOpen }: { title: string; items: readonly MarkedItem[]; onOpen: (item: MarkedItem) => void }) {
  const headingId = useId()
  if (items.length === 0) return null
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="question-text">
        {title}
      </h3>
      <ul className="plain-list compact">
        {items.map((item) => (
          <li key={item.key}>
            <button type="button" className="line-button product-row" onClick={() => onOpen(item)}>
              <span className="product-name">{item.name}</span>
              {item.last ? <span className="product-change">{money(Math.round(item.last.each), item.last.currency || '£')}</span> : null}
              <span className="product-sub">{[item.last ? `${shortDayMonth(item.last.date)}${item.last.saving ? ' · on offer' : ''}` : 'No receipt for it now', item.mark.note ? `“${item.mark.note}”` : ''].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
