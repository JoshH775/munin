import type OpenAI from 'openai'
import { APIError } from 'openai'
import { client } from './index'
import type { Tool } from './makeTool'
import { executeTool, type ToolOutcome } from './executeTool'
import type { Effort } from './efforts'
import { log } from '../logger'

export type ModelChoice = { model: string; effort?: Effort }

export type AgentLoopParams = {
  messages: readonly OpenAI.ChatCompletionMessageParam[]
  system: string
  systemSuffix?: string
  primary: ModelChoice
  fallback?: ModelChoice
  tools?: Tool<any>[]
  maxTokens?: number
  onRoundStart?: () => void
  onToolUse?: (
    tool: OpenAI.ChatCompletionMessageFunctionToolCall,
    outcome: ToolOutcome,
  ) => void | Promise<void>
  onText?: (text: string) => void | Promise<void>
  verify?: (outcomes: ToolOutcome[], response: string) => Promise<boolean>
}

export async function agentLoop(params: AgentLoopParams): Promise<{
  usage: {
    input_tokens: number
    output_tokens: number
    cache_read_input_tokens: number
    cost_usd: number
  }
  rounds: number
  truncated?: boolean
  hitRoundLimit?: boolean
  text?: string
  fellBack: boolean
}> {
  const {
    messages,
    tools = [],
    maxTokens = 65536,
    onToolUse,
    onText,
    onRoundStart,
    primary,
    fallback,
    system,
    systemSuffix,
    verify,
  } = params
  const toolDefinitions = tools.map((t) => t.definition)

  let rounds = 0
  let tainted = false
  let hasRetried = false
  let temperature: number | undefined
  let fellBack = false
  const outcomes: ToolOutcome[] = []
  const totalUsage = {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cost_usd: 0,
  }

  const conversation: OpenAI.ChatCompletionMessageParam[] = [
    { role: 'system' as const, content: system },
    ...(systemSuffix ? [{ role: 'system' as const, content: systemSuffix }] : []),
    ...messages,
  ]

  async function complete(
    request: Omit<OpenAI.ChatCompletionCreateParamsNonStreaming, 'model'>,
  ): Promise<OpenAI.ChatCompletion> {
    const current = fellBack && fallback ? fallback : primary
    try {
      return await client.chat.completions.create({
        ...request,
        model: current.model,
        ...(current.effort && { reasoning_effort: current.effort }),
      })
    } catch (err) {
      const status = err instanceof APIError ? err.status : undefined
      const isBusy = status === 429 || (status ?? 0) >= 500
      if (!isBusy || !fallback || fellBack) throw err

      log.warn(
        { model: primary.model, fallback: fallback.model, status },
        'Chat model busy, falling back',
      )
      fellBack = true
      return complete(request)
    }
  }

  // rounds are API round trips, not conversational turns
  while (rounds < 30) {
    rounds++
    onRoundStart?.()

    const response = await complete({
      messages: conversation,
      max_tokens: maxTokens,
      tools: toolDefinitions,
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

    conversation.push({ role: 'assistant', content: reply.content, tool_calls: reply.tool_calls })

    if (reply.content) {
      const needsVerifying = isFinalRound && verify != null
      const isFlagged = needsVerifying && !(await verify(outcomes, reply.content))
      const shouldRetry = isFlagged && !hasRetried

      if (shouldRetry) {
        log.warn(
          { model: primary.model },
          'Verifier flagged response, regenerating at higher temperature',
        )
        hasRetried = true
        temperature = 1.3
        conversation.pop()
        continue
      }
      if (isFlagged) {
        log.warn({ model: primary.model }, 'Verifier flagged retry, sending with caveat')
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

    if (wasTruncated) log.warn('Hit max_tokens, output truncated')
    if (isFinalRound) {
      return { usage: totalUsage, rounds, truncated: wasTruncated, fellBack, text: reply.content ?? undefined }
    }
    conversation.push(...toolResults)
  }

  log.warn({ rounds }, 'Hit round limit, stopping without a final reply')
  return { usage: totalUsage, rounds, hitRoundLimit: true, fellBack }
}
