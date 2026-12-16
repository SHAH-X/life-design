import { useEffect, useId, useRef, useState } from 'react'
import { db } from '../../db/db'
import { addToDos } from '../../db/repo'
import type { Step } from '../../db/types'
import { ITEM_FOR_SETTING, ITEM_KINDS_SETTING } from '../../db/receiptItems'
import { ITEM_NAMES_SETTING, receiptsAndCopies, rememberedKindsOf, rememberedNamesOf } from '../../domain/shopping'
import { boughtBefore, suggest, type Bought } from '../../domain/shoppingList'
import { splitToDos } from '../../domain/steps'
import { SHOPPING, type TodoList } from '../../domain/todoLists'
import { ITEM_MARKS_SETTING, marksOf } from '../../domain/worthBuying'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { useDayField } from './DayField'
import { useToday } from './useToday'

/** A second tap this soon after a suggestion is meant for the one that was there, not the one now in its place. */
const TAP_REST_MS = 300

async function loadBought(today: string): Promise<Bought[]> {
  const setting = async (key: string) => (await db.settings.get(key))?.value
  const [entries, steps, kinds, itemFor, called, marks] = await Promise.all([
    db.entries.toArray(),
    db.steps.toArray(),
    setting(ITEM_KINDS_SETTING),
    setting(ITEM_FOR_SETTING),
    setting(ITEM_NAMES_SETTING),
    setting(ITEM_MARKS_SETTING),
  ])
  const { receipts } = receiptsAndCopies(entries, rememberedKindsOf(kinds), rememberedNamesOf(itemFor), rememberedNamesOf(called))
  return boughtBefore(receipts, steps, marksOf(marks), today)
}

/**
 * One box on the keyboard (v0.68, owner: the sheet "looks confusing"): type or dictate, send with the arrow or Return,
 * and it stays open for the next one. A dictated "new line" still makes two. It goes on the list you were looking at
 * (v0.69); on Shopping, what you buy often is a tap away, worked out on this phone.
 */
export function AddSheet({ lists, initialList, steps, onClose }: { lists: readonly TodoList[]; initialList: string | undefined; steps: readonly Step[]; onClose: () => void }) {
  const textId = useId()
  const today = useToday()
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [list, setList] = useState(initialList ?? '')
  const [added, setAdded] = useState('')
  const day = useDayField(due, setDue)
  const saving = useRef(false)
  const tapped = useRef(-TAP_REST_MS)
  const lines = splitToDos(text)

  // What was on the shopping list when the sheet opened isn't offered; what you add from here stays in its place, ticked,
  // so nothing moves under the finger.
  const [onList] = useState(() => steps.filter((s) => s.status === 'active' && s.list === SHOPPING).map((s) => s.text))
  const [taken, setTaken] = useState<readonly string[]>([])
  const [bought, setBought] = useState<Bought[] | null>(null)
  const shopping = list === SHOPPING
  useEffect(() => {
    if (shopping && bought === null) void loadBought(today).then(setBought)
  }, [shopping, bought, today])
  const typed = (text.split('\n').at(-1) ?? '').trim()
  const offered = shopping && bought ? suggest(bought, typed, onList) : []

  const save = async (words: string) => {
    await addToDos(words, due || undefined, db, list || undefined)
    const all = splitToDos(words)
    setTaken((t) => [...t, ...all.map((w) => w.toLowerCase())])
    setAdded(all.length === 1 ? `Added: ${all[0]}` : `Added ${all.length} to-dos`)
  }
  const add = async () => {
    if (saving.current || lines.length === 0) return
    saving.current = true
    // Emptied at once, so a second tap has nothing to send; put back if it couldn't be saved.
    setText('')
    try {
      await save(text)
    } catch {
      setText(text)
    } finally {
      saving.current = false
    }
  }
  const take = async (name: string, at: number) => {
    // The tap's own time, which a frozen clock can't hold still.
    if (at - tapped.current < TAP_REST_MS) return
    tapped.current = at
    // What was half typed to find it has done its job.
    if (typed) setText(text.replace(/[^\n]*$/, ''))
    await save(name)
  }

  return (
    <Dialog
      title="Something to do"
      onClose={onClose}
      footer={
        <div className="footer-row quick-add">
          <div className="quick-picks">
            <select aria-label="List" value={list} onChange={(e) => setList(e.target.value)}>
              <option value="">No list</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            {day.select}
          </div>
          <button type="button" className="primary send" aria-label="Add" disabled={lines.length === 0} onPointerDown={(e) => e.preventDefault()} onClick={() => void add()}>
            <Icon name="arrow-up" />
          </button>
        </div>
      }
    >
      <label className="visually-hidden" htmlFor={textId}>
        What needs doing?
      </label>
      <textarea
        id={textId}
        data-autofocus
        value={text}
        rows={1}
        maxLength={2000}
        autoCapitalize="sentences"
        enterKeyHint="send"
        placeholder={shopping ? 'What do you need?' : 'What needs doing?'}
        onChange={(e) => {
          // Typing changes what's offered on purpose: the next tap is meant.
          tapped.current = -TAP_REST_MS
          setText(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          void add()
        }}
      />
      {day.dateInput}
      <p className="muted small added" role="status">
        {added}
      </p>
      {offered.length ? (
        <div className="often" role="group" aria-label="Often bought">
          <p className="muted small">{typed ? 'Bought before' : 'Often bought'}</p>
          <div className="chip-row">
            {offered.map(({ name }) => {
              const done = taken.includes(name.toLowerCase())
              return (
                <button
                  key={name}
                  type="button"
                  className="chip often-chip"
                  aria-label={done ? `${name}, added` : `Add ${name}`}
                  disabled={done}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={(e) => void take(name, e.timeStamp)}
                >
                  <Icon name={done ? 'check' : 'plus'} size={16} />
                  {name}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </Dialog>
  )
}
