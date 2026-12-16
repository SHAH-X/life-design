import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { openDb } from '../../src/db/db'

describe('database upgrade', () => {
  it('keeps everything from a Phase 1 phone and adds the newer tables', async () => {
    const name = `upgrade-${crypto.randomUUID()}`

    // A phone still running Phase 1 (schema version 1, no reviews table).
    const phase1 = new Dexie(name)
    phase1.version(1).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
    })
    await phase1.table('entries').put({ id: 'kept', date: '2026-10-20', activity: 'Choir rehearsal', updatedAt: 1, createdAt: 1 })
    await phase1.table('days').put({ date: '2026-10-20', smallJoy: 'Fresh bread', createdAt: 1, updatedAt: 1 })
    phase1.close()

    // The new app version opens the same database.
    const upgraded = openDb(name)
    expect(await upgraded.entries.get('kept')).toMatchObject({ activity: 'Choir rehearsal' })
    expect(await upgraded.days.get('2026-10-20')).toMatchObject({ smallJoy: 'Fresh bread' })
    expect(await upgraded.reviews.count()).toBe(0)
    expect(upgraded.verno).toBe(19)
    await upgraded.delete()
  })

  it('keeps everything from a Phase 2 phone, adds evening answers and gives old reviews an empty "why"', async () => {
    const name = `upgrade-${crypto.randomUUID()}`

    // A phone still running Phase 2 (schema version 2: reviews, no evening answers).
    const phase2 = new Dexie(name)
    phase2.version(1).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
    })
    phase2.version(2).stores({ reviews: 'id, periodEnd, updatedAt' })
    const note = { entryId: null, activities: '', environments: 'Home', interactions: '', objects: '', users: '' }
    await phase2.table('reviews').put({
      id: 'r1',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      balance: { health: 6, work: 5, play: 3, love: 8 },
      best: note,
      worst: { ...note, environments: '' },
      reflection: 'Mornings matter',
      takeaway: 'Protect mornings',
      completedAt: 5,
      createdAt: 1,
      updatedAt: 7,
    })
    await phase2.table('entries').put({ id: 'kept', date: '2026-10-20', activity: 'Choir rehearsal', updatedAt: 1, createdAt: 1 })
    phase2.close()

    const upgraded = openDb(name)
    const review = await upgraded.reviews.get('r1')
    expect(review?.best).toMatchObject({ environments: 'Home', why: '' })
    expect(review?.worst.why).toBe('')
    expect(review?.takeaway).toBe('Protect mornings')
    expect(review?.updatedAt).toBe(7) // an upgrade is not an edit
    expect(await upgraded.entries.get('kept')).toMatchObject({ activity: 'Choir rehearsal' })
    expect(await upgraded.answers.count()).toBe(0)
    expect(upgraded.verno).toBe(19)
    await upgraded.delete()
  })

  it('gives entries and reviews from a Phase 2.5 phone empty feeling words and balance picks, changing nothing else', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const phase25 = new Dexie(name)
    phase25.version(1).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
    })
    phase25.version(2).stores({ reviews: 'id, periodEnd, updatedAt' })
    phase25.version(3).stores({ answers: 'id, date, updatedAt' })
    await phase25.table('entries').put({ id: 'e1', date: '2026-10-20', activity: 'Choir rehearsal', energy: 2, engagement: 5, flow: true, updatedAt: 9, createdAt: 1 })
    const note = { entryId: null, activities: '', environments: '', interactions: '', objects: '', users: '', why: '' }
    await phase25.table('reviews').put({
      id: 'r1',
      periodStart: '2026-10-12',
      periodEnd: '2026-10-18',
      balance: { health: 6, work: 5, play: 3, love: 8 },
      best: note,
      worst: note,
      reflection: '',
      takeaway: 'Protect mornings',
      completedAt: 5,
      createdAt: 1,
      updatedAt: 7,
    })
    phase25.close()

    const upgraded = openDb(name)
    expect(await upgraded.entries.get('e1')).toMatchObject({ during: [], after: [], energy: 2, engagement: 5, flow: true, updatedAt: 9 })
    expect(await upgraded.reviews.get('r1')).toMatchObject({
      alive: null,
      neglected: null,
      balanceWhy: '',
      balance: { play: 3 },
      updatedAt: 7,
    })
    expect(upgraded.verno).toBe(19)
    await upgraded.delete()
  })

  it('gives Odyssey Plans from a Phase 2.6 phone their new fields, and adds plan versions and Workview & Lifeview', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const phase26 = new Dexie(name)
    phase26.version(1).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
    })
    phase26.version(2).stores({ reviews: 'id, periodEnd, updatedAt' })
    phase26.version(3).stores({ answers: 'id, date, updatedAt' })
    phase26.version(4).stores({})
    await phase26.table('odysseyPlans').bulkPut([
      {
        id: 'plan-1',
        slot: 1,
        title: 'Open a small bakery',
        description: 'Early mornings',
        years: [[], [], [], [], []],
        questions: ['Would I enjoy early starts?'],
        gauges: { resources: 6, likability: 8, confidence: 5, coherence: 7 },
        notes: '',
        createdAt: 1,
        updatedAt: 1,
      },
    ])
    phase26.close()

    const upgraded = openDb(name)
    expect(await upgraded.odysseyPlans.get('plan-1')).toMatchObject({
      title: 'Open a small bakery',
      feelings: [],
      needs: [],
      needsNote: '',
      fit: '',
      writtenAt: 1, // it has content, so it opens as a written plan, not the guided flow
      gauges: { likability: 8 }, // kept, never shown
      updatedAt: 1,
    })
    expect(await upgraded.planVersions.count()).toBe(0)
    expect(await upgraded.views.count()).toBe(0)
    expect(upgraded.verno).toBe(19)
    await upgraded.delete()
  })

  it('gives entries from a Phase 3a phone the purpose-journaling fields, changing nothing else', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const phase3a = new Dexie(name)
    phase3a.version(1).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
    })
    phase3a.version(2).stores({ reviews: 'id, periodEnd, updatedAt' })
    phase3a.version(3).stores({ answers: 'id, date, updatedAt' })
    phase3a.version(4).stores({})
    phase3a.version(5).stores({ planVersions: 'id, planId, savedAt, updatedAt', views: 'id, updatedAt' })
    const old = {
      id: 'e1',
      date: '2026-10-20',
      part: 'evening',
      activity: 'Team meeting',
      engagement: 2,
      energy: -1,
      flow: false,
      where: ['Office'],
      people: ['Alex'],
      objects: [],
      during: ['Distracted'],
      after: ['Tired'],
      note: 'Went in circles',
      source: 'evening',
      createdAt: 5,
      updatedAt: 9,
    }
    await phase3a.table('entries').put(old)
    phase3a.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('e1')).toEqual({
      ...old,
      kind: 'activity',
      purpose: null,
      energyEffect: null,
      duration: null,
      reflections: [],
      intention: null,
      take: '',
      insightHidden: false,
      status: 'done',
      skipped: [],
      replyTo: null,
      photos: [],
    })
    expect(await upgraded.weeks.count()).toBe(0)
    await upgraded.delete()
  })
  it('moves next steps kept on entries (v0.8–v0.10) into their own list, leaving "Remember this" and everything else as it was', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v6 = new Dexie(name)
    v6.version(1).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
    })
    v6.version(2).stores({ reviews: 'id, periodEnd, updatedAt' })
    v6.version(3).stores({ answers: 'id, date, updatedAt' })
    v6.version(4).stores({})
    v6.version(5).stores({ planVersions: 'id, planId, savedAt, updatedAt', views: 'id, updatedAt' })
    v6.version(6).stores({ weeks: 'id, updatedAt' })
    const base = {
      date: '2026-10-20',
      part: 'afternoon',
      engagement: 2,
      energy: -2,
      flow: false,
      where: [],
      people: [],
      objects: [],
      during: [],
      after: [],
      note: '',
      source: 'evening',
      createdAt: 5,
      updatedAt: 9,
      kind: 'activity',
      purpose: 'know',
      energyEffect: 'used',
      duration: null,
      reflections: [],
      take: '',
      insightHidden: false,
      status: 'done',
      skipped: [],
    }
    const meeting = { ...base, id: 'e1', activity: 'Team meeting', intention: { kind: 'differently', text: 'Ask for an agenda first', status: 'open', updatedAt: 12 } }
    const walk = { ...base, id: 'e2', activity: 'Evening walk', intention: { kind: 'remember', text: 'Small steps beat big plans', status: 'open', updatedAt: 13 } }
    const plain = { ...base, id: 'e3', activity: 'Commute', intention: null }
    await v6.table('entries').bulkPut([meeting, walk, plain])
    v6.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.steps.toArray()).toEqual([
      {
        id: 'from-e1',
        text: 'Ask for an agenda first',
        when: '',
        kind: 'once',
        status: 'active',
        entryIds: ['e1'],
        activity: 'team meeting',
        createdAt: 12,
        updatedAt: 12,
        finishedAt: null,
      },
    ])
    // The step left its entry; "Remember this" stays (What you're learning); nothing else changed, updatedAt included
    // (v0.16 adds the question each answers: none).
    expect(await upgraded.entries.get('e1')).toEqual({ ...meeting, intention: null, replyTo: null, photos: [] })
    expect(await upgraded.entries.get('e2')).toEqual({ ...walk, replyTo: null, photos: [] })
    expect(await upgraded.entries.get('e3')).toEqual({ ...plain, replyTo: null, photos: [] })
    await upgraded.delete()
  })

  it('keeps everything from a v0.13 phone (version 8) and adds an empty table for search by meaning', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v8 = new Dexie(name)
    v8.version(8).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
    })
    const review = { id: 'r1', start: '2026-10-12', end: '2026-10-18', focus: '', provider: 'groq', model: 'm', text: 'Kind words', createdAt: 3, updatedAt: 3 }
    await v8.table('entries').put({ id: 'kept', date: '2026-10-20', activity: 'Choir rehearsal', updatedAt: 1, createdAt: 1 })
    await v8.table('aiReviews').put(review)
    v8.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual({ id: 'kept', date: '2026-10-20', activity: 'Choir rehearsal', updatedAt: 1, createdAt: 1, replyTo: null, photos: [] })
    expect(await upgraded.aiReviews.get('r1')).toEqual(review)
    expect(await upgraded.vectors.count()).toBe(0)
    await upgraded.delete()
  })

  it("keeps everything from a v0.15 phone (version 9), search by meaning's numbers too; adds empty tables for life areas, loops and photos; no question or photo on any entry", async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v9 = new Dexie(name)
    v9.version(9).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
    })
    const written = { id: 'kept', date: '2026-10-24', activity: '', kind: 'free', note: 'Paid the rent', updatedAt: 1, createdAt: 1 }
    const numbers = { id: 'kept#0', entryId: 'kept', model: 'm', hash: 'h', vector: new Float32Array([0.6, 0.8]) }
    await v9.table('entries').put(written)
    await v9.table('vectors').put(numbers)
    v9.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual({ ...written, replyTo: null, photos: [] })
    expect(await upgraded.vectors.get('kept#0')).toEqual(numbers)
    expect(await upgraded.areaCentres.count()).toBe(0)
    expect(await upgraded.loopVectors.count()).toBe(0)
    expect(await upgraded.photos.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.17 phone (version 10), photos included, and adds an empty table for questions asked', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v10 = new Dexie(name)
    v10.version(10).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
    })
    const written = { id: 'kept', date: '2026-10-24', activity: '', kind: 'free', note: '', replyTo: null, photos: [{ id: 'p1', text: 'TOTAL 1.00' }], updatedAt: 1, createdAt: 1 }
    const photo = { id: 'p1', entryId: 'kept', type: 'image/jpeg', width: 10, height: 10, data: 'AAAA', createdAt: 1, updatedAt: 1 }
    await v10.table('entries').put(written)
    await v10.table('photos').put(photo)
    v10.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual(written)
    expect(await upgraded.photos.get('p1')).toEqual(photo)
    expect(await upgraded.questions.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.19 phone (version 11), questions included, and adds empty tables for statements and their lines', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v11 = new Dexie(name)
    v11.version(11).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
    })
    const written = { id: 'kept', date: '2026-10-25', activity: '', kind: 'free', note: 'Shopping', replyTo: null, photos: [], updatedAt: 1, createdAt: 1 }
    const question = { id: 'q1', question: 'What did I spend?', answer: '£4.20', createdAt: 1, updatedAt: 1 }
    await v11.table('entries').put(written)
    await v11.table('questions').put(question)
    v11.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual(written)
    expect(await upgraded.questions.get('q1')).toEqual(question)
    expect(await upgraded.bankLines.count()).toBe(0)
    expect(await upgraded.statements.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.22 phone (version 12) and adds an empty table for maps of your ideas', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v12 = new Dexie(name)
    v12.version(12).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
      bankLines: 'id, account, date',
      statements: 'id, account',
    })
    const written = { id: 'kept', date: '2026-11-02', activity: '', kind: 'free', note: 'Rushing again', replyTo: null, photos: [], updatedAt: 1, createdAt: 1 }
    const line = { id: 'b1', account: 'acc', date: '2026-11-01', amount: -420 }
    await v12.table('entries').put(written)
    await v12.table('bankLines').put(line)
    v12.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual(written)
    expect(await upgraded.bankLines.get('b1')).toEqual(line)
    expect(await upgraded.ideaMaps.count()).toBe(0)
    expect(await upgraded.investLines.count()).toBe(0)
    expect(await upgraded.investSummaries.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.53 phone (version 14), its receipts too, and adds an empty table for the notes of corrections (step 2)', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v14 = new Dexie(name)
    v14.version(14).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
      bankLines: 'id, account, date',
      statements: 'id, account',
      ideaMaps: 'id, createdAt, updatedAt',
      investLines: 'id, account, date, kind',
      investSummaries: 'id, account',
    })
    const written = { id: 'kept', date: '2026-11-22', activity: '', kind: 'free', note: '', replyTo: null, photos: [{ id: 'p1', text: null, approved: { total: 999, sum: 450 }, items: [{ key: 'Coffee#1', kind: 'Drinks' }] }], updatedAt: 1, createdAt: 1 }
    await v14.table('entries').put(written)
    v14.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual(written)
    expect(await upgraded.auditLog.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.54 phone (version 15), corrected receipts and their notes too, and adds an empty table for products (step 3)', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v15 = new Dexie(name)
    v15.version(15).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
      bankLines: 'id, account, date',
      statements: 'id, account',
      ideaMaps: 'id, createdAt, updatedAt',
      investLines: 'id, account, date, kind',
      investSummaries: 'id, account',
      auditLog: 'id, createdAt, photoId',
    })
    const written = { id: 'kept', date: '2026-11-23', activity: '', kind: 'free', note: '', replyTo: null, photos: [{ id: 'p1', text: null, fix: { total: 420 }, extra: [{ name: 'Milk', price: 120, quantity: 1 }] }], updatedAt: 1, createdAt: 1 }
    const note = { id: 'n1', kind: 'receipt-corrected', entryId: 'kept', photoId: 'p1', changes: ['Total £9.99 → £4.20'], createdAt: 2, updatedAt: 2 }
    await v15.table('entries').put(written)
    await v15.table('auditLog').put(note)
    v15.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.entries.get('kept')).toEqual(written)
    expect(await upgraded.auditLog.get('n1')).toEqual(note)
    expect(await upgraded.products.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.55 phone (version 16), products included, and adds empty tables for bills and budgets (step 4)', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v16 = new Dexie(name)
    v16.version(16).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
      bankLines: 'id, account, date',
      statements: 'id, account',
      ideaMaps: 'id, createdAt, updatedAt',
      investLines: 'id, account, date, kind',
      investSummaries: 'id, account',
      auditLog: 'id, createdAt, photoId',
      products: 'id, *members',
    })
    const product = { id: 'p1', members: ['tesco|milk 2.27l', 'asda|milk 2.27l'], notSame: [], regular: true, createdAt: 1, updatedAt: 1 }
    await v16.table('products').put(product)
    v16.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.products.get('p1')).toEqual(product)
    expect(await upgraded.products.where('members').equals('asda|milk 2.27l').count()).toBe(1)
    expect(await upgraded.bills.count()).toBe(0)
    expect(await upgraded.budgets.count()).toBe(0)
    await upgraded.delete()
  })

  it('keeps everything from a v0.56 phone (version 17), bills and budgets too, and adds empty tables for documents and their files (step 5)', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v17 = new Dexie(name)
    v17.version(17).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
      bankLines: 'id, account, date',
      statements: 'id, account',
      ideaMaps: 'id, createdAt, updatedAt',
      investLines: 'id, account, date, kind',
      investSummaries: 'id, account',
      auditLog: 'id, createdAt, photoId',
      products: 'id, *members',
      bills: 'id, next',
      budgets: 'id',
    })
    const bill = { id: 'b1', name: 'Streaming', kind: 'Subscriptions', amount: 1099, every: 'month', next: '2026-11-03', renewal: null, method: '', notes: '', payee: null, createdAt: 1, updatedAt: 1 }
    const budget = { id: 'Groceries', kind: 'Groceries', amount: 30000, createdAt: 1, updatedAt: 1 }
    await v17.table('bills').put(bill)
    await v17.table('budgets').put(budget)
    v17.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.bills.get('b1')).toEqual(bill)
    expect(await upgraded.budgets.get('Groceries')).toEqual(budget)
    expect(await upgraded.documents.count()).toBe(0)
    expect(await upgraded.documentFiles.count()).toBe(0)
    await upgraded.delete()
  })
  it('keeps everything from a v0.64 phone (version 18), statements and documents too, and adds an empty table for payments you noted (v0.65.0)', async () => {
    const name = `upgrade-${crypto.randomUUID()}`
    const v18 = new Dexie(name)
    v18.version(18).stores({
      entries: 'id, date, createdAt, updatedAt',
      days: 'date, updatedAt',
      ikigaiItems: 'id, updatedAt',
      odysseyPlans: 'id, slot, updatedAt',
      settings: 'key',
      reviews: 'id, periodEnd, updatedAt',
      answers: 'id, date, updatedAt',
      planVersions: 'id, planId, savedAt, updatedAt',
      views: 'id, updatedAt',
      weeks: 'id, updatedAt',
      steps: 'id, status, updatedAt',
      aiReviews: 'id, start, createdAt, updatedAt',
      vectors: 'id, entryId',
      areaCentres: 'id',
      loopVectors: 'id, entryId',
      photos: 'id, entryId',
      questions: 'id, createdAt',
      bankLines: 'id, account, date',
      statements: 'id, account',
      ideaMaps: 'id, createdAt, updatedAt',
      investLines: 'id, account, date, kind',
      investSummaries: 'id, account',
      auditLog: 'id, createdAt, photoId',
      products: 'id, *members',
      bills: 'id, next',
      budgets: 'id',
      documents: 'id, type, createdAt',
      documentFiles: 'id',
    })
    const line = { id: 'l1', account: 'Example ···1234', date: '2026-10-05', amount: -450, description: 'CORNER CAFE', type: '', balance: null, adds: true, createdAt: 1, updatedAt: 1 }
    const statement = { id: 's1', account: 'Example ···1234', from: '2026-10-01', to: '2026-10-31', lines: 1, createdAt: 1, updatedAt: 1 }
    const bill = { id: 'b1', name: 'Streaming', kind: 'Subscriptions', amount: 1099, every: 'month', next: '2026-11-03', renewal: null, method: '', notes: '', payee: null, createdAt: 1, updatedAt: 1 }
    await v18.table('bankLines').put(line)
    await v18.table('statements').put(statement)
    await v18.table('bills').put(bill)
    v18.close()

    const upgraded = openDb(name)
    expect(upgraded.verno).toBe(19)
    expect(await upgraded.bankLines.get('l1')).toEqual(line)
    expect(await upgraded.statements.get('s1')).toEqual(statement)
    expect(await upgraded.bills.get('b1')).toEqual(bill)
    expect(await upgraded.noted.count()).toBe(0)
    // The new table works on the upgraded database.
    await upgraded.noted.put({ id: 'n1', date: '2026-10-05', amount: 450, name: 'Coffee', kind: '', account: null, forWho: '', matched: null, notThese: [], sameAs: null, notSame: [], createdAt: 2, updatedAt: 2 })
    expect((await upgraded.noted.where('date').equals('2026-10-05').toArray()).map((n) => n.id)).toEqual(['n1'])
    await upgraded.delete()
  })
})
