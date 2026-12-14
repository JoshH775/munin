import type { Insertable, Selectable } from 'kysely'
import type { Reminders } from '../db/types'
import { db } from '../db'
import { dayjs } from '../time'

export async function create(reminder: Insertable<Reminders>): Promise<{ id: string }> {
  return db.insertInto('reminders').values(reminder).returning('id').executeTakeFirstOrThrow()
}

export async function listDue(): Promise<Selectable<Reminders>[]> {
  return db
    .selectFrom('reminders')
    .selectAll()
    .where('status', '=', 'pending')
    .where('date', '<=', dayjs())
    .execute()
}

export async function listPending(): Promise<Selectable<Reminders>[]> {
  return db
    .selectFrom('reminders')
    .selectAll()
    .where('status', '=', 'pending')
    .orderBy('date', 'asc')
    .execute()
}

export async function markSent(id: string): Promise<void> {
  await db.updateTable('reminders').set({ status: 'sent' }).where('id', '=', id).execute()
}

export async function markReceived(id: string): Promise<void> {
  await db.updateTable('reminders').set({ received: true }).where('id', '=', id).execute()
}

export async function snooze(id: string, minutes: number): Promise<void> {
  await db
    .updateTable('reminders')
    .set({ date: dayjs().add(minutes, 'minute'), status: 'pending' })
    .where('id', '=', id)
    .execute()
}

export async function deletePending(id: string): Promise<number> {
  const res = await db
    .deleteFrom('reminders')
    .where('id', '=', id)
    .where('status', '=', 'pending')
    .executeTakeFirst()
  return Number(res?.numDeletedRows ?? 0)
}
