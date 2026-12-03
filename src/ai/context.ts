import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type OpenAI from 'openai'
import type { Dayjs } from 'dayjs'
import type { TurnParams } from './index'

export const system1 = readFileSync(
  fileURLToPath(new URL('../../system.md', import.meta.url)),
  'utf8',
).trim()
export const system2 = readFileSync(
  fileURLToPath(new URL('../../system-2.md', import.meta.url)),
  'utf8',
).trim()

type ChannelInfo = { id: string; name: string }

// System 1 sits before the conversation and is cached: system.md, then the channel and memory.
// System 2 (a prompt file) and system 3 (runtime facts) share one message after it.
export function assembleContext(p: {
  channel: ChannelInfo
  parent?: ChannelInfo | null // set when the channel is a thread
  ephemeral?: boolean
  memory: string
  transcript: OpenAI.ChatCompletionMessageParam[]
  now: Dayjs
  system1?: string // replaces system.md
  system2?: string // replaces system-2.md
}): Pick<TurnParams, 'system' | 'systemSuffix' | 'messages'> {
  const systemSuffix = [
    p.parent
      ? `You are in ${p.channel.name} (id ${p.channel.id}), a thread of #${p.parent.name} (id ${p.parent.id}).`
      : `You are in #${p.channel.name} (id ${p.channel.id}).`,
    p.ephemeral &&
      "This channel is ephemeral: its messages are deleted at 4am each night, but your notes on what's said here are kept like any other channel's.",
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
