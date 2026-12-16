import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { addDays } from '../../lib/dates'
import { useToday } from './useToday'

/**
 * The day a to-do is for ('' is any day): one small choice (v0.68), with the date box only when a date is wanted. The
 * two parts come apart so the add box can keep the choice in its footer and the change sheet can give each a row.
 */
export function useDayField(value: string, onChange: (due: string) => void) {
  const id = useId()
  const dateId = useId()
  const box = useRef<HTMLInputElement>(null)
  const today = useToday()
  const tomorrow = addDays(today, 1)
  const [picking, setPicking] = useState(false)
  const choice = picking ? 'date' : value === '' ? 'any' : value === today ? 'today' : value === tomorrow ? 'tomorrow' : 'date'

  const choose = (next: string) => {
    if (next === 'date') {
      // In the same tap, so the iPhone lets the new box take the focus.
      flushSync(() => setPicking(true))
      box.current?.focus()
      return
    }
    setPicking(false)
    onChange(next === 'today' ? today : next === 'tomorrow' ? tomorrow : '')
  }

  return {
    id,
    dateId,
    select: (
      <select id={id} aria-label="Day" value={choice} onChange={(e) => choose(e.target.value)}>
        <option value="any">Any day</option>
        <option value="today">Today</option>
        <option value="tomorrow">Tomorrow</option>
        <option value="date">Pick a date…</option>
      </select>
    ),
    dateInput: choice === 'date' ? <input ref={box} id={dateId} type="date" aria-label="Date" value={value} onChange={(e) => onChange(e.target.value)} /> : null,
  }
}
