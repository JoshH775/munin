import type { Insertable, Selectable } from 'kysely'
import type { Dayjs } from 'dayjs'
import { db } from '../db/index'
import type { ToolLog } from '../db/types'

export async function insertToolLog(row: Insertable<ToolLog>): Promise<void> {
  await db.insertInto('tool_log').values(row).execute()
}

export async function getChannelToolCalls(channelId: string): Promise<Selectable<ToolLog>[]> {
  return db
    .selectFrom('tool_log')
    .selectAll()
    .where('channel_id', '=', channelId)
    .where('in_reply_to', 'is not', null)
    .orderBy('id', 'asc')
    .execute()
}

export async function searchToolLog(opts: {
  id?: string
  channelId?: string
  tool?: string
  errorsOnly?: boolean
  since?: Dayjs
  limit?: number
}): Promise<Selectable<ToolLog>[]> {
  const { id, channelId, tool, errorsOnly, since, limit } = opts
  let q = db.selectFrom('tool_log').selectAll()
  if (id) q = q.where('id', '=', id)
  if (channelId) q = q.where('channel_id', '=', channelId)
  if (tool) q = q.where('tool', '=', tool)
  if (errorsOnly) q = q.where('error', 'is not', null)
  if (since) q = q.where('created_at', '>=', since)
  q = q.orderBy('created_at', 'desc')
  if (limit) q = q.limit(limit)
  return q.execute()
}
