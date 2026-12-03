import 'dotenv/config'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { z } from 'zod'
import { efforts, turn } from '../src/ai'
import { assembleContext } from '../src/ai/context'
import { chatTools } from '../src/ai/tools'
import { findUrls } from '../src/urls'
import type { Client, Guild } from 'discord.js'
import { CaseSchema, RepliesFileSchema, type Case, type Pack, type RepliesFile } from './schema'
import { randomBytes } from 'node:crypto'

const usage = `Usage: pnpm eval:generate <case file> --model <id> --condition-name <name> [options]

  <case file>              case JSON to generate replies for
  --model <id>             DeepInfra model id, such as tencent/Hy4-preview
  --condition-name <name>  condition the replies belong to, such as baseline
  --effort <level>         low, medium, high, xhigh or max (default max)
  --system <file>          system prompt to use in place of system.md
  --replies <n>            replies to generate (default 5)
  --no-live                make web_search and web_extract return Done like every other tool, instead of calling Tavily`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: 'string' },
    effort: { type: 'string' },
    system: { type: 'string' },
    replies: { type: 'string' },
    live: { type: 'boolean' },
    'condition-name': { type: 'string' },
  },
  allowNegative: true,
})

const ArgsSchema = z.object({
  case: z.string('give a case file').endsWith('.json', 'must be a .json file'),
  model: z.string(),
  effort: z.enum(efforts).default('max'),
  system: z
    .string()
    .refine((p) => p.endsWith('.md') || p.endsWith('.txt'), 'must be a .md or .txt file')
    .optional(),
  replies: z.coerce.number().int().positive().default(5),
  live: z.boolean().default(true),
  'condition-name': z.string('define a condition name')
})

const opts = ArgsSchema.safeParse({ ...values, case: positionals[0] })
if (!opts.success) {
  throw Error(`${z.prettifyError(opts.error)}\n\n${usage}`)
}
const { case: casePath, model, effort, system: systemPath, replies: replyCount, live } = opts.data

const parsed = CaseSchema.safeParse(JSON.parse(readFileSync(casePath, 'utf8')))
if (!parsed.success) {
  throw Error(`Invalid case ${casePath}\n${z.prettifyError(parsed.error)}`)
}
const testCase: Case = parsed.data

const outFile = `evals/out/${testCase.name}.replies.json`
let existing: RepliesFile | undefined
if (existsSync(outFile)) {
   existing = RepliesFileSchema.parse(JSON.parse(readFileSync(outFile, 'utf8')))
}

const savedCase = { ...testCase, now: testCase.now.tz().format('YYYY-MM-DD HH:mm') }
if (existing && (!isDeepStrictEqual(existing.case, savedCase) || existing.live !== live)) {
  throw Error(`Case ${testCase.name} or --live differs from what's saved in ${outFile}`)
}

const caseResults = []

for (let i = 0; i < replyCount; i++) {
  const res = await generateReply()
  caseResults.push(res)
}

const conditions: RepliesFile['conditions'] = {
  ...(existing?.conditions ?? {}),
  [opts.data['condition-name']]: {
    model,
    effort,
    system: systemPath ? readFileSync(systemPath, 'utf8') : undefined,
    replies: caseResults,
  },
}

const out: RepliesFile = {
  case: savedCase,
  live,
  conditions,
}

writeFileSync(outFile, JSON.stringify(out, null, 2))

const allReplies = []
for (const condition of Object.values(conditions)) {
  allReplies.push(...condition.replies)
}
writePack(allReplies)

console.log(`Wrote ${replyCount} replies to ${outFile}`)

async function generateReply() {
  const replyId = randomBytes(4).toString('hex')
  const channelId = '1442817365190451234'

  const context = assembleContext({
    channel: { id: channelId, name: testCase.channel },
    ephemeral: false,
    memory: testCase.memory,
    transcript: testCase.transcript,
    now: testCase.now,
    system1: systemPath ? readFileSync(systemPath, 'utf8') : undefined,
  })

  // web_extract only opens URLs from a search result or a user's message, as in the handler
  const trustedUrls = new Set(
    testCase.transcript
      .filter((m) => m.role === 'user')
      .flatMap((m) => findUrls(String(m.content))),
  )

  // stub all  tools except web_search and web_extract, which run live unless --no-live,
  // capped at 10 calls per reply so a looping model can't run up Tavily
  let searches = 0
  const tools = chatTools({
    client: {} as Client,
    guild: {} as Guild,
    senderId: '1442817365190450001',
    channelId,
    trustedUrls,
  }).map((t) =>
    live && ['web_search', 'web_extract'].includes(t.definition.function.name)
      ? {
          ...t,
          run: async (args: unknown) => (++searches > 10 ? 'Search limit reached' : t.run(args)),
        }
      : {
          ...t,
          run: async (args: unknown) => {
            t.schema.parse(args)
            return 'Done'
          },
        },
  )

  const texts: string[] = []
  const toolCalls: { tool: string; args: string; output: string }[] = []

  const res = await turn({
    ...context,
    model,
    effort,
    tools,
    onText: (text) => {
      texts.push(text)
    },
    onToolUse: (tool, outcome) => {
      toolCalls.push({
        tool: tool.function.name,
        args: tool.function.arguments,
        output: outcome.output,
      })
    },
  })

  const out = {
    toolCalls,
    text: texts.join('\n\n'),
    rounds: res.rounds,
    usage: res.usage,
    id: replyId,
  }

  return out
}

function writePack(data: RepliesFile['conditions'][string]['replies']) {
  const { builtFor, now, ...packCase } = testCase
  const pack: Pack = {
    case: { ...packCase, now: now.tz().format('YYYY-MM-DD HH:mm') },
    // sorted by the random ids so the order says nothing about the condition
    replies: data
      .map(({ id, toolCalls, text }) => ({ id, toolCalls, text }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  }
  writeFileSync(`evals/out/${testCase.name}.pack.json`, JSON.stringify(pack, null, 2))
}