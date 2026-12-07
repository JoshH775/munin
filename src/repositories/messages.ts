import type { Insertable, Selectable } from 'kysely'
import type { Dayjs } from 'dayjs'
import { db } from '../db/index'
import { dayjs } from '../time'
import { getLastEncodedAt } from './channelSettings'
import type { Messages } from '../db/types'

// Resolves true only when a row was actually written.
export async function insertMessage(message: Insertable<Messages>): Promise<boolean> {
  if (!message.content.trim()) return false // skip contentless messages (images, embeds, system events)
  const result = await db
    .insertInto('messages')
    .values(message)
    .onConflict((oc) => oc.column('id').doNothing()) // idempotent on the snowflake id
    .executeTakeFirst()
  return result.numInsertedOrUpdatedRows === 1n
}

export async function upsertReply(message: Insertable<Messages>): Promise<void> {
  await db
    .insertInto('messages')
    .values(message)
    .onConflict((oc) => oc.column('id').doUpdateSet({ round_id: message.round_id }))
    .execute()
}

export async function updateMessageContent(id: string, content: string): Promise<void> {
  await db.updateTable('messages').set({ content }).where('id', '=', id).execute()
}

export async function deleteMessages(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.deleteFrom('messages').where('id', 'in', ids).execute()
}

export async function deleteChannelMessages(channelId: string): Promise<void> {
  await db.deleteFrom('messages').where('channel_id', '=', channelId).execute()
}

export async function getLatestMessage(
  channelId: string,
): Promise<{ id: string; sent_at: Dayjs } | null> {
  const row = await db
    .selectFrom('messages')
    .select(['id', 'sent_at'])
    .where('channel_id', '=', channelId)
    .orderBy('sent_at', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row ?? null
}

// A thread started from a message shares that message's id, so the message opens its conversation.
export async function getConversation({
  channelId,
}: {
  channelId: string
}): Promise<Selectable<Messages>[]> {
  return db
    .selectFrom('messages')
    .selectAll()
    .where((eb) => eb.or([eb('channel_id', '=', channelId), eb('id', '=', channelId)]))
    .orderBy('sent_at', 'asc')
    .execute()
}

// chat since the channel's last encode, all of it if it's never been encoded
export async function getUnencodedMessages(channelId: string): Promise<Selectable<Messages>[]> {
  const lastEncoded = await getLastEncodedAt(channelId)
  return db
    .selectFrom('messages')
    .selectAll()
    .where('channel_id', '=', channelId)
    .where('kind', '=', 'chat')
    .where('sent_at', '>', lastEncoded ?? dayjs(0))
    .orderBy('sent_at', 'asc')
    .execute()
}

// channels whose unencoded chat has been quiet for 30 minutes
export async function getChannelsToEncode(channelIds: string[]): Promise<string[]> {
  const due: string[] = []
  for (const id of channelIds) {
    const lastMessage = (await getUnencodedMessages(id)).at(-1)
    if (lastMessage?.sent_at.isBefore(dayjs().subtract(30, 'minutes'))) due.push(id)
  }
  return due
}

export async function searchMessages(opts: {
  channelId?: string
  since?: Dayjs
  query?: string
  limit?: number
}): Promise<Selectable<Messages>[]> {
  const { channelId, since, query, limit } = opts
  let q = db.selectFrom('messages').selectAll().where('kind', '=', 'chat')
  if (channelId) q = q.where('channel_id', '=', channelId)
  if (since) q = q.where('sent_at', '>=', since)
  if (query) q = q.where('content', 'ilike', `%${query}%`)
  if (limit) q = q.limit(limit)
  return q.orderBy('sent_at', 'desc').execute()
}
