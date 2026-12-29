import type { Insertable, Selectable } from 'kysely'
import { db } from '../db/index'
import type { Attachments } from '../db/types'

export async function createMany(attachments: Insertable<Attachments>[]): Promise<void> {
  if (attachments.length === 0) return
  await db
    .insertInto('attachments')
    .values(attachments)
    .onConflict((oc) => oc.column('id').doNothing())
    .execute()
}

export async function deleteMany(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.deleteFrom('attachments').where('id', 'in', ids).execute()
}

export async function listForMessages(messageIds: string[]): Promise<Selectable<Attachments>[]> {
  if (messageIds.length === 0) return []
  return db
    .selectFrom('attachments')
    .selectAll()
    .where('message_id', 'in', messageIds)
    .orderBy('id', 'asc')
    .execute()
}
