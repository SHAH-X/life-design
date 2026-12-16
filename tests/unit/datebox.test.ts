import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// iOS draws a native date box at its own width, past the right edge of a sheet; desktop WebKit doesn't, so no
// browser test here can see it. The rule that stops it must stay (v0.68).
const css = readFileSync('src/styles.css', 'utf8')

describe('date boxes on the iPhone', () => {
  it('drop the native look, so they keep the width of the sheet', () => {
    const rule = /\ninput\[type='date'\] \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toMatch(/-webkit-appearance: none;/)
    expect(rule).toMatch(/min-width: 0;/)
    expect(rule).toMatch(/max-width: 100%;/)
  })
})
