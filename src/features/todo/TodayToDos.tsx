import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { useUndo } from '../../app/undo'
import { db } from '../../db/db'
import { deleteStep, restoreStep, setStepStatus } from '../../db/repo'
import type { Entry, Step } from '../../db/types'
import { dayLabel, stepLine, todayToDos } from '../../domain/steps'
import { todoIcon } from '../../domain/todoIcon'
import { hashFor } from '../../lib/route'
import { Icon } from '../../ui/Icon'
import { SwipeRow } from '../../ui/SwipeRow'
import { StepSheet } from './StepSheet'
import { useTodoLists } from './useTodoLists'

/** How many Today shows; the rest are a tap away. */
const SHOWN = 3
/** A second tap this soon after ticking is meant for the row that was there, not the one that moved into its place. */
const TICK_REST_MS = 300

/**
 * To-dos on Today (v0.72, owner: "show them"): up to three, most urgent first, each ticked by its circle and opened by
 * its words, then a line to the To do tab. Takes the steps Today has already loaded, so nothing arrives late.
 */
export function TodayToDos({ steps, today }: { steps: readonly Step[]; today: string }) {
  const [open, setOpen] = useState<Step | null>(null)
  const offerUndo = useUndo()
  const ticked = useRef(-TICK_REST_MS)
  const all = todayToDos(steps, today, Date.now())

  const tick = async (step: Step, at: number) => {
    // The tap's own time, which a frozen clock can't hold still.
    if (at - ticked.current < TICK_REST_MS) return
    ticked.current = at
    await setStepStatus(step.id, 'done')
    offerUndo('Ticked off', () => setStepStatus(step.id, 'active'))
  }
  const remove = async (step: Step) => {
    await deleteStep(step.id)
    offerUndo('To-do deleted', () => restoreStep(step))
  }

  return (
    <>
      {all.length ? (
        <section className="today-todos" aria-label="To do">
          <ul>
            {all.slice(0, SHOWN).map((step) => (
              <li key={step.id}>
                <SwipeRow deleteLabel={`Delete ${step.text}`} onDelete={() => void remove(step)}>
                  <div className="todo-row">
                    <span className="todo-icon" aria-hidden="true">
                      {todoIcon(step.text, step.list)}
                    </span>
                    <button type="button" className="todo-words" onClick={() => setOpen(step)}>
                      <span className="todo-text">{stepLine(step)}</span>
                      {step.due ? <span className="muted small">{dayLabel(step.due, today)}</span> : null}
                    </button>
                    <button type="button" className="todo-tick" aria-label={`Tick off ${step.text}`} onClick={(e) => void tick(step, e.timeStamp)} />
                  </div>
                </SwipeRow>
              </li>
            ))}
          </ul>
          <a className="today-todos-all" href={hashFor('todo')}>
            {all.length > SHOWN ? `All ${all.length} to-dos` : 'All to-dos'}
            <Icon name="chevron-right" size={18} />
          </a>
        </section>
      ) : null}
      {open ? <OpenStep step={open} steps={steps} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

/** The To do tab's sheet, once what it shows has loaded. */
function OpenStep({ step, steps, onClose }: { step: Step; steps: readonly Step[]; onClose: () => void }) {
  const lists = useTodoLists()
  const entries = useLiveQuery(async () => new Map((await db.entries.bulkGet(step.entryIds)).filter((e): e is Entry => e !== undefined).map((e) => [e.id, e])), [step.id])
  if (!lists || !entries) return null
  return <StepSheet step={step} steps={steps} lists={lists} entries={entries} onClose={onClose} />
}
