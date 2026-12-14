import {
  ChannelType,
  type ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
  SnowflakeUtil,
} from 'discord.js'
import { efforts, type Effort } from '../ai'
import * as memory from '../repositories/memory'
import * as channelSettings from '../repositories/channelSettings'
import * as messages from '../repositories/messages'
import * as appSettings from '../repositories/appSettings'
import { log } from '../logger'
import { parseTime } from '../time'

const config = new SlashCommandBuilder()
  .setName('config')
  .setDescription('View or set the app-wide model, effort and archive category')
  .addStringOption((o) =>
    o
      .setName('model')
      .setDescription('Set the app-wide chat model')
      // chat models compared in evals/reports
      .addChoices(
        ...[
          'tencent/Hy4-flash',
          'tencent/Hy4',
          'deepseek-ai/DeepSeek-V4.1-Flash',
          'zai-org/GLM-5.3',
          'zai-org/GLM-5.2',
          'moonshotai/Kimi-K3.1-Pro',
          'Qwen/Qwen4-35B-A3B',
        ].map((id) => ({
          name: id,
          value: id,
        })),
      ),
  )
  .addStringOption((o) =>
    o
      .setName('effort')
      .setDescription('Set the app-wide effort')
      .addChoices(...efforts.map((e) => ({ name: e, value: e }))),
  )
  .addChannelOption((o) =>
    o
      .setName('archive')
      .setDescription('Set the category quiet channels get archived into')
      .addChannelTypes(ChannelType.GuildCategory),
  )
  .addBooleanOption((o) =>
    o
      .setName('clear-archive')
      .setDescription('Unset the archive category, so nothing gets archived'),
  )

const memoryCommand = new SlashCommandBuilder()
  .setName('memory')
  .setDescription("View this channel's memory")

const mute = new SlashCommandBuilder().setName('mute').setDescription('Mute munin in this channel')

const unmute = new SlashCommandBuilder()
  .setName('unmute')
  .setDescription('Unmute munin in this channel')

const ephemeral = new SlashCommandBuilder()
  .setName('ephemeral')
  .setDescription(
    'Toggle this channel as ephemeral (messages clear at 4am each night, munin still keeps notes)',
  )

const clear = new SlashCommandBuilder()
  .setName('clear')
  .setDescription('Delete the last N messages in this channel')
  .addIntegerOption((o) =>
    o
      .setName('count')
      .setDescription('How many recent messages to delete')
      .setMinValue(1)
      .setMaxValue(100),
  )
  .addStringOption((o) =>
    o
      .setName('since')
      .setDescription('Delete everything after a London time (2026-09-14 13:00) or a message id'),
  )

const commands = [config, memoryCommand, mute, unmute, ephemeral, clear]

export async function handleConfigInteraction(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const model = interaction.options.getString('model')
  const effort = interaction.options.getString('effort')
  const archive = interaction.options.getChannel('archive', false, [ChannelType.GuildCategory])
  const clearArchive = interaction.options.getBoolean('clear-archive') ?? false

  const isViewOnly = model === null && effort === null && archive === null && !clearArchive
  if (isViewOnly) {
    const parentChannelId = interaction.channel?.isThread() ? interaction.channel.parentId : null
    await channelSettings.create([
      ...(parentChannelId ? [{ id: parentChannelId, threadOf: null }] : []),
      { id: interaction.channelId, threadOf: parentChannelId },
    ])
    const [app, s] = await Promise.all([appSettings.get(), channelSettings.get(interaction.channelId)])
    const archiveId = app.archive_category_id
    const archiveCategory = archiveId ? interaction.guild?.channels.cache.get(archiveId) : undefined
    const archiveLabel =
      archiveId === null ? '_None set_' : (archiveCategory?.name ?? '_Deleted category_')
    const embed = new EmbedBuilder()
      .setTitle('Settings')
      .setColor(0x1e2547)
      .addFields(
        { name: 'Model', value: `\`${app.chat_model}\``, inline: true },
        { name: 'Effort', value: `\`${app.effort}\``, inline: true },
        { name: 'Replies here', value: s.enabled ? 'On' : 'Muted', inline: true },
        { name: 'Ephemeral', value: s.ephemeral ? 'Yes' : 'No', inline: true },
        { name: 'Archive category', value: archiveLabel, inline: true },
      )
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
    return
  }

  const patch: { chat_model?: string; effort?: Effort; archive_category_id?: string | null } = {}
  const changes: string[] = []
  if (model !== null) {
    patch.chat_model = model
    changes.push(`model → \`${model}\``)
  }
  if (effort !== null) {
    patch.effort = effort as Effort
    changes.push(`effort → \`${effort}\``)
  }
  if (clearArchive) {
    patch.archive_category_id = null
    changes.push('archive category → none')
  } else if (archive !== null) {
    patch.archive_category_id = archive.id
    changes.push(`archive category → \`${archive.name}\``)
  }

  await appSettings.update(patch)
  await interaction.reply({
    content: `Updated ${changes.join(', ')}.`,
    flags: MessageFlags.Ephemeral,
  })
}

export async function handleMemoryInteraction(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const parentChannelId = interaction.channel?.isThread() ? interaction.channel.parentId : null
  const text = (await memory.resolve(interaction.channelId, parentChannelId)).trim()
  const embed = new EmbedBuilder()
    .setTitle('Memory')
    .setDescription(
      text ? (text.length > 4096 ? `${text.slice(0, 4095)}…` : text) : '_No memory yet._',
    )
    .setColor(0x1e2547)
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
}

export async function handleMuteInteraction(interaction: ChatInputCommandInteraction) {
  await channelSettings.setMuted(interaction.channelId, true)
  log.info({ channelId: interaction.channelId }, 'Munin muted in channel')
  await interaction.reply({
    content: 'Munin muted in this channel.',
    flags: MessageFlags.Ephemeral,
  })
}

export async function handleUnmuteInteraction(interaction: ChatInputCommandInteraction) {
  await channelSettings.setMuted(interaction.channelId, false)
  log.info({ channelId: interaction.channelId }, 'Munin unmuted in channel')
  await interaction.reply({
    content: 'Munin unmuted in this channel.',
    flags: MessageFlags.Ephemeral,
  })
}

export async function handleEphemeralInteraction(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const on = await channelSettings.toggleEphemeral(interaction.channelId)
  log.info(
    { channelId: interaction.channelId, ephemeral: on },
    `Channel ${on ? 'now' : 'no longer'} ephemeral`,
  )
  await interaction.reply({
    content: on
      ? "This channel is now ephemeral. Messages clear at 4am each night, and munin still keeps notes on what's said here."
      : 'This channel is no longer ephemeral.',
    flags: MessageFlags.Ephemeral,
  })
}

// Discord ids encode their own timestamp, so a time converts to an id usable as an `after` cursor.
function toSnowflake(since: string): string | null {
  if (/^\d{17,20}$/.test(since)) return since
  const t = parseTime(since)
  return t.isValid() ? SnowflakeUtil.generate({ timestamp: t.valueOf() }).toString() : null
}

export async function handleClearInteraction(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const count = interaction.options.getInteger('count') ?? 100
  const since = interaction.options.getString('since')
  const channel = interaction.channel
  if (!channel || !channel.isTextBased() || channel.isDMBased()) {
    await interaction.reply({
      content: 'I can only clear a server text channel.',
      flags: MessageFlags.Ephemeral,
    })
    return
  }

  let asked = count
  let deleted
  if (since) {
    const after = toSnowflake(since)
    if (!after) {
      await interaction.reply({
        content: `I couldn't read "${since}" as a time or a message id.`,
        flags: MessageFlags.Ephemeral,
      })
      return
    }
    const found = await channel.messages.fetch({ after, limit: 100 })
    asked = found.size
    deleted = await channel.bulkDelete(found, true)
  } else {
    deleted = await channel.bulkDelete(count, true)
  }

  await messages.deleteMany([...deleted.keys()])
  log.info({ channelId: channel.id, deleted: deleted.size }, 'Cleared messages')
  await interaction.reply({
    content:
      `Deleted ${deleted.size} message${deleted.size === 1 ? '' : 's'}.` +
      (deleted.size < asked ? " (Messages older than 14 days can't be bulk-deleted.)" : ''),
    flags: MessageFlags.Ephemeral,
  })
}

export async function registerCommands(client: Client): Promise<void> {
  const json = commands.map((c) => c.toJSON())
  for (const guild of client.guilds.cache.values()) await guild.commands.set(json)
  log.info(
    { guilds: client.guilds.cache.size, commands: commands.length },
    'Slash commands registered',
  )
}
