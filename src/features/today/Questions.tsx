import { useState } from 'react'
import type { Purpose, ReplyTo } from '../../db/types'
import { PURPOSES, type Theme, THEMES, questionsFor } from '../../prompts/bank'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'

interface Props {
  /** The purpose chosen in More → Your purpose: its theme is the one shown first. */
  purpose: Purpose
  goal: string
  onAnswer: (question: ReplyTo) => void
}

/**
 * Ready-made questions by theme (v0.68, owner: "a place where i can click and see list of questions to think about
 * based on the theme"), in place of the evening card: one row on Today, nothing asked until it's tapped.
 */
export function Questions({ purpose, goal, onAnswer }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="questions-open" onClick={() => setOpen(true)}>
        <span>Questions to think about</span>
        <Icon name="chevron-right" size={18} />
      </button>
      {open ? (
        <QuestionSheet
          first={THEMES.find((t) => t === purpose) ?? 'know'}
          goal={goal}
          onClose={() => setOpen(false)}
          onAnswer={(question) => {
            setOpen(false)
            onAnswer(question)
          }}
        />
      ) : null}
    </>
  )
}

function QuestionSheet({ first, goal, onClose, onAnswer }: { first: Theme; goal: string; onClose: () => void; onAnswer: (question: ReplyTo) => void }) {
  const [theme, setTheme] = useState<Theme>(first)
  return (
    <Dialog title="Questions to think about" onClose={onClose}>
      <div className="chip-row" role="group" aria-label="Theme">
        {THEMES.map((t) => (
          <button key={t} type="button" className="chip" aria-pressed={theme === t} onClick={() => setTheme(t)}>
            {PURPOSES[t].label}
          </button>
        ))}
      </div>
      <ul className="entry-list question-list">
        {questionsFor(theme, goal).map((q) => (
          <li key={q.id}>
            <button type="button" className="entry-row" onClick={() => onAnswer(q)}>
              {q.question}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
