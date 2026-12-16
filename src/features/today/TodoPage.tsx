import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import type { Entry } from '../../db/types'
import { hashFor } from '../../lib/route'
import { Loading } from '../../ui/Loading'
import { NextStepsPage } from '../insights/NextSteps'

/** The whole list, opened from Today, so going back returns there (v0.69, owner: it left them in Insights). */
export function TodoPage() {
  const data = useLiveQuery(async () => {
    const steps = await db.steps.toArray()
    const entries = await db.entries.bulkGet([...new Set(steps.flatMap((s) => s.entryIds))])
    return { steps, byId: new Map(entries.filter((e): e is Entry => e !== undefined).map((e) => [e.id, e])) }
  }, [])
  if (!data) return <Loading />
  return <NextStepsPage steps={data.steps} entries={data.byId} back={{ href: hashFor('today'), label: 'Today' }} />
}
