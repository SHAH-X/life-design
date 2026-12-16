import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useUndo } from '../../app/undo'
import { db } from '../../db/db'
import { deleteStep, mergeSteps, restoreStep, setStepStatus } from '../../db/repo'
import type { Entry, Step } from '../../db/types'
import { dayLabel, isStale, lookAlikePairs, openInOrder, PRIORITIES, stepLine } from '../../domain/steps'
import { todoIcon } from '../../domain/todoIcon'
import { aisleOf, byAisle, GROCERY_SORTS_SETTING, type Grocery, type GrocerySorts, pictureOf, sortsOf, toSort } from '../../domain/groceries'
import { SHOPPING, type TodoList } from '../../domain/todoLists'
import { keyOf, type Bought } from '../../domain/shoppingList'
import { shortDate } from '../../lib/dates'
import { Icon } from '../../ui/Icon'
import { Loading } from '../../ui/Loading'
import { SwipeRow } from '../../ui/SwipeRow'
import { useEntryTitle } from '../areas/AreasProvider'
import { useToday } from '../today/useToday'
import { AddBar } from './AddBar'
import { EditList, ListTabs } from './ListTabs'
import { loadBought } from './loadBought'
import { SortWithAi } from './SortWithAi'
import { StepSheet } from './StepSheet'
import { Suggestions } from './Suggestions'
import { useChosenList, useTodoLists } from './useTodoLists'

/** A second tap this soon after ticking is meant for the row that was there, not the one that moved into its place. */
const TICK_REST_MS = 300

const byRecent = (a: Step, b: Step) => b.updatedAt - a.updatedAt

/**
 * To do, its own tab (v0.70, owner, after Tiimo): the lists as big words across the top, what's to do under High,
 * Medium and Low (Shopping by aisle, and one card for it under All, v0.71), a row to add one (the list stays in view), shopping suggestions, and what's put aside for someday (v0.73) and what's done folded at the foot.
 * It holds the next steps kept from your writing too (v0.11).
 */
export function TodoScreen() {
  const data = useLiveQuery(async () => {
    const steps = await db.steps.toArray()
    const entries = await db.entries.bulkGet([...new Set(steps.flatMap((s) => s.entryIds))])
    const sorts = sortsOf((await db.settings.get(GROCERY_SORTS_SETTING))?.value)
    return { steps, sorts, byId: new Map(entries.filter((e): e is Entry => e !== undefined).map((e) => [e.id, e])) }
  }, [])
  const lists = useTodoLists()
  const today = useToday()
  // Read once a visit, not kept live: adding one would reorder what's offered under the finger.
  const [bought, setBought] = useState<Bought[] | null>(null)
  useEffect(() => {
    void loadBought(today).then(setBought)
  }, [today])
  // Render only once loaded, so nothing jumps under your finger.
  if (!data || !lists || !bought) return <Loading />
  return <Board steps={data.steps} sorts={data.sorts} entries={data.byId} lists={lists} bought={bought} today={today} />
}

function Board({ steps: every, sorts, entries, lists, bought, today }: { steps: readonly Step[]; sorts: GrocerySorts; entries: ReadonlyMap<string, Entry>; lists: readonly TodoList[]; bought: readonly Bought[]; today: string }) {
  const [chosen, choose] = useChosenList(lists)
  const [sheet, setSheet] = useState<'add' | Step | null>(null)
  const offerUndo = useUndo()
  const entryTitle = useEntryTitle()
  const ticked = useRef(-TICK_REST_MS)
  const now = Date.now()

  const steps = chosen ? every.filter((s) => s.list === chosen.id) : every
  const working = steps.filter((s) => s.status === 'active')
  const stale = working.filter((s) => isStale(s, now)).sort(byRecent)
  const fresh = working.filter((s) => !isStale(s, now) && !s.someday)
  const later = working.filter((s) => s.someday).sort(byRecent)
  const open = openInOrder(fresh, today)
  const ongoing = fresh.filter((s) => s.kind === 'ongoing').sort(byRecent)
  // A ticked grocery isn't a thing done: it's offered again under Suggestions, and Undo covers a slip (owner).
  const done = steps.filter((s) => s.status !== 'active' && s.list !== SHOPPING).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
  const pairs = lookAlikePairs(working)
  const onList = every.filter((s) => s.status === 'active' && s.list === SHOPPING).map((s) => s.text)

  const shopping = chosen?.id === SHOPPING
  const kinds = new Map(bought.map((b) => [keyOf(b.name), b.kind]))
  const grocery = (text: string): Grocery => ({ name: text, kind: kinds.get(keyOf(text)) })
  // Under All, the shopping list is one card: its groceries aren't to-dos of their own there (owner).
  const listed = chosen ? open : open.filter((s) => s.list !== SHOPPING)
  const onShopping = chosen ? 0 : open.length - listed.length

  // High, Medium, Low, then the rest; with none marked, one list and no headings.
  const marked = PRIORITIES.map((p) => ({ label: p.label, steps: listed.filter((s) => s.priority === p.value) })).filter((g) => g.steps.length)
  const rest = listed.filter((s) => !s.priority)
  const groups = marked.length ? [...marked, ...(rest.length ? [{ label: 'Other', steps: rest }] : [])] : [{ label: '', steps: rest }]

  const tick = async (step: Step, at: number) => {
    // The tap's own time, which a frozen clock can't hold still.
    if (at - ticked.current < TICK_REST_MS) return
    ticked.current = at
    if (step.status !== 'active') return setStepStatus(step.id, 'active')
    await setStepStatus(step.id, 'done')
    // Not the old row put back: a repeating one has made its next, which this takes off again.
    offerUndo('Ticked off', () => setStepStatus(step.id, 'active'))
  }
  const remove = async (step: Step) => {
    await deleteStep(step.id)
    offerUndo('To-do deleted', () => restoreStep(step))
  }

  const row = (step: Step) => {
    const finished = step.status !== 'active'
    const from = step.entryIds.map((id) => entries.get(id)).find((e): e is Entry => e !== undefined)
    const meta = (
      finished
        ? [step.finishedAt === null ? '' : `${step.status === 'done' ? 'Done' : 'Stopped'} ${shortDate(step.finishedAt)}`]
        : [
            chosen ? '' : lists.find((l) => l.id === step.list)?.name,
            step.due ? dayLabel(step.due, today) : '',
            step.repeat === 'week' ? 'Weekly' : step.repeat === 'month' ? 'Monthly' : '',
            step.kind === 'ongoing' ? 'Ongoing' : '',
            from ? `from ${entryTitle(from)}` : '',
          ]
    )
      .filter(Boolean)
      .join(' · ')
    // A one-off has a circle; an ongoing one is never ticked daily.
    const tickable = step.kind === 'once'
    const tickButton = tickable ? (
      <button type="button" className={finished ? 'todo-tick done' : 'todo-tick'} aria-label={finished ? `Bring back ${step.text}` : `Tick off ${step.text}`} onClick={(e) => void tick(step, e.timeStamp)} />
    ) : null
    return (
      <li key={step.id} className={shopping ? undefined : 'todo-card'}>
        <SwipeRow deleteLabel={`Delete ${step.text}`} onDelete={() => void remove(step)}>
          <div className="todo-row">
            {/* A shopping list is crossed off down its left edge; a to-do is ticked at the right. */}
            {shopping ? tickButton : null}
            <span className="todo-icon" aria-hidden="true">
              {step.list === SHOPPING ? pictureOf(grocery(step.text), sorts) : todoIcon(step.text, step.list)}
            </span>
            <button type="button" className={finished ? 'todo-words done' : 'todo-words'} onClick={() => setSheet(step)}>
              <span className={finished ? 'todo-text muted' : 'todo-text'}>{stepLine(step)}</span>
              {meta ? <span className="muted small">{meta}</span> : null}
            </button>
            {shopping ? null : tickButton}
          </div>
        </SwipeRow>
      </li>
    )
  }

  return (
    <>
      <h1 className="visually-hidden">To do</h1>
      <ListTabs lists={lists} chosen={chosen} onChoose={choose} />

      {pairs.length ? (
        <section className="card" aria-label="These look alike">
          <h2>These look alike</h2>
          <ul className="plain-list">
            {pairs.map(([a, b]) => {
              // The one with more entries behind it stays; on a tie, the older one.
              const [keep, gone] = b.entryIds.length > a.entryIds.length || (b.entryIds.length === a.entryIds.length && b.createdAt < a.createdAt) ? [b, a] : [a, b]
              return (
                <li key={`${a.id}:${b.id}`} className="pair">
                  <span>
                    “{a.text}” and “{b.text}”
                  </span>
                  <button type="button" onClick={() => void mergeSteps(keep.id, gone.id)}>
                    Merge
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {shopping
        ? byAisle(open, (s) => aisleOf(grocery(s.text), sorts)).map((group) => (
            <section key={group.aisle} aria-label={group.aisle}>
              <h2 className="aisle-head">{group.aisle}</h2>
              <ul className="todo-list aisle-rows">{group.items.map(row)}</ul>
            </section>
          ))
        : groups.map((group) =>
            group.steps.length ? (
              <section key={group.label} aria-label={group.label || 'To do'}>
                {group.label ? <h2 className="priority-head">{group.label}</h2> : null}
                <ul className="todo-list">{group.steps.map(row)}</ul>
              </section>
            ) : null,
          )}
      {onShopping ? (
        <button type="button" className="shopping-card" onClick={() => choose(SHOPPING)}>
          <span className="todo-icon" aria-hidden="true">
            🛒
          </span>
          <span className="suggestion-name">
            Shopping · {onShopping} {onShopping === 1 ? 'item' : 'items'}
          </span>
          <Icon name="chevron-right" />
        </button>
      ) : null}
      {open.length || ongoing.length || later.length ? null : (
        <p className="muted">{chosen ? `Nothing on ${chosen.name} yet.` : "Nothing yet. After an entry, “Anything you'd like to do with this?” keeps one here."}</p>
      )}
      <button type="button" className="todo-add" onClick={() => setSheet('add')}>
        Add it to your list +
      </button>

      {ongoing.length ? (
        <section aria-label="Ongoing">
          <h2 className="section-title">Ongoing</h2>
          <ul className="todo-list">{ongoing.map(row)}</ul>
        </section>
      ) : null}

      {stale.length ? (
        <>
          <h2 className="section-title">Not touched lately</h2>
          <ul className="plain-list">
            {stale.map((s) => (
              <li key={s.id} className="stale-step">
                <span>{stepLine(s)}</span>
                <span className="row">
                  <button type="button" onClick={() => void setStepStatus(s.id, 'active')}>
                    Keep
                  </button>
                  <button type="button" className="link" onClick={() => void setStepStatus(s.id, s.kind === 'once' ? 'done' : 'stopped')}>
                    Finish
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {shopping ? (
        <>
          <Suggestions bought={bought} sorts={sorts} steps={every} onList={onList} />
          <SortWithAi names={toSort([...bought, ...onList.map(grocery)], sorts)} />
        </>
      ) : null}

      {later.length ? (
        <details className="finished-steps">
          <summary>Someday ({later.length})</summary>
          <ul className="todo-list">{later.map(row)}</ul>
        </details>
      ) : null}

      {done.length ? (
        <details className="finished-steps">
          <summary>Done ({done.length})</summary>
          <ul className="todo-list">{done.map(row)}</ul>
        </details>
      ) : null}

      {chosen ? (
        <p>
          <EditList lists={lists} list={chosen} onChoose={choose} />
        </p>
      ) : null}

      {sheet === 'add' ? (
        <AddBar lists={lists} initialList={chosen?.id} bought={bought} onList={onList} onClose={() => setSheet(null)} />
      ) : sheet ? (
        <StepSheet step={sheet} steps={every} lists={lists} entries={entries} onClose={() => setSheet(null)} />
      ) : null}
    </>
  )
}
