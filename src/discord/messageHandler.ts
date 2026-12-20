import { randomUUID } from 'node:crypto'
import {
  Message,
  ChannelType,
  type Channel,
  type Guild,
  type OmitPartialGroupDMChannel,
} from 'discord.js'
import { verify, nameThread } from '../ai'
import { agentLoop } from '../ai/agentLoop'
import { assembleContext } from '../ai/context'
import { toChatTranscript } from '../ai/transcript'
import { chatTools } from '../ai/tools'
import * as channelMeta from '../repositories/channelMeta'
import * as memory from '../repositories/memory'
import * as appSettings from '../repositories/appSettings'
import * as messages from '../repositories/messages'
import * as usage from '../repositories/usage'
import * as toolLog from '../repositories/toolLog'
import { findUrls } from '../urls'
import { dayjs } from '../time'
import { splitForDiscord, postToolBreadcrumb } from './utils'
import { log } from '../logger'

const fallback = { model: 'deepseek-ai/DeepSeek-V4.1-Flash', effort: 'max' } as const

export async function messageHandler(
  message: OmitPartialGroupDMChannel<Message<boolean>>,
): Promise<void> {
  if (message.system) return
  if (!message.inGuild()) return
  const channelId = message.channelId
  const parentChannelId = message.channel.isThread() ? message.channel.parentId : null
  try {
    const own = message.author.id === process.env.DISCORD_BOT_ID
    await channelMeta.create([
      ...(parentChannelId ? [{ id: parentChannelId, threadOf: null }] : []),
      { id: channelId, threadOf: parentChannelId },
    ])
    await messages.create({
      channel_id: channelId,
      content: message.content,
      user_id: message.author.id,
      user_name: message.member?.displayName ?? message.author.displayName,
      id: message.id,
      sent_at: dayjs(message.createdAt),
      kind: own && message.content.startsWith('-# ') ? 'tool' : 'chat',
    })
    const sidebarChannel = message.channel.isThread() ? message.channel.parent : message.channel
    floatToTop(sidebarChannel).catch((err) => log.error({ err, channelId }, 'Reorder failed'))
    if (own) return

    log.info({ channelId, parentChannelId, user: message.author.username }, 'Message received')

    // a typed @munin, not a reply that pings munin, so answering a reminder stays in the channel
    const isMention = message.mentions.has(process.env.DISCORD_BOT_ID!, {
      ignoreEveryone: true,
      ignoreRepliedUser: true,
    })
    const settings = await channelMeta.get(channelId)
    if (!settings.enabled && !isMention) {
      log.info({ channelId }, 'Channel muted and Munin not mentioned, ignoring message')
      return
    }
    const opensThread = isMention && !message.channel.isThread()
    const channel = opensThread
      ? await message.startThread({ name: await nameThread(message.content) })
      : message.channel
    if (opensThread) {
      // before memory.resolve, which finds the channel's memory through the thread's row
      await channelMeta.create([{ id: channel.id, threadOf: channelId }])
      log.info({ channelId, threadId: channel.id }, 'Opened thread')
    }

    const [history, calls, memoryBlock, memoryIndex, app] = await Promise.all([
      messages.listConversation({ channelId: channel.id }),
      toolLog.listReplayable(channel.id),
      memory.resolve(channel.id),
      buildMemoryIndex(message.guild),
      appSettings.get(),
    ])

    const transcript = toChatTranscript(history, calls)
    const trustedUrls = new Set<string>()
    for (const m of history) {
      if (m.user_id === process.env.DISCORD_BOT_ID) continue
      for (const url of findUrls(m.content)) trustedUrls.add(url)
    }
    const tools = chatTools({
      guild: message.guild,
      senderId: message.author.id,
      channelId: channel.id,
      trustedUrls,
    })
    // Tools used since the last breadcrumb; postToolBreadcrumb posts and clears it.
    const used = new Map<string, number>()
    const turnStart = Date.now()

    let typing: ReturnType<typeof setInterval> | null = null
    let roundId = ''
    const stopTyping = () => {
      if (typing) clearInterval(typing)
      typing = null
    }
    const primary = { model: app.chat_model, effort: app.effort }
    const {
      usage: tokens,
      truncated,
      hitRoundLimit,
      rounds,
      fellBack,
    } = await agentLoop({
      ...assembleContext({
        channel,
        parent: channel.isThread() ? channel.parent : null,
        ephemeral: settings.ephemeral && !opensThread, // settings are the channel's, and a new thread starts non-ephemeral
        memoryIndex,
        memory: memoryBlock,
        transcript,
        now: dayjs(message.createdAt),
      }),
      primary,
      fallback,
      verify,
      onRoundStart: () => {
        roundId = randomUUID()
        stopTyping() // never stack two intervals across rounds
        channel.sendTyping().catch(() => {})
        typing = setInterval(() => channel.sendTyping().catch(() => {}), 8000)
      },
      onText: async (text) => {
        stopTyping()
        await postToolBreadcrumb({ channel, tools, used })
        const tidy = text
          .replace(/^\s*---\s*$/gm, '') // drop horizontal rules
          .trim()
        if (!tidy) return
        const parts = splitForDiscord(tidy)
        if (parts.length > 1) {
          log.info({ channelId: channel.id, parts: parts.length }, 'Reply split across messages')
        }
        for (const part of parts) {
          const sent = await channel.send(part)
          await messages.upsertReply({
            id: sent.id,
            channel_id: channel.id,
            content: sent.content,
            user_id: sent.author.id,
            user_name: sent.member?.displayName ?? sent.author.displayName,
            sent_at: dayjs(sent.createdAt),
            round_id: roundId,
          }).catch((err) => log.error({ err }, 'Reply insert failed'))
        }
      },
      onToolUse: async (tool, outcome) => {
        used.set(tool.function.name, (used.get(tool.function.name) ?? 0) + 1)
        await toolLog.create({
          in_reply_to: message.id,
          channel_id: channel.id,
          tool: tool.function.name,
          input: tool.function.arguments,
          output: outcome.output,
          error: outcome.error,
          duration_ms: outcome.ms,
          round_id: roundId,
        }).catch((err) => log.error({ err, tool: tool.function.name }, 'Tool log insert failed'))
      },
      tools,
    }).finally(stopTyping)
    await postToolBreadcrumb({ channel, tools, used })

    const answeredBy = fellBack ? fallback : primary

    await usage.create({
      in_reply_to: message.id,
      effort: answeredBy.effort,
      model: answeredBy.model,
      input_tokens: tokens.input_tokens,
      output_tokens: tokens.output_tokens,
      cache_read_input_tokens: tokens.cache_read_input_tokens,
    })

    if (truncated) await channel.send('**Output limit reached, reply cut off.**')
    if (hitRoundLimit) await channel.send('**Turn limit reached, stopped before a final reply.**')

    log.info(
      {
        channelId: channel.id,
        model: answeredBy.model,
        effort: answeredBy.effort,
        rounds,
        ms: Date.now() - turnStart,
        tokens: {
          in: tokens.input_tokens,
          out: tokens.output_tokens,
          cacheRead: tokens.cache_read_input_tokens,
        },
        ...(truncated ? { truncated: true } : {}),
        ...(hitRoundLimit ? { hitRoundLimit: true } : {}),
        ...(fellBack ? { fellBack: true } : {}),
      },
      'Replied',
    )
  } catch (err) {
    log.error({ err, channelId, parentChannelId }, 'Failed to handle message')
  }
}

async function buildMemoryIndex(guild: Guild) {
  const memoryIndex: Record<string, { name: string; description: string }> = {}
  for (const { channel_id, description } of await memory.listDescriptions()) {
    const channel = guild.channels.cache.get(channel_id)
    if (channel) memoryIndex[channel_id] = { name: channel.name, description }
  }
  return memoryIndex
}

async function floatToTop(channel: Channel | null) {
  if (channel?.type !== ChannelType.GuildText) return
  const { archive_category_id: archiveId } = await appSettings.get()
  const isArchived = archiveId !== null && channel.parentId === archiveId
  if (isArchived) await channel.setParent(null, { lockPermissions: false })
  const isAtTop = channel.position === 0
  if (isAtTop) return
  const { ephemeral } = await channelMeta.get(channel.id)
  if (ephemeral) return
  await channel.setPosition(0)
}
