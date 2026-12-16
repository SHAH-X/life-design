import { useId, useLayoutEffect, useRef, useState } from 'react'
import { db } from '../../db/db'
import { addToDos } from '../../db/repo'
import type { Step } from '../../db/types'
import { keyOf, suggest, type Bought } from '../../domain/shoppingList'
import { todoIcon } from '../../domain/todoIcon'
import { SHOPPING } from '../../domain/todoLists'
import { Icon } from '../../ui/Icon'

/** How many show before "Show all": enough to scan, short enough to keep what's done in reach. */
const FIRST = 8

/**
 * Under the shopping list (v0.70, owner: "search and select from the list for groceries"): what you buy often, a
 * search over everything you've bought or listed, and all of it on request. One tap adds; the row stays, ticked, in
 * its place.
 */
export function Suggestions({ bought, steps, onList }: { bought: readonly Bought[]; steps: readonly Step[]; onList: readonly string[] }) {
  const searchId = useId()
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [taken, setTaken] = useState<readonly string[]>([])
  const anchor = useRef<{ row: Element; top: number } | null>(null)

  // Adding puts a row on the list above, which would slide these down under the finger: scroll by as much.
  useLayoutEffect(() => {
    const held = anchor.current
    if (!held) return
    anchor.current = null
    window.scrollBy(0, held.row.getBoundingClientRect().top - held.top)
  }, [steps])

  // Ticked only while it is on the list: taken off again (deleted or ticked off), it is offered again. A tap whose
  // to-do hasn't arrived yet is left alone.
  const arrived = useRef(new Set<string>())
  useLayoutEffect(() => {
    const on = new Set(onList.map(keyOf))
    for (const name of taken) if (on.has(keyOf(name))) arrived.current.add(name)
    const gone = taken.filter((name) => arrived.current.has(name) && !on.has(keyOf(name)))
    if (gone.length === 0) return
    for (const name of gone) arrived.current.delete(name)
    setTaken(taken.filter((name) => !gone.includes(name)))
  }, [onList, taken])

  if (bought.length === 0) return null
  const stillOn = onList.filter((words) => !taken.includes(words))
  const searching = query.trim() !== ''
  const often = suggest(bought, query, stillOn)
  // Nothing bought twice yet: offer what there is, so the first receipts are of use.
  const everything = suggest(bought, query, stillOn, true)
  const found = searching || (!all && often.length) ? often : everything
  const shown = searching || all ? found : found.slice(0, FIRST)
  const title = searching ? 'Found' : all || !often.length ? 'Bought before' : 'Often bought'

  const take = async (name: string, row: Element) => {
    if (taken.includes(name)) return
    anchor.current = { row, top: row.getBoundingClientRect().top }
    setTaken((t) => [...t, name])
    await addToDos(name, undefined, db, SHOPPING)
  }

  return (
    <section className="suggestions" aria-label="Suggestions">
      <label className="visually-hidden" htmlFor={searchId}>
        Search what you've bought
      </label>
      <input id={searchId} type="search" value={query} placeholder="Search what you've bought" enterKeyHint="search" onChange={(e) => setQuery(e.target.value)} />
      <h2 className="section-title">{title}</h2>
      {shown.length ? (
        <ul className="todo-list">
          {shown.map(({ name }) => {
            const done = taken.includes(name)
            return (
              <li key={name}>
                <button type="button" className="suggestion" aria-label={done ? `${name}, added` : `Add ${name}`} disabled={done} onClick={(e) => void take(name, e.currentTarget)}>
                  <span className="todo-icon" aria-hidden="true">
                    {todoIcon(name, SHOPPING)}
                  </span>
                  <span className="suggestion-name">{name}</span>
                  <Icon name={done ? 'check' : 'plus'} />
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="muted">{searching ? 'Nothing bought before matches. Add it to your list above.' : 'All of it is on your list.'}</p>
      )}
      {!searching && !all && everything.length > shown.length ? (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all ({everything.length})
        </button>
      ) : null}
    </section>
  )
}
