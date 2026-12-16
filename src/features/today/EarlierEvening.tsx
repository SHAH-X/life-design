import type { Answer, Day } from '../../db/types'

/** A day's small joy and evening answer from before v0.68, when Today asked for them: kept to read, never asked now. */
export function EarlierEvening({ day, answers }: { day: Day | null; answers: readonly Answer[] }) {
  const said = answers.filter((a) => a.text.trim())
  if (!day?.smallJoy && said.length === 0) return null
  return (
    <section className="card evening" aria-label="That evening">
      {day?.smallJoy ? (
        <p>
          <span className="muted small">Small joy</span>
          <br />
          {day.smallJoy}
        </p>
      ) : null}
      {said.map((a) => (
        <p key={a.id}>
          <span className="muted small">{a.question}</span>
          <br />
          {a.text}
        </p>
      ))}
    </section>
  )
}
