import { describe, expect, it } from 'vitest'
import { PURPOSES, THEMES, questionsFor } from '../../src/prompts/bank'

describe('questions to think about', () => {
  it('has five short questions under each theme, each with its own id', () => {
    const all = THEMES.flatMap((t) => questionsFor(t, 'run a half marathon'))
    expect(THEMES.map((t) => PURPOSES[t].label)).toEqual(['Know myself', 'Feel calmer', 'Grow', 'Reach a goal', 'Learn', 'Joy'])
    expect(all).toHaveLength(30)
    expect(new Set(all.map((q) => q.id)).size).toBe(30)
    expect(all.every((q) => q.id.startsWith('theme:') && q.question.endsWith('?') && !q.question.includes('{goal}'))).toBe(true)
  })

  it('names your goal in the goal questions, or says "your goal" until you set one', () => {
    expect(questionsFor('goal', 'Run a half marathon')[1]!.question).toContain('run a half marathon')
    expect(questionsFor('goal', '  ')[1]!.question).toContain('your goal')
  })
})
