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
import { useDayField } from './DayField'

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
      {sheet && sheet !== 'add' ? <StepSheet step={sheet} steps={steps} entries={new Map()} fromToday onClose={() => setSheet(null)} /> : null}
    </section>
  )
}

/**
 * One box on the keyboard (v0.68, owner: the sheet "looks confusing"): type or dictate, send with the arrow or Return,
 * and it stays open for the next one. A dictated "new line" still makes two.
 */
function AddSheet({ onClose }: { onClose: () => void }) {
  const textId = useId()
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [added, setAdded] = useState('')
  const day = useDayField(due, setDue)
  const saving = useRef(false)
  const lines = splitToDos(text)

  const add = async () => {
    if (saving.current || lines.length === 0) return
    saving.current = true
    // Emptied at once, so a second tap has nothing to send; put back if it couldn't be saved.
    setText('')
    try {
      await addToDos(text, due || undefined)
      setAdded(lines.length === 1 ? `Added: ${lines[0]}` : `Added ${lines.length} to-dos`)
    } catch {
      setText(text)
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      title="Something to do"
      onClose={onClose}
      footer={
        <div className="footer-row quick-add">
          {day.select}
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
        placeholder="What needs doing?"
        onChange={(e) => setText(e.target.value)}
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
    </Dialog>
  )
}
