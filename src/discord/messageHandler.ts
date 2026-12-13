import { randomUUID } from 'node:crypto'
import {
  Message,
  ChannelType,
  Client,
  type Channel,
  type OmitPartialGroupDMChannel,
} from 'discord.js'
import { verify, nameThread } from '../ai'
import { agentLoop } from '../ai/agentLoop'
import { assembleContext } from '../ai/context'
import { toChatTranscript } from '../ai/transcript'
import { chatTools } from '../ai/tools'
import * as channelSettings from '../repositories/channelSettings'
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
  client: Client,
  message: OmitPartialGroupDMChannel<Message<boolean>>,
): Promise<void> {
  if (message.system) return // ignore discord system notices (thread created, pins, joins, …)
  if (!message.inGuild()) return // no DM intent, so this only narrows the type
  const channelId = message.channelId
  const parentChannelId = message.channel.isThread() ? message.channel.parentId : null
  try {
    const own = message.author.id === client.user?.id
    await messages.create({
      channel_id: channelId,
      content: message.content,
      user_id: message.author.id,
      user_name: message.author.username,
      id: message.id,
      sent_at: dayjs(message.createdAt),
      kind: own && message.content.startsWith('-# ') ? 'tool' : 'chat',
    })
    const sidebarChannel = message.channel.isThread() ? message.channel.parent : message.channel
    floatToTop(sidebarChannel).catch((err) => log.error({ err, channelId }, 'Reorder failed'))
    if (own) return

    log.info({ channelId, parentChannelId, user: message.author.username }, 'Message received')

    const settings = await channelSettings.get(channelId)
    if (!settings.enabled) {
      log.info({ channelId }, 'Channel disabled, ignoring message')
      return
    }

    // a typed @munin, not a reply that pings munin, so answering a reminder stays in the channel
    const isMention = message.mentions.has(client.user!, {
      ignoreEveryone: true,
      ignoreRepliedUser: true,
    })
    const opensThread = isMention && !message.channel.isThread()
    const channel = opensThread
      ? await message.startThread({ name: await nameThread(message.content) })
      : message.channel
    if (opensThread) log.info({ channelId, threadId: channel.id }, 'Opened thread')

    const [history, calls, memoryBlock, app] = await Promise.all([
      messages.listConversation({ channelId: channel.id }),
      toolLog.listReplayable(channel.id),
      memory.resolve(channel.id, channel.isThread() ? channel.parentId : null),
      appSettings.get(),
    ])

    const transcript = toChatTranscript(history, calls, client.user!.id)
    const trustedUrls = new Set<string>()
    for (const m of history) {
      if (m.user_id === client.user!.id) continue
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
      rounds,
      fellBack,
    } = await agentLoop({
      ...assembleContext({
        channel,
        parent: channel.isThread() ? channel.parent : null,
        ephemeral: settings.ephemeral && !opensThread, // the new thread has no settings row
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
          // Runs after the echo and writes the round id if the echo write got there first. Bit racy.
          await messages.upsertReply({
            id: sent.id,
            channel_id: channel.id,
            content: sent.content,
            user_id: sent.author.id,
            user_name: sent.author.username,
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

    if (truncated) {
      await channel.send('**Turn limit reached, output truncated.**')
    }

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
        ...(fellBack ? { fellBack: true } : {}),
      },
      'Replied',
    )
  } catch (err) {
    log.error({ err, channelId, parentChannelId }, 'Failed to handle message')
  }
}

async function floatToTop(channel: Channel | null) {
  if (channel?.type !== ChannelType.GuildText) return
  const { archive_category_id: archiveId } = await appSettings.get()
  const isArchived = archiveId !== null && channel.parentId === archiveId
  if (isArchived) await channel.setParent(null, { lockPermissions: false })
  const isAtTop = channel.position === 0
  if (isAtTop) return
  const { ephemeral } = await channelSettings.get(channel.id)
  if (ephemeral) return
  await channel.setPosition(0)
}
