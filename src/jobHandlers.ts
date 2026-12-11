import { ChannelType, TextChannel, type Client, type TextThreadChannel } from 'discord.js'
import * as appSettings from './repositories/appSettings'
import * as channelSettings from './repositories/channelSettings'
import * as messages from './repositories/messages'
import * as reminders from './repositories/reminders'
import { log } from './logger'
import { dayjs } from './time'
import type { Dayjs } from 'dayjs'
import { encodeChannel } from './ai/encode'
import { deliverReminder } from './discord/reminders'
import { getAllThreads, snowflakeToDayjs } from './discord/utils'

// Each job finds its own work and catches every item's failure, so one bad item can't stop the rest.

export async function sweepEphemeral(client: Client): Promise<void> {
  for (const channelId of await channelSettings.listEphemeral()) {
    try {
      // a chat still waiting on its encode keeps until the next night, or its notes would miss it
      const unencoded = await messages.listUnencoded(channelId)
      if (unencoded.length) continue

      const channel = await client.channels.fetch(channelId)
      if (!channel || !channel.isTextBased() || channel.isDMBased()) continue

      let cleared = 0

      // bulkDelete takes 100 at most, so keep going until a batch comes back short
      while (true) {
        const deleted = await channel.bulkDelete(100, true)
        await messages.deleteMany([...deleted.keys()])
        cleared += deleted.size
        if (deleted.size < 100) break
      }
      if (cleared) log.info({ channelId, cleared }, 'Swept ephemeral channel')
    } catch (err) {
      log.error({ err, channelId }, 'Ephemeral sweep failed for channel')
    }
  }
}

export async function dispatchReminders(client: Client): Promise<void> {
  for (const reminder of await reminders.listDue()) {
    try {
      await deliverReminder(client, reminder)
    } catch (err) {
      // Left pending, so the next poll retries it.
      log.error({ err, reminderId: reminder.id }, 'Reminder delivery failed')
    }
  }
}

// channels whose sweep failed, and when to try again; the watermark stays put so nothing is lost
const sweepRetryAfter = new Map<string, Dayjs>()

export async function sweepMemory(client: Client): Promise<void> {
  // the cache holds channels and threads, archived ones included, kept current by gateway events
  const channels = [...client.guilds.cache.values()]
    .flatMap((guild) => [...guild.channels.cache.values()])
    .filter((c): c is TextChannel | TextThreadChannel => c.isTextBased() && !c.isDMBased())

  const ready = channels.filter((c) => !sweepRetryAfter.get(c.id)?.isAfter(dayjs())) // failed recently, backing off
  const due = await messages.listChannelsToEncode(ready.map((c) => c.id))
  const targets = ready.filter((c) => due.includes(c.id))

  let remaining = targets.length // encodes still to finish this run, for the log
  for (let i = 0; i < targets.length; i += 5) {
    await Promise.all(
      targets.slice(i, i + 5).map(async (c) => {
        try {
          await encodeChannel(c, client)
          sweepRetryAfter.delete(c.id)
          log.info({ channelId: c.id, channelName: c.name, remaining: --remaining }, 'Channel encoded')
        } catch (err) {
          remaining--
          sweepRetryAfter.set(c.id, dayjs().add(1, 'hour'))
          log.error(
            { err, channelId: c.id, channelName: c.name },
            'Encoding failed, retrying in an hour',
          )
        }
      }),
    )
  }
}

export async function archiveQuietChannels(client: Client): Promise<void> {
  const { archive_category_id: archiveId } = await appSettings.get()
  if (archiveId === null) return

  const monthAgo = dayjs().subtract(30, 'days')
  for (const guild of client.guilds.cache.values()) {
    const hasArchive = guild.channels.cache.get(archiveId)?.type === ChannelType.GuildCategory
    if (!hasArchive) continue

    const threads = await getAllThreads(guild)
    const liveChannels = guild.channels.cache.filter(
      (c): c is TextChannel => c.type === ChannelType.GuildText && c.parentId !== archiveId,
    )
    for (const channel of liveChannels.values()) {
      try {
        const ownThreads = threads.filter((t) => t.parentId === channel.id)
        const isChannelOld = snowflakeToDayjs(channel.lastMessageId ?? channel.id).isBefore(
          monthAgo,
        )
        const areThreadsOld = ownThreads.every((t) =>
          snowflakeToDayjs(t.lastMessageId ?? t.id).isBefore(monthAgo),
        )
        if (isChannelOld && areThreadsOld) {
          await channel.setParent(archiveId, { lockPermissions: false })
          log.info({ channelId: channel.id, channelName: channel.name }, 'Archived quiet channel')
        }
      } catch (err) {
        log.error({ err, channelId: channel.id }, 'Archiving failed for channel')
      }
    }
  }
}
