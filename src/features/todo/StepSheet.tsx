import { useId, useState } from 'react'
import { useUndo } from '../../app/undo'
import { deleteStep, mergeSteps, restoreStep, setStepStatus, updateStep } from '../../db/repo'
import type { Entry, Step, StepKind, StepPriority } from '../../db/types'
import { PRIORITIES, stepLine } from '../../domain/steps'
import { SHOPPING, type TodoList } from '../../domain/todoLists'
import { Dialog } from '../../ui/Dialog'
import { Evidence } from '../insights/Evidence'
import { useWhen, type When } from './useWhen'

type Repeats = 'once' | 'week' | 'month' | 'ongoing'

/**
 * Change a to-do: its words, then a short row each for list, when (one-tap days, v0.73), moment and how often (v0.68). Stop an ongoing one, take
 * a finished one up again, merge or delete it. A one-off is ticked by its circle on the list; new ones come from the bar.
 */
export function StepSheet(props: { step: Step; steps: readonly Step[]; lists: readonly TodoList[]; entries: ReadonlyMap<string, Entry>; onClose: () => void }) {
  const { step, steps, lists, entries, onClose } = props
  const textId = useId()
  const whenId = useId()
  const kindId = useId()
  const mergeId = useId()
  const priorityId = useId()
  const listId = useId()
  const offerUndo = useUndo()
  const [text, setText] = useState(step.text)
  const [when, setWhen] = useState(step.when)
  // One choice for both: never, every week or month (a one-off that comes back), or ongoing (no day, never ticked).
  const [repeats, setRepeats] = useState<Repeats>(step.kind === 'ongoing' ? 'ongoing' : (step.repeat ?? 'once'))
  const kind: StepKind = repeats === 'ongoing' ? 'ongoing' : 'once'
  const repeat = repeats === 'week' || repeats === 'month' ? repeats : undefined
  const [priority, setPriority] = useState<StepPriority | ''>(step.priority ?? '')
  const [chosenWhen, setChosenWhen] = useState<When>({ due: step.due ?? '', someday: Boolean(step.someday) })
  const day = useWhen(chosenWhen, setChosenWhen)
  const [list, setList] = useState(step.list ?? '')
  // A grocery has no day.
  const shopping = list === SHOPPING
  const due = shopping ? '' : chosenWhen.due
  const someday = !shopping && chosenWhen.someday
  const others = steps.filter((s) => s.status === 'active' && s.id !== step.id)

  const save = async () => {
    if (text.trim() !== step.text || when.trim() !== step.when || kind !== step.kind || due !== (step.due ?? '') || someday !== Boolean(step.someday) || list !== (step.list ?? '') || repeat !== step.repeat || priority !== (step.priority ?? ''))
      await updateStep(step.id, { text: text.trim(), when: when.trim(), kind, due: due || undefined, someday: someday || undefined, list: list || undefined, repeat, priority: priority || undefined })
    onClose()
  }

  const footer = (
    <div className="footer-row">
      <button
        type="button"
        className="link danger-text"
        onClick={() => {
          void deleteStep(step.id).then(() => offerUndo('To-do deleted', () => restoreStep(step)))
          onClose()
        }}
      >
        Delete
      </button>
      <button type="button" className="primary wide" disabled={!text.trim()} onClick={() => void save()}>
        Save
      </button>
    </div>
  )

  return (
    <Dialog title="To-do" onClose={onClose} footer={footer}>
      <label className="visually-hidden" htmlFor={textId}>
        What will you do?
      </label>
      {/* It opens on its rows, the keyboard down. */}
      <input id={textId} value={text} maxLength={200} autoCapitalize="sentences" placeholder="What will you do?" onChange={(e) => setText(e.target.value)} />

      <div className="field-rows">
        <div className="field-row">
          <label htmlFor={listId}>List</label>
          <select id={listId} value={list} onChange={(e) => setList(e.target.value)}>
            <option value="">No list</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        {shopping ? null : (
          <div className="field-row when-row">
            <span aria-hidden="true">When</span>
            {day.chips}
          </div>
        )}
        {!shopping && day.dateInput ? (
          <div className="field-row">
            <label htmlFor={day.dateId}>Date</label>
            {day.dateInput}
          </div>
        ) : null}
        <div className="field-row">
          <label htmlFor={whenId}>Moment</label>
          <input id={whenId} value={when} maxLength={80} placeholder="e.g. after dinner" onChange={(e) => setWhen(e.target.value)} />
        </div>
        <div className="field-row">
          <label htmlFor={kindId}>Repeats</label>
          <select id={kindId} value={repeats} onChange={(e) => setRepeats(e.target.value as Repeats)}>
            <option value="once">Never</option>
            <option value="week">Every week</option>
            <option value="month">Every month</option>
            <option value="ongoing">Ongoing</option>
          </select>
        </div>
        <div className="field-row">
          <label htmlFor={priorityId}>Priority</label>
          <select id={priorityId} value={priority} onChange={(e) => setPriority(e.target.value as StepPriority | '')}>
            <option value="">None</option>
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        {others.length ? (
          <div className="field-row">
            <label htmlFor={mergeId}>Merge into</label>
            <select
              id={mergeId}
              value=""
              onChange={(e) => {
                if (!e.target.value) return
                void mergeSteps(e.target.value, step.id)
                onClose()
              }}
            >
              <option value="">None</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {stepLine(o)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {step.status !== 'active' || step.kind === 'ongoing' ? (
        <div className="row top-gap">
          <button
            type="button"
            onClick={() => {
              void setStepStatus(step.id, step.status !== 'active' ? 'active' : 'stopped')
              onClose()
            }}
          >
            {step.status !== 'active' ? 'Take it up again' : 'Stop doing it'}
          </button>
        </div>
      ) : null}
      {step.entryIds.some((id) => entries.has(id)) ? (
        <>
          <h3>From</h3>
          <Evidence ids={step.entryIds} entries={entries} />
        </>
      ) : null}
    </Dialog>
  )
}
