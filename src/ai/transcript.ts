import type { Selectable } from 'kysely'
import type { Dayjs } from 'dayjs'
import type OpenAI from 'openai'
import type { Attachments, Messages, ToolLog } from '../db/types'

type Entry =
  | { type: 'message'; at: Dayjs; groupId: string; message: Selectable<Messages> }
  | { type: 'call'; at: Dayjs; groupId: string; call: Selectable<ToolLog> }


export function toChatTranscript(
  messages: Selectable<Messages>[],
  calls: Selectable<ToolLog>[],
  attachments: Selectable<Attachments>[],
): OpenAI.ChatCompletionMessageParam[] {

  const chat = messages.filter((m) => {
    const hasFiles = attachments.some((a) => a.message_id === m.id)
    return m.kind === 'chat' && (m.content.trim() || hasFiles)
  })
  const entries = [
    ...chat.map((m): Entry => ({
      type: 'message',
      at: m.sent_at,
      // no round: a user's message, or a reply from before round_id
      groupId: m.round_id ?? m.id,
      message: m,
    })),
    ...calls.map((c): Entry => ({
      type: 'call',
      // created_at is written once the call returns, so this is when it started
      at: c.created_at.subtract(c.duration_ms, 'ms'),
      groupId: c.round_id,
      call: c,
    })),
  ].sort((a, b) => a.at.valueOf() - b.at.valueOf())
  const recentCallIds = new Set(calls.slice(-10).map((c) => c.id))

  const entriesByGroup = Map.groupBy(entries, (e) => e.groupId)

  const transcript: OpenAI.ChatCompletionMessageParam[] = []
  for (const group of entriesByGroup.values()) {
    const groupMessages = group.filter((e) => e.type === 'message').map((e) => e.message)
    const groupCalls = group.filter((e) => e.type === 'call').map((e) => e.call)
    // rejoins a reply splitForDiscord split
    const text = groupMessages
      .map((m) => m.content)
      .join('')
      .replaceAll('\u200B\n', '\n')
    const files = attachments.filter((a) => groupMessages.some((m) => m.id === a.message_id))
    const fileLines = files.map(
      (f) =>
        `[attachment: ${f.name} (${f.content_type}), messageId ${f.message_id}, attachmentId ${f.id}]`,
    )
    const content = [text, ...fileLines].filter(Boolean).join('\n')

    const isFromUser = groupMessages.some((m) => m.user_id !== process.env.DISCORD_BOT_ID)
    const isTextOnly = groupCalls.length === 0

    if (isFromUser) transcript.push({ role: 'user', content })
    else if (isTextOnly) transcript.push({ role: 'assistant', content })
    else {
      const toolCalls: OpenAI.ChatCompletionMessageToolCall[] = []
      const results: OpenAI.ChatCompletionToolMessageParam[] = []
      for (const call of groupCalls) {
        const output = call.output ?? ''
        const keptInFull = recentCallIds.has(call.id) || output.length <= 500
        toolCalls.push({
          id: `call_${call.id}`,
          type: 'function',
          function: { name: call.tool, arguments: JSON.stringify(call.input) },
        })
        results.push({
          role: 'tool',
          tool_call_id: `call_${call.id}`,
          content: keptInFull
            ? output
            : `${output.slice(0, 500)}… [cut short, tool_log id ${call.id} has the full result]`,
        })
      }
      transcript.push(
        { role: 'assistant', content: content || null, tool_calls: toolCalls },
        ...results,
      )
    }
  }
  return transcript
}
