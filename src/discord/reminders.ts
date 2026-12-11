import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Client } from 'discord.js'
import type { Selectable } from 'kysely'
import type { Reminders } from '../db/types'
import * as reminders from '../repositories/reminders'
import { log } from '../logger'

export async function deliverReminder(
  client: Client,
  reminder: Selectable<Reminders>,
): Promise<void> {
  if (!reminder.channel_id) {
    log.warn({ reminderId: reminder.id }, 'Reminder has no channel')
    return
  }
  const channel = await client.channels.fetch(reminder.channel_id)
  if (!channel || !channel.isTextBased() || channel.isDMBased()) {
    log.warn(
      { reminderId: reminder.id, channelId: reminder.channel_id },
      'Reminder channel unavailable',
    )
    return
  }

  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`reminder_ack:${reminder.id}`)
      .setLabel('Got it')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`reminder_snooze_5min:${reminder.id}`)
      .setLabel('Snooze 5 min')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`reminder_snooze_1hr:${reminder.id}`)
      .setLabel('Snooze 1 hour')
      .setStyle(ButtonStyle.Secondary),
  )
  // Flat text, not an embed: push notifications show `content` and would otherwise be blank.
  await channel.send({
    content: `⏰ **Reminder**\n${reminder.content}${reminder.target ? `\n<@${reminder.target}>` : ''}`,
    components: [buttons],
  })
  await reminders.markSent(reminder.id)
  log.info({ reminderId: reminder.id }, 'Reminder delivered')
}
