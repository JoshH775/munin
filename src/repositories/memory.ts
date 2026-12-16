import { db } from '../db'
import { dayjs } from '../time'
import * as channelMeta from './channelMeta'

export async function resolve(channelId: string): Promise<string> {
  // a thread's chat is encoded into its parent channel's memory
  const memoryChannelId = (await channelMeta.getThreadOf(channelId)) ?? channelId
  const channelMemory = await db
    .selectFrom('semantic_memory')
    .select(['content', 'updated_at'])
    .where('channel_id', '=', memoryChannelId)
    .executeTakeFirst()
  const global = await db
    .selectFrom('global_memory')
    .select(['content', 'updated_at'])
    .executeTakeFirst()

  return [
    global?.content.trim() &&
      `# Global memory\nTrue across every channel. Last updated ${global.updated_at.tz().format('D MMMM YYYY')}.\n\n${global.content.trim()}`,
    channelMemory?.content.trim() &&
      `# Channel memory\nKept for this channel and shared by its threads; where it differs from the global memory, this wins. Last updated ${channelMemory.updated_at.tz().format('D MMMM YYYY')}.\n\n${channelMemory.content.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export async function get(channelId: string) {
  const row = await db
    .selectFrom('semantic_memory')
    .select(['content', 'description'])
    .where('channel_id', '=', channelId)
    .executeTakeFirst()
  return row ? { content: row.content, description: row.description } : null
}

export async function save(channelId: string, semantic: { content: string; description: string }) {
  await db
    .insertInto('semantic_memory')
    .values({ channel_id: channelId, content: semantic.content, description: semantic.description })
    .onConflict((oc) =>
      oc.column('channel_id').doUpdateSet({
        content: semantic.content,
        description: semantic.description,
        updated_at: dayjs(),
      }),
    )
    .execute()
}
    
