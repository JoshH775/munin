import type OpenAI from 'openai'
import { client } from './index'
import type { Tool } from './makeTool'
import { executeTool, type ToolOutcome } from './executeTool'
import type { Effort } from './efforts'
import { log } from '../logger'

export type TurnParams = {
  messages: readonly OpenAI.ChatCompletionMessageParam[]
  system: string | (() => string)
  // per-run/per-user text that sits after the cached static system block
  systemSuffix?: string
  model: string
  tools?: Tool<any>[]
  maxTokens?: number
  effort?: Effort
  onRoundStart?: () => void
  onToolUse?: (
    tool: OpenAI.ChatCompletionMessageFunctionToolCall,
    outcome: ToolOutcome,
  ) => void | Promise<void>
  onText?: (text: string) => void | Promise<void>
  onThinking?: () => void
  verify?: (outcomes: ToolOutcome[], response: string) => Promise<boolean>
}

export async function turn(params: TurnParams): Promise<{
  messages: OpenAI.ChatCompletionMessageParam[]
  usage: {
    input_tokens: number
    output_tokens: number
    cache_read_input_tokens: number
    cost_usd: number
  }
  rounds: number
  truncated?: boolean
}> {
  const {
    messages,
    tools = [],
    onToolUse,
    onText,
    onThinking,
    onRoundStart,
    model,
    maxTokens = 16384,
    effort,
    system,
    systemSuffix,
    verify,
  } = params
  const toolDefinitions = tools.map((t) => t.definition)

  let rounds = 0
  let tainted = false
  let hasRetried = false
  let temperature: number | undefined
  const outcomes: ToolOutcome[] = []
  const totalUsage = {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cost_usd: 0,
  }

  const conversation: OpenAI.ChatCompletionMessageParam[] = [
    { role: 'system' as const, content: system instanceof Function ? system() : system },
    ...(systemSuffix ? [{ role: 'system' as const, content: systemSuffix }] : []),
    ...messages,
  ]

  // rounds are API round trips, not conversational turns
  while (rounds < 30) {
    rounds++
    onRoundStart?.()

    const response = await client.chat.completions.create({
      messages: conversation,
      model: model,
      max_tokens: maxTokens,
      tools: toolDefinitions,
      ...(effort && { reasoning_effort: effort }),
      ...(temperature != null && { temperature }),
      tool_choice: 'auto',
    })

    const usage = response.usage
    totalUsage.input_tokens += usage?.prompt_tokens ?? 0
    totalUsage.output_tokens += usage?.completion_tokens ?? 0
    totalUsage.cache_read_input_tokens += usage?.prompt_tokens_details?.cached_tokens ?? 0
    // DeepInfra's own figure for the response, cache discount included; not in the OpenAI types
    totalUsage.cost_usd += (usage as { estimated_cost?: number } | undefined)?.estimated_cost ?? 0

    const [choice] = response.choices
    const reply = choice.message
    const isFinalRound = choice.finish_reason !== 'tool_calls'
    const wasTruncated = choice.finish_reason === 'length'
    const didThink = 'reasoning_content' in reply && Boolean(reply.reasoning_content)

    conversation.push({ role: 'assistant', content: reply.content, tool_calls: reply.tool_calls })
    if (didThink) onThinking?.()

    if (reply.content) {
      const needsVerifying = isFinalRound && verify != null
      const isFlagged = needsVerifying && !(await verify(outcomes, reply.content))
      const shouldRetry = isFlagged && !hasRetried

      if (shouldRetry) {
        // Regenerate from the tool results already gathered, hotter, without re-running tools.
        log.warn({ model }, 'Verifier flagged response, regenerating at higher temperature')
        hasRetried = true
        temperature = 1.3
        conversation.pop()
        continue
      }
      if (isFlagged) {
        log.warn({ model }, 'Verifier flagged retry, sending with caveat')
        await onText?.(
          reply.content +
            "\n\n-# Couldn't verify the specifics above against my sources, so treat the exact figures with caution.",
        )
      } else {
        await onText?.(reply.content)
      }
    }

    const toolResults: OpenAI.ChatCompletionMessageParam[] = []
    for (const toolCall of reply.tool_calls ?? []) {
      if (toolCall.type !== 'function') {
        log.warn({ toolCall }, 'Unexpected tool call type')
        continue
      }
      const outcome = await executeTool(tools, toolCall, tainted)
      await onToolUse?.(toolCall, outcome)
      outcomes.push(outcome)
      toolResults.push({ role: 'tool', tool_call_id: toolCall.id, content: outcome.output })
      tainted ||= outcome.tainted
    }

    if (wasTruncated) log.warn({ maxTokens }, 'Hit max_tokens, output truncated')
    if (isFinalRound) {
      return { messages: conversation, usage: totalUsage, rounds, truncated: wasTruncated }
    }
    conversation.push(...toolResults)
  }

  return { messages: conversation, usage: totalUsage, rounds }
}
