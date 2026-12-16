import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../../db/db'
import { listsOf, TODO_LISTS_SETTING, type TodoList } from '../../domain/todoLists'

/** Your lists, or undefined while they load. */
export function useTodoLists(): TodoList[] | undefined {
  return useLiveQuery(async () => listsOf((await db.settings.get(TODO_LISTS_SETTING))?.value), [])
}

const KEY = 'todoList'

/** The list you're looking at (undefined is All), remembered on this phone: Today and the whole list share it. */
export function useChosenList(lists: readonly TodoList[]): [TodoList | undefined, (id: string | undefined) => void] {
  const [chosen, setChosen] = useState(() => localStorage.getItem(KEY) ?? '')
  const choose = (id: string | undefined) => {
    setChosen(id ?? '')
    if (id) localStorage.setItem(KEY, id)
    else localStorage.removeItem(KEY)
  }
  return [lists.find((l) => l.id === chosen), choose]
}
