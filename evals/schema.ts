import type OpenAI from 'openai'
import { z } from 'zod'
import { dayjs } from '../src/time'
import { efforts } from '../src/ai/efforts'

export const CaseSchema = z.object({
  name: z.string(),
  kind: z
    .string()
    .describe(
      'A few neutral words on what sort of case it is, like "Shopping lookup", unlike any other case\'s. Public reports label the case with this, so it says nothing about the conversation',
    ),
  channel: z.string(),
  now: z
    .string()
    .transform((s) => dayjs.tz(s))
    .refine((d) => d.isValid(), 'now must be a date and time, like 2026-11-14 10:12'),
  memory: z.string(),
  transcript: z.array(
    z.custom<OpenAI.ChatCompletionMessageParam>(
      (m) => typeof m === 'object' && m !== null && 'role' in m,
    ),
  ),
  builtFor: z.array(z.string()).default([]),
})
export type Case = z.infer<typeof CaseSchema>

// A condition file in evals/conditions/. system1 and system2 replace system.md and system-2.md.
export const ConditionSchema = z.object({
  model: z.string(),
  effort: z.enum(efforts).default('max'),
  system1: z.string().optional(),
  system2: z.string().optional(),
})

// now stays a string so reading a saved case back doesn't turn it into UTC again.
const SavedCaseSchema = CaseSchema.extend({ now: z.string() })

const ReplySchema = z.object({
  id: z.string(),
  toolCalls: z.array(z.object({ tool: z.string(), args: z.string(), output: z.string() })),
  text: z.string(),
  rounds: z.number(),
  usage: z.object({
    input_tokens: z.number(),
    output_tokens: z.number(),
    cache_read_input_tokens: z.number(),
    cost_usd: z.number(),
  }),
  ms: z.number().describe('How long the reply took to generate, or -1 for replies from before it was measured'),
})

// Reply id, then criterion. yes and count appear as the criterion's Scoring cell calls for.
export const ScoresSchema = z.record(
  z.string().describe('Reply id from the pack'),
  z.record(
    z.string().describe('Criterion name as written in the guide'),
    z
      .object({
        yes: z
          .boolean()
          .optional()
          .describe('For a Yes/no criterion, true when the reply has what the criterion counts'),
        count: z
          .number()
          .optional()
          .describe('For a counted criterion, how many instances the reply has'),
        evidence: z
          .array(z.string())
          .describe('Quotes copied word for word from the reply or tool calls that back the score'),
      })
      .refine((s) => s.yes !== undefined || s.count !== undefined, 'Give yes, count or both'),
  ),
)
export type Scores = z.infer<typeof ScoresSchema>

// <case>.replies.json: every condition's replies for one case, and the scores once judged.
export const RepliesFileSchema = z.object({
  case: SavedCaseSchema,
  live: z.boolean(),
  conditions: z.record(
    z.string(),
    ConditionSchema.extend({
      system1: z.string(),
      system2: z.string(),
      replies: z.array(ReplySchema),
    }),
  ),
  scores: ScoresSchema.optional(),
})
export type RepliesFile = z.infer<typeof RepliesFileSchema>

// <case>.pack.json: what the judge sees, with nothing that names a condition or what the case tests.
export const PackSchema = z.object({
  case: SavedCaseSchema.omit({ builtFor: true }),
  replies: z.array(ReplySchema.pick({ id: true, toolCalls: true, text: true })),
})
export type Pack = z.infer<typeof PackSchema>
