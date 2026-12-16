import { useState } from 'react'
import { changeSetting } from '../../db/repo'
import { buildSortPackage, GROCERY_SORTS_SETTING, parseSorts, sortsOf } from '../../domain/groceries'
import { AiError, PROVIDERS, SORT_PROBLEMS, sortGroceriesWithAi } from '../../lib/ai'
import { hashFor } from '../../lib/route'
import { useAiSettings } from '../more/useAiSettings'

/** For the groceries the phone can't place (v0.71, owner): their names, and nothing else, to your AI on a tap. */
export function SortWithAi({ names }: { names: readonly string[] }) {
  const ai = useAiSettings()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!ai || names.length === 0) return null
  const what = names.length === 1 ? '1 item' : `${names.length} items`
  if (!ai.key || !ai.model) {
    return (
      <p className="muted small">
        {what} the phone can't place. <a href={hashFor('more', 'ai')}>Set up AI</a> to sort them.
      </p>
    )
  }
  const pack = buildSortPackage(names)
  const sort = async () => {
    if (busy || !ai.key || !ai.model) return
    setBusy(true)
    setProblem(null)
    try {
      const reply = await sortGroceriesWithAi({ provider: ai.provider, key: ai.key, model: ai.model, ...pack })
      const found = parseSorts(reply, names)
      if (!found) throw new AiError('other', SORT_PROBLEMS.other)
      await changeSetting(GROCERY_SORTS_SETTING, (row) => ({ ...sortsOf(row?.value), ...found }))
    } catch (error) {
      setProblem(error instanceof AiError ? error.message : SORT_PROBLEMS.other)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="sort-ai" aria-label="Sort with AI">
      <button type="button" className="wide" disabled={busy} onClick={() => void sort()}>
        {busy ? 'Sorting…' : `Sort ${what} with AI`}
      </button>
      <p className="muted small">Sends their names to {PROVIDERS[ai.provider].label} when you tap.</p>
      <details className="evidence">
        <summary>See what's sent</summary>
        <pre className="sent-preview">{`${pack.instructions}\n\n${pack.data}`}</pre>
      </details>
      {problem ? (
        <p className="error small" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  )
}
