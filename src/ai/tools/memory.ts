import { z } from 'zod'
import type { Guild } from 'discord.js'
import { makeTool } from '../makeTool'
import * as memory from '../../repositories/memory'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function readMemoryTool(guild: Guild) {
  return makeTool({
    name: 'read_memory',
    label: (n) => `Read memory from ${plural(n, 'channel')}`,
    description:
      "Read another channel's memory. Your <memory> block already holds this channel's memory and the " +
      'global memory, so reach for this when something kept in another channel bears on what the user ' +
      "is asking, or when they refer to something you may have kept elsewhere, and read it before telling them you don't have something. " +
      "Pass a channel's id from your <memory_index>, or a thread's from channel_tree; a thread shares its channel's memory.",
    inputSchema: z.object({
      channelId: z.string().describe('The id of the channel or thread whose memory to read.'),
    }),
    run: async ({ channelId }) => {
      const channel = await guild.channels.fetch(channelId).catch(() => null)
      if (!channel) {
        throw new Error('No channel or thread with that id. Call channel_tree for the list of ids.')
      }
      const memoryChannel = channel.isThread() ? channel.parent : channel
      const channelMemory = await memory.get(channelId)
      if (!channelMemory?.content.trim()) return `#${memoryChannel?.name} has no memory yet.`
      return `# Memory of #${memoryChannel?.name}\nLast updated ${channelMemory.updated_at.tz().format('D MMMM YYYY')}.\n\n${channelMemory.content.trim()}`
    },
    readsUntrusted: true,
  })
}
