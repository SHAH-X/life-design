import { useId, useRef, useState } from 'react'
import { useUndo } from '../../app/undo'
import { addToDos, deleteStep, restoreStep, setStepStatus } from '../../db/repo'
import type { Step } from '../../db/types'
import { dayLabel, splitToDos, stepLine, toDosForToday } from '../../domain/steps'
import { hashFor } from '../../lib/route'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { SwipeRow } from '../../ui/SwipeRow'
import { StepSheet } from '../insights/NextSteps'
import { DayField } from './DayField'

/** A second tap this soon after ticking is meant for the row that was there, not the one that moved into its place. */
const TICK_REST_MS = 300

/**
 * The to-do list on Today (v0.67, owner: capture, typed or dictated): the way to add, up to three to tick off, and the
 * whole list. Ones ticked today stay under the rest, crossed out (owner: "once i tick off the task i can't see where it
 * gone"). It is the same list as Insights → To do (next steps); ongoing ones stay there, so nothing asks to be
 * ticked daily.
 */
export function ToDos({ steps, today }: { steps: readonly Step[]; today: string }) {
  const [sheet, setSheet] = useState<'add' | Step | null>(null)
  const offerUndo = useUndo()
  const ticked = useRef(0)
  const { shown, done, total } = toDosForToday(steps, today)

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
      <button type="button" className="link todo-add" onClick={() => setSheet('add')}>
        + Something to do
      </button>
      {total || done.length ? (
        <>
          <h2 className="section-title">To do</h2>
          {shown.length || done.length ? (
            <ul className="entry-list">
              {[...shown, ...done].map((step) => {
                const finished = step.status === 'done'
                return (
                  <li key={step.id}>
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
                          {step.due && !finished ? <span className="muted small todo-day">{dayLabel(step.due, today)}</span> : null}
                        </button>
                      </div>
                    </SwipeRow>
                  </li>
                )
              })}
            </ul>
          ) : null}
          <a className="small-link" href={hashFor('insights', 'steps')}>
            {total ? `All (${total})` : 'All to-dos'}
            <Icon name="chevron-right" size={16} />
          </a>
        </>
      ) : null}

      {sheet === 'add' ? <AddSheet onClose={() => setSheet(null)} /> : null}
      {sheet && sheet !== 'add' ? <StepSheet step={sheet} steps={steps} entries={new Map()} onClose={() => setSheet(null)} /> : null}
    </section>
  )
}

/** Type or dictate, one to-do a line, and a day for them if you like. */
function AddSheet({ onClose }: { onClose: () => void }) {
  const textId = useId()
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const saving = useRef(false)
  const add = async () => {
    if (saving.current) return
    saving.current = true
    await addToDos(text, due || undefined)
    onClose()
  }
  return (
    <Dialog
      title="Something to do"
      onClose={onClose}
      footer={
        <button type="button" className="primary wide" disabled={splitToDos(text).length === 0} onClick={() => void add()}>
          Add
        </button>
      }
    >
      <label className="question-text" htmlFor={textId}>
        What needs doing? <span className="muted small">One a line</span>
      </label>
      <textarea id={textId} data-autofocus value={text} rows={4} maxLength={2000} autoCapitalize="sentences" placeholder="Dictating? Say “new line” between them." onChange={(e) => setText(e.target.value)} />
      <DayField value={due} onChange={setDue} />
    </Dialog>
  )
}
