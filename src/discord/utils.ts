import {
  Collection,
  SnowflakeUtil,
  type AnyThreadChannel,
  type Channel,
  type ForumChannel,
  type Guild,
  type GuildMember,
  type MediaChannel,
  type Message,
  type NewsChannel,
  type TextChannel,
} from 'discord.js'
import type { Dayjs } from 'dayjs'
import type { Tool } from '../ai/makeTool'
import * as attachments from '../repositories/attachments'
import * as messages from '../repositories/messages'
import { dayjs } from '../time'

export function splitForDiscord(text: string): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > 2000) {
    let cut = rest.lastIndexOf('\n', 2000)
    if (cut <= 1) cut = 2000
    parts.push(rest.slice(0, cut))
    rest = `\u200B\n${rest.slice(cut).replace(/^\n/, '')}`
  }
  if (rest) parts.push(rest)
  return parts
}

export async function postToolBreadcrumb({
  channel,
  tools,
  used,
}: {
  channel: Channel
  tools: Tool<any>[]
  used: Map<string, number>
}): Promise<void> {
  if (used.size === 0 || !channel.isSendable()) return
  const labelsMap = new Map(tools.map((t) => [t.definition.function.name, t.label]))
  const body = `-# ${used
    .entries()
    .map(([name, count]) => {
      const labelFn = labelsMap.get(name)
      if (!labelFn) throw new Error(`Tool used but not in tools list: ${name}`)
      return labelFn(count)
    })
    .toArray()
    .join(' · ')}`
  used.clear()
  await channel.send(body).catch(() => {})
}

export async function saveMessage(message: Message): Promise<boolean> {
  const isEmpty = !message.content.trim() && message.attachments.size === 0
  if (isEmpty) return false // embeds and system events

  const isStatusLine =
    message.author.id === process.env.DISCORD_BOT_ID && message.content.startsWith('-# ')
  const isNew = await messages.create({
    id: message.id,
    channel_id: message.channelId,
    user_id: message.author.id,
    user_name: message.member?.displayName ?? message.author.displayName,
    content: message.content,
    sent_at: dayjs(message.createdAt),
    kind: isStatusLine ? 'tool' : 'chat',
  })
  await attachments.createMany(
    message.attachments.map((a) => ({
      id: a.id,
      message_id: message.id,
      name: a.name,
      content_type: a.contentType ?? 'application/octet-stream',
      size: a.size,
    })),
  )
  return isNew
}

export async function fetchAllMessages(
  channel: Channel,
  after?: string | null,
): Promise<Message[]> {
  if (!channel.isTextBased()) return []
  const fetched: Message[] = []

  if (after) {
    let cursor = after
    while (true) {
      const batch: Collection<string, Message> = await channel.messages.fetch({
        limit: 100,
        after: cursor,
      })
      if (batch.size === 0) break
      batch.forEach((m) => fetched.push(m))
      cursor = batch.first()!.id // API returns newest-first, so first is the newest
      if (batch.size < 100) break
    }
    return fetched
  }

  let before: string | undefined
  while (true) {
    const batch: Collection<string, Message> = await channel.messages.fetch({
      limit: 100,
      before,
    })
    if (batch.size === 0) break
    batch.forEach((m) => fetched.push(m))
    before = batch.last()!.id
    if (batch.size < 100) break
  }
  return fetched
}

// Every human member of a guild. Needs the GuildMembers privileged intent.
export async function fetchNonBotUsers(guild: Guild): Promise<GuildMember[]> {
  const members = await guild.members.fetch()
  return [...members.values()].filter((m) => !m.user.bot)
}

export async function getAllThreads(guild: Guild): Promise<AnyThreadChannel[]> {
  const byId = new Map<string, AnyThreadChannel>()
  const add = (thread: AnyThreadChannel) => byId.set(thread.id, thread)

  const jobs = []
  jobs.push(guild.channels.fetchActiveThreads().then((res) => res.threads.forEach(add)))

  const fetchArchivedThreads = async (
    type: 'public' | 'private',
    channel: NewsChannel | TextChannel | ForumChannel | MediaChannel,
  ) => {
    let before: number | undefined
    let hasMore = true
    while (hasMore) {
      const page = await channel.threads
        .fetchArchived({ type, before, limit: 100, fetchAll: true })
        .catch(() => null)
      if (!page) break

      page.threads.forEach(add)
      const oldest = page.threads.last()
      before = oldest?.archiveTimestamp ?? undefined
      hasMore = page.hasMore && !!oldest
    }
  }

  const channels = await guild.channels.fetch()
  for (const channel of channels.values()) {
    if (!channel || !('threads' in channel)) continue
    jobs.push(fetchArchivedThreads('public', channel))
    jobs.push(fetchArchivedThreads('private', channel))
  }

  await Promise.all(jobs)

  return [...byId.values()]
}

export function snowflakeToDayjs(snowflake: string): Dayjs {
  return dayjs(SnowflakeUtil.timestampFrom(snowflake))
}
