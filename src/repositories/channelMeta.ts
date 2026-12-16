import { sql, type Selectable } from 'kysely'
import { db } from '../db'
import type { Dayjs } from 'dayjs'
import type { ChannelMeta } from '../db/types'

export type ChannelSettings = {
  enabled: boolean
  ephemeral: boolean
}

export async function get(channelId: string): Promise<ChannelSettings> {
  const row = await db
    .selectFrom('channel_meta')
    .selectAll()
    .where('channel_id', '=', channelId)
    .executeTakeFirstOrThrow()

  return { enabled: !row.muted, ephemeral: row.ephemeral }
}

export async function list(): Promise<Selectable<ChannelMeta>[]> {
  return db.selectFrom('channel_meta').selectAll().execute()
}

export async function getThreadOf(channelId: string): Promise<string | null> {
  const row = await db
    .selectFrom('channel_meta')
    .select('thread_of')
    .where('channel_id', '=', channelId)
    .executeTakeFirst()
  return row?.thread_of ?? null
}

export async function getEncodedUpTo(channelId: string): Promise<Dayjs | null> {
  const row = await db.selectFrom('channel_meta').select('encoded_up_to').where('channel_id', '=', channelId).executeTakeFirst()
  return row?.encoded_up_to ?? null
}

export async function create(channels: { id: string; threadOf: string | null }[]): Promise<void> {
  if (!channels.length) return
  await db
    .insertInto('channel_meta')
    .values(channels.map((c) => ({ channel_id: c.id, thread_of: c.threadOf })))
    .onConflict((oc) =>
      oc.column('channel_id').doUpdateSet((eb) => ({ thread_of: eb.ref('excluded.thread_of') })),
    )
    .execute()
}

export async function setEncodedUpTo(channelId: string, encodedUpTo: Dayjs): Promise<void> {
  await db
    .insertInto('channel_meta')
    .values({ channel_id: channelId, encoded_up_to: encodedUpTo })
    .onConflict((oc) => oc.column('channel_id').doUpdateSet({ encoded_up_to: encodedUpTo }))
    .execute()
}

export async function setMuted(channelId: string, muted: boolean): Promise<void> {
  await db
    .insertInto('channel_meta')
    .values({ channel_id: channelId, muted })
    .onConflict((oc) => oc.column('channel_id').doUpdateSet({ muted, updated_at: sql`now()` }))
    .execute()
}

export async function deleteMany(channelIds: string[]): Promise<void> {
  if (channelIds.length === 0) return
  await db.deleteFrom('channel_meta').where('channel_id', 'in', channelIds).execute()
}

export async function toggleEphemeral(channelId: string): Promise<boolean> {
  const existing = await db
    .selectFrom('channel_meta')
    .select('ephemeral')
    .where('channel_id', '=', channelId)
    .executeTakeFirst()
  const next = !existing?.ephemeral
  await db
    .insertInto('channel_meta')
    .values({ channel_id: channelId, ephemeral: next })
    .onConflict((oc) =>
      oc.column('channel_id').doUpdateSet({ ephemeral: next, updated_at: sql`now()` }),
    )
    .execute()
  return next
}

export async function listEphemeral(): Promise<string[]> {
  const rows = await db
    .selectFrom('channel_meta')
    .select('channel_id')
    .where('ephemeral', '=', true)
    .execute()
  return rows.map((r) => r.channel_id)
}
