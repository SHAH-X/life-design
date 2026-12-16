import { describe, expect, it } from 'vitest'
import { aisleOf, buildSortPackage, parseSorts, pictureOf, sortsOf, toSort } from '../../src/domain/groceries'
import { todoIcon } from '../../src/domain/todoIcon'
import { SORT_PROBLEMS, sortGroceriesWithAi } from '../../src/lib/ai'

describe('a grocery’s aisle and picture', () => {
  it('goes by the word that names the thing, the longer of two ending together', () => {
    expect(aisleOf({ name: 'Tomato soup' }, {})).toBe('Cupboard')
    expect(aisleOf({ name: 'Chocolate milk' }, {})).toBe('Dairy and eggs')
    expect(aisleOf({ name: 'Peanut butter' }, {})).toBe('Cupboard')
    expect(aisleOf({ name: 'Vanilla ice cream' }, {})).toBe('Frozen')
    expect(pictureOf({ name: 'Butter beans' }, {})).toBe('🥫')
    // A to-do still goes by what it is for.
    expect(todoIcon('Pay the water bill')).toBe('💷')
  })

  it('trusts the receipt first, then your AI, then the name, and pictures an unknown one by its aisle', () => {
    const sorts = { jaggery: { aisle: 'Cupboard', picture: '🍯' } } as const
    expect(aisleOf({ name: 'Jaggery 500g' }, sorts)).toBe('Cupboard')
    expect(pictureOf({ name: 'Jaggery' }, sorts)).toBe('🍯')
    expect(aisleOf({ name: 'Jaggery', kind: 'Snacks and sweets' }, sorts)).toBe('Snacks and sweets')
    expect(aisleOf({ name: 'Bananas', kind: 'Other' }, {})).toBe('Fruit and veg')
    expect(aisleOf({ name: 'Widget' }, {})).toBe('Other')
    expect(pictureOf({ name: 'Widget', kind: 'Household' }, {})).toBe('🧽')
  })
})

describe('sorting with your AI', () => {
  it('asks only about what the phone can’t place, once', () => {
    const names = [{ name: 'Bananas' }, { name: 'Jaggery' }, { name: 'Jaggery 1kg' }, { name: 'Widget', kind: 'Household' as const }, { name: 'Sorted thing' }]
    expect(toSort(names, { 'sorted thing': { aisle: 'Other' } })).toEqual(['Jaggery', 'Widget'])
  })

  it('sends the numbered names and nothing else', () => {
    expect(buildSortPackage(['Jaggery', 'Two\nlines']).data).toBe('1. Jaggery\n2. Two lines')
  })

  it('keeps only listed aisles and single emoji', () => {
    const reply = 'Here: {"items":[{"n":1,"aisle":"Cupboard","emoji":"🍯"},{"n":2,"aisle":"Nowhere","emoji":"🍯"},{"n":3,"aisle":"Frozen","emoji":"<b>"},{"n":9,"aisle":"Frozen"}]}'
    expect(parseSorts(reply, ['A', 'B', 'C'])).toEqual({ a: { aisle: 'Cupboard', picture: '🍯' }, c: { aisle: 'Frozen' } })
    expect(parseSorts('no', ['A'])).toBeNull()
    expect(sortsOf({ a: { aisle: 'Bad' }, b: { aisle: 'Frozen', picture: 'xx' } })).toEqual({ b: { aisle: 'Frozen' } })
  })

  it('words a slow reply for this screen', async () => {
    const slow = () => Promise.reject(new DOMException('', 'AbortError'))
    await expect(sortGroceriesWithAi({ provider: 'groq', key: 'gsk_test_abcd', model: 'm', instructions: 'i', data: 'd' }, slow)).rejects.toThrow(SORT_PROBLEMS.timeout)
  })
})
