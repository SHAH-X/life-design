import { useId, useRef, useState } from 'react'
import { db } from '../../db/db'
import { addToDos } from '../../db/repo'
import type { StepPriority, StepRepeat } from '../../db/types'
import { suggest, type Bought } from '../../domain/shoppingList'
import { PRIORITIES, splitToDos } from '../../domain/steps'
import { SHOPPING, type TodoList } from '../../domain/todoLists'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { useWhen, type When } from './useWhen'

/** A second tap this soon is meant for what was there, not what is now in its place. */
const TAP_REST_MS = 300
/** How many of your past groceries the bar offers as you type; the list behind has them all. */
const MATCHES = 4

interface Props {
  lists: readonly TodoList[]
  initialList: string | undefined
  /** What you've bought before and what's on the Shopping list, for matches as you type there. */
  bought: readonly Bought[]
  onList: readonly string[]
  onClose: () => void
}

/**
 * A small bar above the keyboard (v0.70, owner: "can't see the list"): the list stays in view behind it. Type or
 * dictate, send with the arrow or Return, and it stays for the next one; with the box empty the button is Done. A
 * dictated "new line" still makes two.
 */
export function AddBar({ lists, initialList, bought, onList, onClose }: Props) {
  const textId = useId()
  const [text, setText] = useState('')
  const [when, setWhen] = useState<When>({ due: '', someday: false })
  const [list, setList] = useState(initialList ?? '')
  const [priority, setPriority] = useState<StepPriority | ''>('')
  const [repeat, setRepeat] = useState<StepRepeat | ''>('')
  const [added, setAdded] = useState('')
  const day = useWhen(when, setWhen)
  const saving = useRef(false)
  const sent = useRef(-TAP_REST_MS)
  const lines = splitToDos(text)
  const shopping = list === SHOPPING
  const typed = (text.split('\n').at(-1) ?? '').trim()
  const matches = shopping && typed ? suggest(bought, typed, onList).filter((b) => b.name.toLowerCase() !== typed.toLowerCase()).slice(0, MATCHES) : []

  const save = async (words: string) => {
    // A grocery has no day.
    const { due, someday } = shopping ? { due: '', someday: false } : when
    await addToDos(words, due || undefined, db, list || undefined, { priority: priority || undefined, repeat: repeat || undefined, someday })
    const all = splitToDos(words)
    // One put aside goes into a folded part of the list, so say where it went.
    const where = someday ? ' to Someday' : ''
    setAdded(all.length === 1 ? `Added${where}: ${all[0]}` : `Added ${all.length} to-dos${where}`)
    // How urgent and how often are about that one, so the next starts without them.
    setPriority('')
    setRepeat('')
  }
  const send = async (words: string, at: number) => {
    if (saving.current) return
    saving.current = true
    sent.current = at
    // Emptied at once, so a second tap has nothing to send; put back if it couldn't be saved.
    const kept = text
    setText('')
    try {
      await save(words)
    } catch {
      setText(kept)
    } finally {
      saving.current = false
    }
  }
  /** The tap's own time, which a frozen clock can't hold still. */
  const done = (at: number) => {
    if (at - sent.current >= TAP_REST_MS) onClose()
  }

  return (
    <Dialog
      title="Add to your list"
      bar
      onClose={onClose}
      onBackdrop={lines.length ? undefined : onClose}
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
            <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as StepPriority | '')}>
              <option value="">Priority</option>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <select aria-label="Repeats" value={repeat} onChange={(e) => setRepeat(e.target.value as StepRepeat | '')}>
              <option value="">No repeat</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </div>
          {/* One button in one place: the arrow with something typed, Done with nothing. */}
          {lines.length ? (
            <button type="button" className="primary send" aria-label="Add" onPointerDown={(e) => e.preventDefault()} onClick={(e) => void send(text, e.timeStamp)}>
              <Icon name="arrow-up" />
            </button>
          ) : (
            <button type="button" className="send-done" onClick={(e) => done(e.timeStamp)}>
              Done
            </button>
          )}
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
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          if (lines.length) void send(text, e.timeStamp)
        }}
      />
      {shopping ? null : (
        <>
          {day.chips}
          {day.dateInput}
        </>
      )}
      {matches.length ? (
        <div className="chip-row" role="group" aria-label="Bought before">
          {matches.map(({ name }) => (
            <button
              key={name}
              type="button"
              className="chip often-chip"
              aria-label={`Add ${name}`}
              onPointerDown={(e) => e.preventDefault()}
              // What was half typed to find it has done its job; earlier lines stay to be sent.
              onClick={() => {
                setText(text.replace(/[^\n]*$/, ''))
                void save(name)
              }}
            >
              <Icon name="plus" size={16} />
              {name}
            </button>
          ))}
        </div>
      ) : null}
      <p className="muted small added" role="status">
        {added}
      </p>
    </Dialog>
  )
}
