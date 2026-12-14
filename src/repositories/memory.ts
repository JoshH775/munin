import { db } from '../db'
import { dayjs } from '../time'

export async function resolve(
  channelId: string,
  parentChannelId: string | null,
): Promise<string> {
  const ids = [channelId, parentChannelId].filter((id): id is string => id !== null)
  const memories = await db.selectFrom('semantic_memory').selectAll().where('channel_id', 'in', ids).execute()
  const global = await db.selectFrom('global_memory').selectAll().executeTakeFirst()

  const parent = parentChannelId ? memories.find((m) => m.channel_id === parentChannelId) : undefined
  const own = memories.find((m) => m.channel_id === channelId)

  // fix the rendering
  return [
    global?.content.trim() && `# Global memory\n${global.content.trim()}`,
    parent?.content.trim() && `# Channel memory\n${parent.content.trim()}`,
    own?.content.trim() &&
      `# ${parentChannelId ? 'Thread' : 'Channel'} memory\n${own.content.trim()}`,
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
    
