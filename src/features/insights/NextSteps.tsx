import { useId } from 'react'
import type { Step, StepKind } from '../../db/types'
import { stepLine } from '../../domain/steps'
import { SHOPPING } from '../../domain/todoLists'
import { hashFor } from '../../lib/route'
import { Icon } from '../../ui/Icon'

// Next steps you can manage (v0.11). The whole list is the To do tab (features/todo, v0.70); Insights keeps a card.
// See src/domain/steps.ts for why they work this way.

export const KIND_LABELS: Record<StepKind, string> = { once: 'Once', ongoing: 'Ongoing' }

const byRecent = (a: Step, b: Step) => b.updatedAt - a.updatedAt

/** On Insights' first page: what you're working on, up to three, and the way to the whole list. */
export function NextStepsCard({ steps }: { steps: readonly Step[] }) {
  const headingId = useId()
  // What to buy stays on its own list: it would fill this card (v0.69). Someday ones aren't being worked on.
  const working = steps.filter((s) => s.status === 'active' && s.list !== SHOPPING && !s.someday).sort(byRecent)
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
      <a className="small-link" href={hashFor('todo')}>
        All to-dos<Icon name="chevron-right" size={16} />
      </a>
    </section>
  )
}
