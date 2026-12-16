import { useId } from 'react'
import { addDays } from '../../lib/dates'
import { useToday } from './useToday'

/** The day a to-do is for (v0.67): today, tomorrow, a picked date, or none ('' here). Tap a chosen day to take it off. */
export function DayField({ value, onChange }: { value: string; onChange: (due: string) => void }) {
  const labelId = useId()
  const dateId = useId()
  const today = useToday()
  const days = [
    { label: 'Today', key: today },
    { label: 'Tomorrow', key: addDays(today, 1) },
  ]
  return (
    <>
      <p className="question-text" id={labelId}>
        Which day? <span className="muted small">Optional</span>
      </p>
      <div className="chip-row" role="group" aria-labelledby={labelId}>
        {days.map((d) => (
          <button key={d.label} type="button" className="chip" aria-pressed={value === d.key} onClick={() => onChange(value === d.key ? '' : d.key)}>
            {d.label}
          </button>
        ))}
      </div>
      <label className="muted small" htmlFor={dateId}>
        Or pick a date
      </label>
      <input id={dateId} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </>
  )
}
