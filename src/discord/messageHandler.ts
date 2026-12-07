import { randomUUID } from 'node:crypto'
import { Message, ChannelType, Client, type OmitPartialGroupDMChannel } from 'discord.js'
import { verify, nameThread } from '../ai'
import { turn } from '../ai/turn'
import { assembleContext } from '../ai/context'
import { toChatTranscript } from '../ai/transcript'
import { chatTools } from '../ai/tools'
import { resolveSettings } from '../repositories/channelSettings'
import { resolveMemory } from '../repositories/memory'
import { getAppSettings } from '../repositories/appSettings'
import { insertMessage, upsertReply, getConversation } from '../repositories/messages'
import { insertUsage } from '../repositories/usage'
import { insertToolLog, getChannelToolCalls } from '../repositories/toolLog'
import { findUrls } from '../urls'
import { dayjs } from '../time'
import { splitForDiscord, postToolBreadcrumb } from './utils'
import { log } from '../logger'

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
    await insertMessage({
      channel_id: channelId,
      content: message.content,
      user_id: message.author.id,
      user_name: message.author.username,
      id: message.id,
      sent_at: dayjs(message.createdAt),
      kind: own && message.content.startsWith('-# ') ? 'tool' : 'chat',
    })
    if (own) return

    log.info({ channelId, parentChannelId, user: message.author.username }, 'Message received')

    const settings = await resolveSettings(channelId)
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

    const [history, calls, memory, app] = await Promise.all([
      getConversation({ channelId: channel.id }),
      getChannelToolCalls(channel.id),
      resolveMemory(channel.id, channel.isThread() ? channel.parentId : null),
      getAppSettings(),
    ])

    const transcript = toChatTranscript(history, calls, client.user!.id)
    const trustedUrls = new Set<string>()
    for (const m of history) {
      if (m.user_id === client.user!.id) continue
      for (const url of findUrls(m.content)) trustedUrls.add(url)
    }
    const tools = chatTools({
      client,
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
    const { usage, truncated, rounds } = await turn({
      ...assembleContext({
        channel,
        parent: channel.isThread() ? channel.parent : null,
        ephemeral: settings.ephemeral && !opensThread, // the new thread has no settings row
        memory,
        transcript,
        now: dayjs(message.createdAt),
      }),
      model: app.chat_model,
      effort: app.effort,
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
          await upsertReply({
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
        await insertToolLog({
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

    await insertUsage({
      in_reply_to: message.id,
      effort: app.effort,
      model: app.chat_model,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      cache_read_input_tokens: usage.cache_read_input_tokens,
    })

    if (truncated) {
      await channel.send('**Turn limit reached, output truncated.**')
    }

    const posted = message.channel
    if (posted.type === ChannelType.GuildText && !settings.ephemeral) {
      if (posted.position !== 0)
        posted.setPosition(0).catch((err) => log.error({ err, channelId }, 'Reorder failed'))
      if (posted.parent && posted.parent.position !== 0)
        posted.parent.setPosition(0).catch((err) => log.error({ err, channelId }, 'Reorder failed'))
    }

    log.info(
      {
        channelId: channel.id,
        model: app.chat_model,
        effort: app.effort,
        rounds,
        ms: Date.now() - turnStart,
        tokens: {
          in: usage.input_tokens,
          out: usage.output_tokens,
          cacheRead: usage.cache_read_input_tokens,
        },
        ...(truncated ? { truncated: true } : {}),
      },
      'Replied',
    )
  } catch (err) {
    log.error({ err, channelId, parentChannelId }, 'Failed to handle message')
  }
}
