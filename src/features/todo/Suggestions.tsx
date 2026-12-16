import { useId, useLayoutEffect, useRef, useState } from 'react'
import { db } from '../../db/db'
import { addToDos } from '../../db/repo'
import type { Step } from '../../db/types'
import { keyOf, suggest, type Bought } from '../../domain/shoppingList'
import { aisleOf, byAisle, type GrocerySorts, pictureOf } from '../../domain/groceries'
import { SHOPPING } from '../../domain/todoLists'
import { Icon } from '../../ui/Icon'

/** How many of the often bought show: enough to scan, short enough to keep the aisles in reach. */
const FIRST = 8

/**
 * Under the shopping list (v0.70, owner: "search and select from the list for groceries"): a search, what you buy
 * often, and everything bought or listed folded by aisle (v0.71). One tap adds; the row stays, ticked, in its place.
 */
export function Suggestions({ bought, sorts, steps, onList }: { bought: readonly Bought[]; sorts: GrocerySorts; steps: readonly Step[]; onList: readonly string[] }) {
  const searchId = useId()
  const [query, setQuery] = useState('')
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
  const everything = searching ? [] : suggest(bought, query, stillOn, true)

  const take = async (name: string, row: Element) => {
    if (taken.includes(name)) return
    anchor.current = { row, top: row.getBoundingClientRect().top }
    setTaken((t) => [...t, name])
    await addToDos(name, undefined, db, SHOPPING)
  }

  const rows = (list: readonly Bought[]) => (
    <ul className="todo-list aisle-rows">
      {list.map((one) => {
        const done = taken.includes(one.name)
        return (
          <li key={one.name}>
            <button type="button" className="suggestion" aria-label={done ? `${one.name}, added` : `Add ${one.name}`} disabled={done} onClick={(e) => void take(one.name, e.currentTarget)}>
              <span className="todo-icon" aria-hidden="true">
                {pictureOf(one, sorts)}
              </span>
              <span className="suggestion-name">{one.name}</span>
              <Icon name={done ? 'check' : 'plus'} />
            </button>
          </li>
        )
      })}
    </ul>
  )

  return (
    <section className="suggestions" aria-label="Suggestions">
      <label className="visually-hidden" htmlFor={searchId}>
        Search what you've bought
      </label>
      <input id={searchId} type="search" value={query} placeholder="Search what you've bought" enterKeyHint="search" onChange={(e) => setQuery(e.target.value)} />
      {searching ? (
        <>
          <h2 className="section-title">Found</h2>
          {often.length ? rows(often) : <p className="muted">Nothing bought before matches. Add it to your list above.</p>}
        </>
      ) : (
        <>
          {/* Nothing bought twice yet: offer what there is, so the first receipts are of use. */}
          {(often.length ? often : everything).length ? (
            <>
              <h2 className="section-title">{often.length ? 'Often bought' : 'Bought before'}</h2>
              {rows((often.length ? often : everything).slice(0, FIRST))}
            </>
          ) : null}
          <h2 className="section-title">By aisle</h2>
          {everything.length ? (
            byAisle(everything, (one) => aisleOf(one, sorts)).map((group) => (
              <details key={group.aisle} className="aisle-fold">
                <summary>
                  {group.aisle} ({group.items.length})
                </summary>
                {rows(group.items)}
              </details>
            ))
          ) : (
            <p className="muted">All of it is on your list.</p>
          )}
        </>
      )}
    </section>
  )
}
