import { Client, Events, GatewayIntentBits, Partials, type GuildTextBasedChannel } from 'discord.js'
import * as attachments from '../repositories/attachments'
import * as messages from '../repositories/messages'
import * as channelMeta from '../repositories/channelMeta'
import { fetchAllMessages, getAllThreads, saveMessage } from './utils'
import { log } from '../logger'
import { registerCommands } from './commands'
import { interactionHandler } from './interactionHandler'
import { messageHandler } from './messageHandler'

// Logs in, registers commands and backfills; resolves once the bot is ready to take messages.
export async function setupClient(): Promise<Client> {
  const token = process.env.DISCORD_BOT_TOKEN
  if (!token || !process.env.DISCORD_BOT_ID) throw Error('Discord bot env vars not setup properly')

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
    // partials so delete events fire for messages not in the cache (older ones)
    partials: [Partials.Message, Partials.Channel],
    // no cache sweeping, so archived threads stay cached and the memory sweep sees them
    sweepers: {},
  })

  let ready = false

  client.on(Events.MessageCreate, async (message) => {
    if (ready) messageHandler(message)
  })

  client.on(Events.MessageUpdate, async (old, updated) => {
    const isUnfurlOrPin =
      old.content !== null &&
      old.content === updated.content &&
      old.attachments.size === updated.attachments.size
    if (isUnfurlOrPin) return
    const message = updated.partial ? await updated.fetch().catch(() => null) : updated
    if (!message) return
    log.info({ id: message.id }, 'Message edited')
    await messages.setContent(message.id, message.content)

    const stored = await attachments.listForMessages([message.id])
    const removed = stored.filter((a) => !message.attachments.has(a.id))
    await attachments.deleteMany(removed.map((a) => a.id))
  })

  client.on(Events.MessageDelete, (message) => {
    log.info({ id: message.id }, 'Message deleted')
    messages.deleteMany([message.id])
  })

  client.on(Events.MessageBulkDelete, (deleted) => {
    log.info({ count: deleted.size }, 'Bulk delete')
    messages.deleteMany([...deleted.keys()])
  })

  client.on(Events.ChannelCreate, async (channel) => {
    // a forum holds no messages but its threads' thread_of points at its row
    if (!channel.isTextBased() && !channel.isThreadOnly()) return
    await channelMeta.create([{ id: channel.id, threadOf: null }])
  })

  client.on(Events.ThreadCreate, async (thread) => {
    await channelMeta.create([
      ...(thread.parentId ? [{ id: thread.parentId, threadOf: null }] : []),
      { id: thread.id, threadOf: thread.parentId },
    ])
  })

  client.on(Events.ThreadDelete, async (thread) => {
    log.info({ threadId: thread.id }, 'Thread deleted')
    await messages.deleteForChannel(thread.id)
    await channelMeta.deleteMany([thread.id])
  })

  client.on(Events.ChannelDelete, async (channel) => {
    log.info({ channelId: channel.id }, 'Channel deleted')
    await messages.deleteForChannel(channel.id)
    await channelMeta.deleteMany([channel.id])
  })

  client.on(Events.InteractionCreate, async (interaction) => interactionHandler(interaction))

  const loggedIn = new Promise<void>((resolve) => client.once(Events.ClientReady, () => resolve()))
  await client.login(token)
  await loggedIn
  log.info({ tag: client.user!.tag }, 'Logged in')
  await registerCommands(client)
  await backfill(client)
  ready = true
  return client
}

async function backfill(client: Client): Promise<void> {
  log.info('Backfilling messages')
  const start = Date.now()
  const backfillJobs: Promise<void>[] = []
  let messageCount = 0

  const backfillChannel = async (channel: GuildTextBasedChannel) => {
    const latest = await messages.getLatest(channel.id)
    if (BigInt(channel.lastMessageId ?? 0) <= BigInt(latest?.id ?? 0)) return
    const fetched = await fetchAllMessages(channel, latest?.id ?? null)
    if (fetched.length === 0) return
    for (const message of fetched) {
      if (message.system) continue
      const isNew = await saveMessage(message)
      if (isNew) messageCount++
    }
  }

  for (const guild of client.guilds.cache.values()) {
    const guildChannels = [...(await guild.channels.fetch()).values()]
    const channels = [
      ...guildChannels.filter((c) => !!c && c.isTextBased()),
      ...(await getAllThreads(guild)),
    ]
    // a forum holds no messages but its threads' thread_of points at its row
    const forums = guildChannels.filter((c) => !!c && c.isThreadOnly())
    await channelMeta.create([
      ...forums.map((c) => ({ id: c.id, threadOf: null })),
      ...channels.map((c) => ({ id: c.id, threadOf: c.isThread() ? c.parentId : null })),
    ])
    for (const channel of channels) {
      backfillJobs.push(backfillChannel(channel))
    }
  }

  await Promise.all(backfillJobs)
  log.info({ messages: messageCount, ms: Date.now() - start }, 'Backfill complete')
}
