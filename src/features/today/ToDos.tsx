import { useRef, useState } from 'react'
import { useUndo } from '../../app/undo'
import { deleteStep, restoreStep, setStepStatus } from '../../db/repo'
import type { Step } from '../../db/types'
import { dayLabel, stepLine, toDosForToday } from '../../domain/steps'
import { hashFor } from '../../lib/route'
import type { TodoList } from '../../domain/todoLists'
import { Icon } from '../../ui/Icon'
import { SwipeRow } from '../../ui/SwipeRow'
import { StepSheet } from '../insights/NextSteps'
import { AddSheet } from './AddSheet'
import { EditList, ListTabs } from './ListTabs'
import { useChosenList } from './useTodoLists'

/** A second tap this soon after ticking is meant for the row that was there, not the one that moved into its place. */
const TICK_REST_MS = 300

/**
 * The to-do list on Today (v0.67, owner: capture, typed or dictated): the way to add, up to three to tick off, and the
 * whole list. Lists across the top (v0.69, owner) choose what's shown; a chosen list shows all of its own. Ones ticked today stay under the rest, crossed out (owner: "once i tick off the task i can't see where it
 * gone"). It is the same list as Insights → To do (next steps); ongoing ones stay there, so nothing asks to be
 * ticked daily.
 */
export function ToDos({ steps, lists, today }: { steps: readonly Step[]; lists: readonly TodoList[]; today: string }) {
  const [sheet, setSheet] = useState<'add' | Step | null>(null)
  const offerUndo = useUndo()
  const ticked = useRef(0)
  const [chosen, choose] = useChosenList(lists)
  const { shown, done, total } = toDosForToday(steps, today, chosen?.id)

  const rested = () => {
    if (Date.now() - ticked.current < TICK_REST_MS) return false
    ticked.current = Date.now()
    return true
  }
  const tick = async (step: Step) => {
    if (!rested()) return
    await setStepStatus(step.id, 'done')
    offerUndo('Ticked off', () => restoreStep(step))
  }
  const bringBack = async (step: Step) => {
    if (rested()) await setStepStatus(step.id, 'active')
  }
  const remove = async (step: Step) => {
    await deleteStep(step.id)
    offerUndo('To-do deleted', () => restoreStep(step))
  }

  return (
    <section className="todos" aria-label="To do">
      <h2 className="section-title">To do</h2>
      <ListTabs lists={lists} chosen={chosen} onChoose={choose} />
      <ul className="todo-list">
        {[...shown, ...done].map((step) => {
          const finished = step.status === 'done'
          const meta = finished ? '' : [chosen ? '' : lists.find((l) => l.id === step.list)?.name, step.due ? dayLabel(step.due, today) : ''].filter(Boolean).join(' · ')
          return (
            <li key={step.id} className="todo-card">
              <SwipeRow deleteLabel={`Delete ${step.text}`} onDelete={() => void remove(step)}>
                <div className="todo-row">
                  <button
                    type="button"
                    className={finished ? 'todo-tick done' : 'todo-tick'}
                    aria-label={finished ? `Bring back ${step.text}` : `Tick off ${step.text}`}
                    onClick={() => void (finished ? bringBack(step) : tick(step))}
                  />
                  <button type="button" className={finished ? 'todo-words done' : 'todo-words'} onClick={() => setSheet(step)}>
                    <span className={finished ? 'muted' : undefined}>{stepLine(step)}</span>
                    {meta ? <span className="muted small todo-day">{meta}</span> : null}
                  </button>
                </div>
              </SwipeRow>
            </li>
          )
        })}
        <li>
          <button type="button" className="todo-add" onClick={() => setSheet('add')}>
            + Something to do
          </button>
        </li>
      </ul>
      {total || done.length || chosen ? (
        <div className="todo-links">
          {total || done.length ? (
            <a className="small-link" href={hashFor('today', 'todos')}>
              {total ? `See all (${total})` : 'See all'}
              <Icon name="chevron-right" size={16} />
            </a>
          ) : (
            <span />
          )}
          {chosen ? <EditList lists={lists} list={chosen} onChoose={choose} /> : null}
        </div>
      ) : null}

      {sheet === 'add' ? <AddSheet lists={lists} initialList={chosen?.id} steps={steps} onClose={() => setSheet(null)} /> : null}
      {sheet && sheet !== 'add' ? <StepSheet step={sheet} steps={steps} lists={lists} entries={new Map()} fromToday onClose={() => setSheet(null)} /> : null}
    </section>
  )
}
