import { useId, useState } from 'react'
import { useUndo } from '../../app/undo'
import { addStep, deleteStep, mergeSteps, restoreStep, setStepStatus, updateStep } from '../../db/repo'
import type { Entry, Step, StepKind } from '../../db/types'
import { SHOPPING, type TodoList } from '../../domain/todoLists'
import { AddSheet } from '../today/AddSheet'
import { EditList, ListTabs } from '../today/ListTabs'
import { useChosenList, useTodoLists } from '../today/useTodoLists'
import { Loading } from '../../ui/Loading'
import { dayLabel, findLookAlike, isStale, lookAlikePairs, stepLine } from '../../domain/steps'
import { shortDate } from '../../lib/dates'
import { hashFor } from '../../lib/route'
import { Dialog } from '../../ui/Dialog'
import { revealOnMount } from '../../ui/keepInView'
import { SwipeRow } from '../../ui/SwipeRow'
import { useEntryTitle } from '../areas/AreasProvider'
import { Evidence } from './Evidence'
import { Icon } from '../../ui/Icon'
import { useDayField } from '../today/DayField'
import { useToday } from '../today/useToday'
import { BackLink } from '../../ui/BackLink'

// Next steps you can manage (v0.11, owner: "a separate section … where I can see and manage them"), shown as "To do"
// since v0.67, when Today got a to-do list of its own (ToDos.tsx). See src/domain/steps.ts for why they work this way.

export const KIND_LABELS: Record<StepKind, string> = { once: 'Once', ongoing: 'Ongoing' }

const byRecent = (a: Step, b: Step) => b.updatedAt - a.updatedAt

/** On Insights' first page: what you're working on, up to three, and the way to the whole list. */
export function NextStepsCard({ steps }: { steps: readonly Step[] }) {
  const headingId = useId()
  // What to buy stays on its own list: it would fill this card (v0.69).
  const working = steps.filter((s) => s.status === 'active' && s.list !== SHOPPING).sort(byRecent)
  return (
    <section className="card week-card" aria-labelledby={headingId}>
      <h3 id={headingId}>To do</h3>
      {working.length ? (
        <ul className="plain-list compact">
          {working.slice(0, 3).map((s) => (
            <li key={s.id}>
              {stepLine(s)} <span className="muted small">· {KIND_LABELS[s.kind]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">What you decide to do after an entry lands here.</p>
      )}
      <a className="small-link" href={hashFor('insights', 'steps')}>
        All to-dos<Icon name="chevron-right" size={16} />
      </a>
    </section>
  )
}

/** One step in a list: its words (cue first), how often, and where it came from. */
function StepRow({ step, list, entries, onOpen }: { step: Step; list: string | undefined; entries: ReadonlyMap<string, Entry>; onOpen: () => void }) {
  const entryTitle = useEntryTitle()
  const today = useToday()
  const from = step.entryIds.map((id) => entries.get(id)).find((e): e is Entry => e !== undefined)
  const finished = step.status !== 'active' && step.finishedAt !== null
  const meta = finished
    ? `${step.status === 'done' ? 'Done' : 'Stopped'} ${shortDate(step.finishedAt ?? 0)}`
    : `${list ? `${list} · ` : ''}${step.due ? `${dayLabel(step.due, today)} · ` : ''}${KIND_LABELS[step.kind]}${from ? ` · from ${entryTitle(from)}` : step.entryIds.length === 0 ? ' · added by you' : ''}`
  return (
    <button type="button" className="entry-row step-row" onClick={onOpen}>
      <span className="entry-text">
        <span className="entry-activity">{stepLine(step)}</span>
        <span className="entry-feelings">{meta}</span>
      </span>
    </button>
  )
}

/**
 * The whole list, from Today or from Insights (`back` says which, v0.69): working on, not touched lately, and finished
 * (collapsed), all lists or one. Add one by hand, open one to change it, swipe to delete (with Undo), and merge two that
 * say the same.
 */
export function NextStepsPage({ steps: every, entries, back }: { steps: readonly Step[]; entries: ReadonlyMap<string, Entry>; back: { href: string; label: string } }) {
  const lists = useTodoLists()
  const [chosen, choose] = useChosenList(lists ?? [])
  const [editing, setEditing] = useState<Step | 'new' | null>(null)
  const offerUndo = useUndo()
  const now = Date.now()
  if (!lists) return <Loading />
  const steps = chosen ? every.filter((s) => s.list === chosen.id) : every
  const working = steps.filter((s) => s.status === 'active').sort(byRecent)
  const fresh = working.filter((s) => !isStale(s, now))
  const stale = working.filter((s) => isStale(s, now))
  const finished = steps.filter((s) => s.status !== 'active').sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
  const pairs = lookAlikePairs(working)

  const remove = async (step: Step) => {
    await deleteStep(step.id)
    offerUndo('To-do deleted', () => restoreStep(step))
  }
  const row = (step: Step) => (
    <li key={step.id}>
      <SwipeRow deleteLabel={`Delete ${step.text}`} onDelete={() => void remove(step)}>
        <StepRow step={step} list={chosen ? undefined : lists.find((l) => l.id === step.list)?.name} entries={entries} onOpen={() => setEditing(step)} />
      </SwipeRow>
    </li>
  )

  return (
    <>
      <BackLink href={back.href}>{back.label}</BackLink>
      <h1>To do</h1>
      <ListTabs lists={lists} chosen={chosen} onChoose={choose} />
      <button type="button" className="primary wide" onClick={() => setEditing('new')}>
        + Add a to-do
      </button>

      {pairs.length ? (
        <section className="card top-gap" aria-label="These look alike">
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

      <h2 className="section-title">Working on</h2>
      {fresh.length ? (
        <ul className="entry-list">{fresh.map(row)}</ul>
      ) : (
        <p className="muted">{chosen ? `Nothing on ${chosen.name} yet.` : "Nothing yet. After an entry, “Anything you'd like to do with this?” keeps one here."}</p>
      )}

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

      {finished.length ? (
        <details className="card finished-steps top-gap">
          <summary>Finished ({finished.length})</summary>
          <ul className="entry-list">{finished.map(row)}</ul>
        </details>
      ) : null}

      {chosen ? (
        <p>
          <EditList lists={lists} list={chosen} onChoose={choose} />
        </p>
      ) : null}

      {/* Shopping gets the quick box, with what you buy often; the rest get the whole form. */}
      {editing === 'new' && chosen?.id === SHOPPING ? (
        <AddSheet lists={lists} initialList={chosen.id} steps={every} onClose={() => setEditing(null)} />
      ) : editing ? (
        <StepSheet step={editing === 'new' ? null : editing} steps={every} lists={lists} defaultList={chosen?.id} entries={entries} onClose={() => setEditing(null)} />
      ) : null}
    </>
  )
}

/**
 * Add a step by hand, or change one: its words, then a short row each for day, when and how often (v0.68). Finish,
 * take it up again, merge or delete it. From Today there is no "I did it": the circle on the list does that.
 */
export function StepSheet(props: { step: Step | null; steps: readonly Step[]; lists: readonly TodoList[]; defaultList?: string; entries: ReadonlyMap<string, Entry>; fromToday?: boolean; onClose: () => void }) {
  const { step, steps, lists, defaultList, entries, fromToday = false, onClose } = props
  const textId = useId()
  const whenId = useId()
  const kindId = useId()
  const mergeId = useId()
  const listId = useId()
  const offerUndo = useUndo()
  const [text, setText] = useState(step?.text ?? '')
  const [when, setWhen] = useState(step?.when ?? '')
  const [kind, setKind] = useState<StepKind>(step?.kind ?? 'once')
  const [same, setSame] = useState<Step | null>(null)
  const [due, setDue] = useState(step?.due ?? '')
  const day = useDayField(due, setDue)
  const [list, setList] = useState(step ? (step.list ?? '') : (defaultList ?? ''))
  const others = steps.filter((s) => s.status === 'active' && s.id !== step?.id)

  const keepNew = async () => {
    const found = same === null ? findLookAlike(text, steps) : undefined
    if (found) {
      setSame(found)
      return
    }
    await addStep({ text, when, kind, due, list })
    onClose()
  }
  const save = async () => {
    if (step && (text.trim() !== step.text || when.trim() !== step.when || kind !== step.kind || due !== (step.due ?? '') || list !== (step.list ?? '')))
      await updateStep(step.id, { text: text.trim(), when: when.trim(), kind, due: due || undefined, list: list || undefined })
    onClose()
  }

  const footer = (
    <div className="footer-row">
      {step ? (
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
      ) : null}
      <button type="button" className="primary wide" disabled={!text.trim()} onClick={() => void (step ? save() : keepNew())}>
        {step ? 'Save' : 'Keep'}
      </button>
    </div>
  )

  return (
    <Dialog title={step ? 'To-do' : 'New to-do'} onClose={onClose} footer={footer}>
      <label className="visually-hidden" htmlFor={textId}>
        What will you do?
      </label>
      {/* A new one starts in its box; an old one opens on its rows, the keyboard down. */}
      <input id={textId} data-autofocus={step ? undefined : true} value={text} maxLength={200} autoCapitalize="sentences" placeholder="What will you do?" onChange={(e) => setText(e.target.value)} />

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
        <div className="field-row">
          <label htmlFor={day.id}>Day</label>
          {day.select}
        </div>
        {day.dateInput ? (
          <div className="field-row">
            <label htmlFor={day.dateId}>Date</label>
            {day.dateInput}
          </div>
        ) : null}
        <div className="field-row">
          <label htmlFor={whenId}>When</label>
          <input id={whenId} value={when} maxLength={80} placeholder="e.g. after dinner" onChange={(e) => setWhen(e.target.value)} />
        </div>
        <div className="field-row">
          <label htmlFor={kindId}>Repeats</label>
          <select id={kindId} value={kind} onChange={(e) => setKind(e.target.value as StepKind)}>
            {(['once', 'ongoing'] as const).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        {step && others.length ? (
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

      {same ? (
        <div className="same-as" ref={revealOnMount}>
          <p>Same as “{stepLine(same)}”?</p>
          <div className="row">
            <button
              type="button"
              onClick={() => {
                void setStepStatus(same.id, 'active')
                if (due) void updateStep(same.id, { due })
                onClose()
              }}
            >
              Same
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                void addStep({ text, when, kind, due, list }).then(onClose)
              }}
            >
              Different
            </button>
          </div>
        </div>
      ) : null}

      {step && !fromToday ? (
        <div className="row top-gap">
          <button
            type="button"
            onClick={() => {
              void setStepStatus(step.id, step.status !== 'active' ? 'active' : step.kind === 'once' ? 'done' : 'stopped')
              onClose()
            }}
          >
            {step.status !== 'active' ? 'Take it up again' : step.kind === 'once' ? 'I did it' : 'Stop doing it'}
          </button>
        </div>
      ) : null}
      {step && step.entryIds.some((id) => entries.has(id)) ? (
        <>
          <h3>From</h3>
          <Evidence ids={step.entryIds} entries={entries} />
        </>
      ) : null}
    </Dialog>
  )
}
