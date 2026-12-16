import { ChannelType, TextChannel, type Client } from 'discord.js'
import * as appSettings from './repositories/appSettings'
import * as channelMeta from './repositories/channelMeta'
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
  for (const channelId of await channelMeta.listEphemeral()) {
    try {
      // a chat still waiting on its encode keeps until the next night, or its memory would miss it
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
  for (const { channel_id } of await channelMeta.list()) {
    const channel = client.channels.cache.get(channel_id)
    const isGuildText = channel?.isTextBased() && !channel.isDMBased()
    const isBackingOff = sweepRetryAfter.get(channel_id)?.isAfter(dayjs())
    if (!isGuildText || isBackingOff) continue

    try {
      await encodeChannel(channel)
      sweepRetryAfter.delete(channel_id)
    } catch (err) {
      sweepRetryAfter.set(channel_id, dayjs().add(1, 'hour'))
      log.error(
        { err, channelId: channel_id, channelName: channel.name },
        'Encoding failed, retrying in an hour',
      )
    }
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
