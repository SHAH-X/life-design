// Lists for to-dos (v0.69, owner: separate work, health, shopping, and lists of their own). A list is a name; a to-do
// keeps its list's id. Kept in a setting, so a backup has them. No colours, sharing, alerts or calendar (owner:
// Apple Reminders is confusing "because of cloud and calendar integration").

export interface TodoList {
  id: string
  name: string
}

export const TODO_LISTS_SETTING = 'todoLists'

/** The list the suggestions of what you buy belong to: it can be renamed, not deleted. */
export const SHOPPING = 'shopping'

export const DEFAULT_LISTS: readonly TodoList[] = [
  { id: SHOPPING, name: 'Shopping' },
  { id: 'work', name: 'Work' },
  { id: 'health', name: 'Health' },
]

/** Offered when you make a list: one tap instead of typing. */
export const LIST_IDEAS = ['Home', 'Money', 'Admin', 'Travel', 'Reading']

export const LIST_NAME_MAX = 30

/** The lists a stored setting says: the three to start with until you change them, and always the shopping one. */
export function listsOf(value: unknown): TodoList[] {
  if (!Array.isArray(value)) return [...DEFAULT_LISTS]
  const seen = new Set<string>()
  const lists = value.flatMap((x): TodoList[] => {
    const { id, name } = (x ?? {}) as Partial<TodoList>
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim() || seen.has(id)) return []
    seen.add(id)
    return [{ id, name: name.trim() }]
  })
  return seen.has(SHOPPING) ? lists : [DEFAULT_LISTS[0]!, ...lists]
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Why a name can't be used, or null. `except` is the list being renamed. */
export function listNameProblem(name: string, lists: readonly TodoList[], except?: string): string | null {
  const wanted = name.trim()
  if (!wanted) return 'Give the list a name.'
  if (same(wanted, 'All') || same(wanted, 'No list')) return `“${wanted}” is already used here. Try another name.`
  const taken = lists.find((l) => l.id !== except && same(l.name, wanted))
  return taken ? `You already have a list called ${taken.name}.` : null
}
