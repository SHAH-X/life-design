import { useLiveQuery } from 'dexie-react-hooks'
import { hashFor } from '../../lib/route'
import { toDoCount } from '../../domain/steps'
import { useEffect, useState } from 'react'
import { Notices, useExportNudge, useMoneyNotice } from '../../app/Notices'
import { isBackAfterBreak } from '../../app/welcome'
import { db } from '../../db/db'
import { loadSuggestions, NO_SUGGESTIONS } from '../../db/repo'
import type { Entry } from '../../db/types'
import { addDays, dayHeading, dayMonthLong, PART_ORDER } from '../../lib/dates'
import { Loading } from '../../ui/Loading'
import { SwipeRow } from '../../ui/SwipeRow'
import { useEntryTitle } from '../areas/AreasProvider'
import { EntryRow } from './EntryRow'
import { EntrySheet, type EntrySheetState } from './EntrySheet'
import { usePurposeSettings } from './usePurpose'
import { EarlierEvening } from './EarlierEvening'
import { Questions } from './Questions'
import { useDeleteEntry } from './useDeleteEntry'
import { useOwnWords } from './useOwnWords'
import { Provoker } from './Provoker'
import { useProvoker } from './useProvoker'
import { useToday } from './useToday'
import { Icon } from '../../ui/Icon'

const byTimeOfDay = (a: Entry, b: Entry) => PART_ORDER[a.part] - PART_ORDER[b.part] || a.createdAt - b.createdAt

export function TodayScreen() {
  const entryTitle = useEntryTitle()
  const today = useToday()
  const [date, setDate] = useState(today)
  // Writing (the box), or an entry you tapped (an unfinished one carries on where it was left).
  const [sheet, setSheet] = useState<EntrySheetState>(null)
  const remove = useDeleteEntry()

  // After midnight, jump to the new day.
  useEffect(() => setDate(today), [today])

  const entries = useLiveQuery(() => db.entries.where('date').equals(date).toArray(), [date])
  const day = useLiveQuery(() => db.days.get(date).then((d) => d ?? null), [date])
  const lastEntryDate = useLiveQuery(() => db.entries.where('date').below(today).last().then((e) => e?.date ?? null), [today])
  const nudge = useExportNudge()
  // Known before Today draws, so its quiet line never arrives late and pushes the box down (CLAUDE.md: nothing moves under the finger).
  const money = useMoneyNotice()
  const purpose = usePurposeSettings()
  const answers = useLiveQuery(() => db.answers.where('date').equals(date).toArray(), [date])
  const own = useOwnWords()
  const suggestions = useLiveQuery(() => loadSuggestions(), [], NO_SUGGESTIONS)
  const provoker = useProvoker(today)
  const steps = useLiveQuery(() => db.steps.toArray(), [])
  const isToday = date === today

  // Render only once everything has loaded, so nothing jumps under your finger.
  if (
    entries === undefined ||
    day === undefined ||
    nudge === undefined ||
    money === undefined ||
    purpose === undefined ||
    answers === undefined ||
    own === undefined ||
    lastEntryDate === undefined ||
    provoker === undefined ||
    steps === undefined
  ) {
    return <Loading />
  }
  const sorted = [...entries].sort(byTimeOfDay)
  const toDos = toDoCount(steps, today)
  // After a few days away: no counts or streaks, just a way back in.
  const welcomeBack = isToday && sorted.length === 0 && isBackAfterBreak(lastEntryDate, today)

  return (
    <>
      <Notices nudge={nudge} money={money} />

      <header className="day-header">
        <div className="day-title">
          <h1>{dayHeading(date, today)}</h1>
          <p className="muted">{dayMonthLong(date)}</p>
        </div>
        <div className="day-nav">
          <button type="button" className="icon-button" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
            <Icon name="chevron-left" />
          </button>
          <button type="button" className="icon-button" aria-label="Next day" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}>
            <Icon name="chevron-right" />
          </button>
        </div>
      </header>
      {!isToday ? (
        <p className="center">
          <button type="button" className="link" onClick={() => setDate(today)}>
            Back to today
          </button>
        </p>
      ) : null}

      <section aria-label="Your writing">
        {welcomeBack ? <p className="empty">Welcome back. Missed days don't matter.</p> : null}
        {/* The provoker (v0.16): at most one question a day from your own writing, today only. */}
        {isToday ? <Provoker key={today} today={today} data={provoker} onAnswer={(ask) => setSheet({ kind: 'free', date, ask })} /> : null}
        {/* One way in (v0.15, owner: "If I have to think about where a thought belongs, I won't record it"): no title,
            no category, no questions. It comes first, always in the same place: a long day never pushes it out of sight. */}
        <button type="button" className="capture-box" onClick={() => setSheet({ kind: 'free', date })}>
          <span className="capture-copy">
            <span className="capture-prompt">What's on your mind?</span>
            <span className="capture-hint">A thought, a worry, a plan…</span>
          </span>
          <span className="capture-mark" aria-hidden="true"><Icon name="pen" size={20} /></span>
        </button>
        {/* One line to the list, which has its own tab (v0.70, owner). */}
        {isToday && toDos ? (
          <a className="todo-link" href={hashFor('todo')}>
            {toDos} to do
            <Icon name="chevron-right" size={16} />
          </a>
        ) : null}
        {sorted.length === 0 ? null : (
          <ul className="entry-list">
            {sorted.map((entry) => (
              <li key={entry.id}>
                <SwipeRow deleteLabel={`Delete ${entryTitle(entry)}`} onDelete={() => void remove(entry)}>
                  <EntryRow entry={entry} onOpen={() => setSheet({ kind: 'open', entry })} />
                </SwipeRow>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Questions purpose={purpose.primary} goal={purpose.goal} onAnswer={(ask) => setSheet({ kind: 'free', date, ask })} />
      <EarlierEvening day={day} answers={answers} />

      <EntrySheet state={sheet} onChange={setSheet} suggestions={suggestions} own={own} purpose={purpose} />
    </>
  )
}
