import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { comingSaturday } from '../../domain/steps'
import { addDays } from '../../lib/dates'
import { useToday } from '../today/useToday'

/** When a to-do is for: a day ('' is none), or put aside for someday. Never both. */
export interface When {
  due: string
  someday: boolean
}

type Choice = 'today' | 'tomorrow' | 'weekend' | 'date' | 'someday'

const CHOICES: readonly { value: Choice; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'weekend', label: 'Weekend' },
  { value: 'date', label: 'Date…' },
  { value: 'someday', label: 'Someday' },
]

/**
 * One tap for a day (v0.73, after Things 3): the chosen one tapped again takes it off. The date box comes only when a
 * date is wanted, apart from the chips so the change sheet can give it a row of its own.
 */
export function useWhen({ due, someday }: When, onChange: (next: When) => void) {
  const dateId = useId()
  const box = useRef<HTMLInputElement>(null)
  const today = useToday()
  const dayFor: Partial<Record<Choice, string>> = { today, tomorrow: addDays(today, 1), weekend: comingSaturday(today) }
  // What was tapped: on a Friday, Tomorrow and Weekend are the same day, and the one tapped stays lit.
  const [tapped, setTapped] = useState<Choice | null>(null)
  const same = (c: Choice | null) => c !== null && dayFor[c] === due
  const chosen: Choice | null = someday ? 'someday' : tapped === 'date' ? 'date' : due === '' ? null : same(tapped) ? tapped : ((['today', 'tomorrow', 'weekend'] as const).find(same) ?? 'date')

  const choose = (next: Choice) => {
    if (next === chosen) {
      setTapped(null)
      onChange({ due: '', someday: false })
      return
    }
    if (next === 'date') {
      // In the same tap, so the iPhone lets the new box take the focus.
      flushSync(() => setTapped('date'))
      box.current?.focus()
      if (someday) onChange({ due: '', someday: false })
      return
    }
    setTapped(next)
    onChange(next === 'someday' ? { due: '', someday: true } : { due: dayFor[next]!, someday: false })
  }

  return {
    dateId,
    chips: (
      <div className="chip-row when-chips" role="group" aria-label="When">
        {CHOICES.map((c) => (
          // Tapping one leaves the keyboard where it was.
          <button key={c.value} type="button" className="chip" aria-pressed={chosen === c.value} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(c.value)}>
            {c.label}
          </button>
        ))}
      </div>
    ),
    dateInput:
      chosen === 'date' ? <input ref={box} id={dateId} type="date" aria-label="Date" value={due} onChange={(e) => onChange({ due: e.target.value, someday: false })} /> : null,
  }
}
