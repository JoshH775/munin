import { log } from '../logger'
import { dayjs } from '../time'
import type { Selectable } from 'kysely'
import type { Messages } from '../db/types'
import * as usage from '../repositories/usage'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { client } from '.'
import { ChannelType, type GuildTextBasedChannel } from 'discord.js'
import { snowflakeToDayjs } from '../discord/utils'
import * as messages from '../repositories/messages'
import * as memory from '../repositories/memory'
import * as channelMeta from '../repositories/channelMeta'
import z from 'zod'
import { XMLParser } from 'fast-xml-parser'
import type { Dayjs } from 'dayjs'
import type { ModelChoice } from './agentLoop'

export const encodePrompt = readFileSync(
  fileURLToPath(new URL('./encode.md', import.meta.url)),
  'utf8',
).trim()

const xml = new XMLParser({ parseTagValue: false })

// escape every < but our own tags, so a stray one in the text can't open a tag
function parseXml(raw: string) {
  let safe = raw.replaceAll('<', '&lt;')
  for (const tag of ['memory', 'description']) {
    safe = safe.replaceAll(`&lt;${tag}>`, `<${tag}>`).replaceAll(`&lt;/${tag}>`, `</${tag}>`)
  }
  return xml.parse(safe)
}

export function toTranscript(messages: Selectable<Messages>[]): string {
  const speaker = (m: Selectable<Messages>) =>
    m.user_id === process.env.DISCORD_BOT_ID ? 'Munin' : m.user_name
  return (
    messages
      // 'tool'/'thinking' are munin's status lines; contentless rows are attachments and embeds
      .filter((m) => m.kind === 'chat' && m.content.trim())
      .map((m) => `[${m.sent_at.tz().format('YYYY-MM-DD HH:mm')}] ${speaker(m)}: ${m.content}`)
      .join('\n')
  )
}

export async function encodeSemantic(opts: {
  prompt: string
  channelName: string
  memory: string
  transcript: string
  now: Dayjs
  primary: Required<ModelChoice>
  fallback?: Required<ModelChoice>
}) {
  const { prompt, channelName, memory, transcript, now, primary, fallback } = opts
  const { model, effort } = primary
  const SemanticSchema = z.object({ memory: z.string().min(1), description: z.string().min(1) })
  const start = dayjs()

  try {
    const res = await client.chat.completions.create({
      model,
      max_tokens: 64000,
      // DeepSeek only reasons when an effort is set
      reasoning_effort: effort,
      messages: [
        { role: 'system', content: prompt },
        {
          role: 'user',
          content: [
            `Channel: ${channelName}`,
            `Now: ${now.tz().format('dddd D MMMM YYYY HH:mm')}, London time.`,
            `<memory>\n${memory.trim()}\n</memory>`,
            `<messages>\n${transcript}\n</messages>`,
          ].join('\n\n'),
        },
      ],
    })
    await usage.create({
      in_reply_to: null,
      model,
      effort,
      input_tokens: res.usage?.prompt_tokens ?? 0,
      output_tokens: res.usage?.completion_tokens ?? 0,
      cache_read_input_tokens: res.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    })

    const raw = res.choices[0].message.content ?? ''
    // a cut-off reply can carry tags from leaked reasoning, so never trust one
    if (res.choices[0].finish_reason === 'length') throw new Error('Semantic encoding was cut off')
    if (raw.includes('NO_CHANGE') && !raw.includes('<memory>')) return null
    const parsed = SemanticSchema.safeParse(parseXml(raw))
    if (!parsed.success) {
      log.warn(
        { raw: raw.slice(0, 300), finish: res.choices[0].finish_reason, ms: dayjs().diff(start) },
        'Semantic encoding returned unexpected shape',
      )
      throw new Error('Semantic encoding returned unexpected shape')
    }

    return { content: parsed.data.memory, description: parsed.data.description }
  } catch (err) {
    log.warn({ err, model, ms: dayjs().diff(start) }, 'Semantic encoding failed')
    if (fallback) return encodeSemantic({ ...opts, primary: fallback, fallback: undefined })
    throw err
  }
}

async function updateTopic(
  channel: GuildTextBasedChannel,
  previousDescription: string | null,
  description: string,
) {
  const topicChannel = channel.isThread() ? channel.parent : channel
  if (topicChannel?.type !== ChannelType.GuildText) return

  // a topic that isn't the last description was written by hand, so it stays
  const isOurs = !topicChannel.topic || topicChannel.topic === previousDescription
  if (!isOurs || topicChannel.topic === description) return

  try {
    await topicChannel.setTopic(description)
  } catch (err) {
    log.warn({ err, channelId: topicChannel.id }, 'Setting the channel topic failed')
  }
}

const encoding = new Set<string>()

export async function encodeChannel(channel: GuildTextBasedChannel) {
  if (!channel.lastMessageId || encoding.has(channel.id)) return
  const encodedUpTo = await channelMeta.getEncodedUpTo(channel.id)
  const lastMessageAt = snowflakeToDayjs(channel.lastMessageId)
  const hasUnencoded = lastMessageAt.isAfter(encodedUpTo ?? dayjs(0))
  const isQuiet = lastMessageAt.isBefore(dayjs().subtract(30, 'minutes'))
  if (!hasUnencoded || !isQuiet) return

  encoding.add(channel.id)
  const isThread = channel.isThread()
  try {
    const [conversation, currentSemantic] = await Promise.all([
      messages.listConversation({ channelId: channel.id }),
      memory.get(isThread ? channel.parentId! : channel.id),
    ])

    const newMessages = conversation.filter((m) => !encodedUpTo || m.sent_at.isAfter(encodedUpTo))
    if (!newMessages.length) {
      // the last message isn't chat (a pin, another bot, a deleted message), so move past it or the
      // sweep picks this channel again every minute
      await channelMeta.setEncodedUpTo(channel.id, lastMessageAt)
      return
    }
    const transcript = toTranscript(newMessages)

    const semantic = await encodeSemantic({
      prompt: encodePrompt,
      channelName: channel.name,
      memory: currentSemantic?.content ?? '',
      transcript,
      now: dayjs(),
      primary: { model: 'deepseek-ai/DeepSeek-V4.1-Flash', effort: 'high' },
      fallback: { model: 'zai-org/GLM-5.3', effort: 'high' },
    })

    // memory before the watermark, so a failed watermark write re-encodes the messages instead of skipping them
    if (semantic) await memory.save(isThread ? channel.parentId! : channel.id, semantic)
    // null semantic (NO_CHANGE) still moves the watermark, or the same messages re-encode every run;
    // the last message read, not now, so anything sent mid-encode stays for the next run
    await channelMeta.setEncodedUpTo(channel.id, newMessages.at(-1)!.sent_at)
    log.info({ channelId: channel.id, channelName: channel.name }, 'Channel encoded')
    // last, since Discord allows two topic edits per channel every 10 minutes and a third waits
    if (semantic) {
      await updateTopic(channel, currentSemantic?.description ?? null, semantic.description)
    }
  } finally {
    encoding.delete(channel.id)
  }
}
