import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type OpenAI from 'openai'
import type { Dayjs } from 'dayjs'
import type { AgentLoopParams } from './agentLoop'

const system1 = readFileSync(
  fileURLToPath(new URL('../../system.md', import.meta.url)),
  'utf8',
).trim()
const system2 = readFileSync(
  fileURLToPath(new URL('../../system-2.md', import.meta.url)),
  'utf8',
).trim()

type ChannelInfo = { id: string; name: string }

// System 1 sits before the conversation and is cached: system.md, then the channel and memory.
// System 2 (a prompt file) and system 3 (runtime facts) share one message after it.
export function assembleContext(p: {
  channel: ChannelInfo
  parent?: ChannelInfo | null
  ephemeral?: boolean
  memoryIndex?: Record<string, { name: string; description: string }>
  memory: string
  transcript: OpenAI.ChatCompletionMessageParam[]
  now: Dayjs
  system1?: string
  system2?: string
}): Pick<AgentLoopParams, 'system' | 'systemSuffix' | 'messages'> {
  const systemSuffix = [
    p.parent
      ? `You are in ${p.channel.name} (id ${p.channel.id}), a thread of #${p.parent.name} (id ${p.parent.id}).`
      : `You are in #${p.channel.name} (id ${p.channel.id}).`,
    p.ephemeral &&
      "This channel is ephemeral: its messages are deleted at 4am each night, but what's said here still goes into your memory like any other channel's.",
    p.memoryIndex &&
      `<memory_index>\n${JSON.stringify(p.memoryIndex, null, 2)}\n</memory_index>`,
    p.memory.trim() && `<memory>\n${p.memory}\n</memory>`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    system: p.system1 ?? system1,
    systemSuffix,
    messages: [
      ...p.transcript,
      {
        role: 'system',
        content: [
          p.system2 ?? system2,
          `The current date and time is ${p.now.tz().format('dddd D MMMM YYYY HH:mm')}, London time.`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
  }
}
