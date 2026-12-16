import { useId, useState } from 'react'
import { useUndo } from '../../app/undo'
import { addList, removeList, renameList } from '../../db/repo'
import { LIST_IDEAS, LIST_NAME_MAX, listNameProblem, SHOPPING, type TodoList } from '../../domain/todoLists'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'

interface Props {
  lists: readonly TodoList[]
  chosen: TodoList | undefined
  onChoose: (id: string | undefined) => void
}

/** The lists as words across the top (v0.69): All, each list, and + for one of your own. They wrap, never scroll. */
export function ListTabs({ lists, chosen, onChoose }: Props) {
  const [adding, setAdding] = useState(false)
  return (
    <>
      <div className="list-tabs" role="group" aria-label="Lists">
        {[undefined, ...lists].map((list) => (
          <button key={list?.id ?? ''} type="button" className="list-tab" aria-pressed={chosen?.id === list?.id} onClick={() => onChoose(list?.id)}>
            {list?.name ?? 'All'}
          </button>
        ))}
        <button type="button" className="list-tab" aria-label="New list" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      {adding ? <ListSheet list={null} lists={lists} onChoose={onChoose} onClose={() => setAdding(false)} /> : null}
    </>
  )
}

/** Under a chosen list: rename or delete it. */
export function EditList({ lists, list, onChoose }: { lists: readonly TodoList[]; list: TodoList; onChoose: Props['onChoose'] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="link small" onClick={() => setOpen(true)}>
        Edit list
      </button>
      {open ? <ListSheet list={list} lists={lists} onChoose={onChoose} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** A new list, named by typing or with one tap on an idea; or an old one renamed or deleted (its to-dos stay). */
function ListSheet({ list, lists, onChoose, onClose }: { list: TodoList | null; lists: readonly TodoList[]; onChoose: Props['onChoose']; onClose: () => void }) {
  const nameId = useId()
  const offerUndo = useUndo()
  const [name, setName] = useState(list?.name ?? '')
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const ideas = list ? [] : LIST_IDEAS.filter((idea) => !listNameProblem(idea, lists))

  const save = async (wanted: string) => {
    if (saving) return
    const found = listNameProblem(wanted, lists, list?.id)
    if (found) {
      setProblem(found)
      return
    }
    setSaving(true)
    if (list) await renameList(list.id, wanted)
    else onChoose((await addList(wanted)).id)
    onClose()
  }
  const remove = async () => {
    if (!list) return
    onClose()
    onChoose(undefined)
    const back = await removeList(list.id)
    offerUndo('List deleted. Its to-dos are kept', back)
  }

  return (
    <Dialog
      title={list ? 'Edit list' : 'New list'}
      onClose={onClose}
      footer={
        <div className="footer-row">
          {list && list.id !== SHOPPING ? (
            <button type="button" className="link danger-text" onClick={() => void remove()}>
              Delete list
            </button>
          ) : null}
          <button type="button" className="primary wide" disabled={!name.trim() || saving} onClick={() => void save(name)}>
            {list ? 'Save' : 'Create'}
          </button>
        </div>
      }
    >
      <label className="visually-hidden" htmlFor={nameId}>
        List name
      </label>
      <input
        id={nameId}
        data-autofocus={list ? undefined : true}
        value={name}
        maxLength={LIST_NAME_MAX}
        autoCapitalize="words"
        enterKeyHint="done"
        placeholder="What's this list for?"
        onChange={(e) => {
          setName(e.target.value)
          setProblem('')
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          void save(name)
        }}
      />
      {problem ? (
        <p className="small" role="alert">
          {problem}
        </p>
      ) : null}
      {ideas.length ? (
        <div className="chip-row" role="group" aria-label="Ideas">
          {ideas.map((idea) => (
            <button key={idea} type="button" className="chip" onClick={() => void save(idea)}>
              {idea}
            </button>
          ))}
        </div>
      ) : null}
    </Dialog>
  )
}
