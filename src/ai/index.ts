import 'dotenv/config'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ToolOutcome } from './executeTool'
import { log } from '../logger'
import OpenAI from 'openai'
import z from 'zod'
import { dayjs } from '../time'

export const client = new OpenAI({
  apiKey: process.env.DEEPINFRA_API_KEY,
  baseURL: 'https://api.deepinfra.com/v1/openai',
})

const verifierSystem = readFileSync(
  fileURLToPath(new URL('./verifier.md', import.meta.url)),
  'utf8',
).trim()

const viewImageSystem = readFileSync(
  fileURLToPath(new URL('./viewImage.md', import.meta.url)),
  'utf8',
).trim()

export { efforts, type Effort } from './efforts'

export async function verify(outcomes: ToolOutcome[], response: string): Promise<boolean> {
  const VerifierSchema = z.object({
    reason: z.string(),
    passed: z.boolean(),
  })

  const outputs = outcomes
    .map((o) => o.output)
    .filter(Boolean)
    .join('\n\n---\n\n')
  if (!outputs) return true

  const start = dayjs()
  try {
    const res = await client.chat.completions.create({
      model: 'deepseek-ai/DeepSeek-V4-Flash-0731',
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'verdict', strict: true, schema: VerifierSchema.toJSONSchema() },
      },
      messages: [
        {
          role: 'system',
          content: verifierSystem,
        },
        {
          role: 'user',
          content: `<tool_outputs>\n${outputs}\n</tool_outputs>\n\n<response>\n${response}\n</response>`,
        },
      ],
    })

    const raw = res.choices[0].message.content ?? ''
    const parsed = VerifierSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      log.warn(
        { raw: raw.slice(0, 300), ms: dayjs().diff(start) },
        'Verifier returned unexpected shape',
      )
      return true
    }
    const { passed, reason } = parsed.data
    log.info({ passed, reason, ms: dayjs().diff(start) }, 'Verifier verdict')
    return passed
  } catch (err) {
    log.error({ err, ms: dayjs().diff(start) }, 'Verifier failed')
    return true
  }
}

export async function nameThread(message: string): Promise<string> {
  const res = await client.chat.completions.create({
    model: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
    temperature: 0,
    max_tokens: 20,
    messages: [
      {
        role: 'system',
        content:
          'You title chat threads. Reply with only a 2 to 5 word kebab-case title for the message, like buttermilk-substitutes. Never answer the message.',
      },
      { role: 'user', content: `<message>\n${message.slice(0, 1000)}\n</message>` },
    ],
  })
  return res.choices[0].message.content!.trim()
}

export async function listModelIds(): Promise<string[]> {
  const res = await client.models.list()
  return res.data.filter((m: any) => m.metadata?.tags?.includes('chat')).map((m) => m.id)
}

export async function viewImage(imageUrl: string, question: string): Promise<string> {
  const res = await client.chat.completions.create({
    model: 'tencent/Hy4.1-flash',
    // with no effort set it doesn't reason, and states things that aren't in the image
    reasoning_effort: 'high',
    messages: [
      { role: 'system', content: viewImageSystem },
      {
        role: 'user',
        content: [
          { type: 'text', text: question },
          { type: 'image_url', image_url: { url: imageUrl } },
        ],
      },
    ],
  })

  const answer = res.choices[0].message.content
  if (!answer) {
    throw new Error('No answer came back about the image.')
  }
  return answer.trim()
}
