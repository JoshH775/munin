import { sql } from 'kysely'
import { db } from '../db'
import type { Dayjs } from 'dayjs'

export type ChannelSettings = {
  enabled: boolean
  ephemeral: boolean
}

export async function get(channelId: string): Promise<ChannelSettings> {
  const own = await db
    .selectFrom('channel_settings')
    .selectAll()
    .where('channel_id', '=', channelId)
    .executeTakeFirst()

  return {
    enabled: !own?.muted,
    ephemeral: !!own?.ephemeral,
  }
}

export async function getLastEncodedAt(channelId: string): Promise<Dayjs | null> {
  const row = await db.selectFrom('channel_settings').select('last_encoded_at').where('channel_id', '=', channelId).executeTakeFirst()
  return row?.last_encoded_at ?? null
}

export async function setMuted(channelId: string, muted: boolean): Promise<void> {
  await db
    .insertInto('channel_settings')
    .values({ channel_id: channelId, muted })
    .onConflict((oc) => oc.column('channel_id').doUpdateSet({ muted, updated_at: sql`now()` }))
    .execute()
}

export async function deleteMany(channelIds: string[]): Promise<void> {
  if (channelIds.length === 0) return
  await db.deleteFrom('channel_settings').where('channel_id', 'in', channelIds).execute()
}

export async function toggleEphemeral(channelId: string): Promise<boolean> {
  const existing = await db
    .selectFrom('channel_settings')
    .select('ephemeral')
    .where('channel_id', '=', channelId)
    .executeTakeFirst()
  const next = !existing?.ephemeral
  await db
    .insertInto('channel_settings')
    .values({ channel_id: channelId, ephemeral: next })
    .onConflict((oc) =>
      oc.column('channel_id').doUpdateSet({ ephemeral: next, updated_at: sql`now()` }),
    )
    .execute()
  return next
}

export async function listEphemeral(): Promise<string[]> {
  const rows = await db
    .selectFrom('channel_settings')
    .select('channel_id')
    .where('ephemeral', '=', true)
    .execute()
  return rows.map((r) => r.channel_id)
}
