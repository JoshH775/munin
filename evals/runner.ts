import 'dotenv/config'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { z } from 'zod'
import { agentLoop } from '../src/ai/agentLoop'
import { assembleContext } from '../src/ai/context'
import { chatTools } from '../src/ai/tools'
import { findUrls } from '../src/urls'
import type { Guild } from 'discord.js'
import { CaseSchema, ConditionSchema, RepliesFileSchema, type Case, type Pack, type RepliesFile } from './schema'
import { randomBytes } from 'node:crypto'
import { dayjs } from '../src/time'

const usage = `Usage: pnpm eval:generate <case> <condition> [options]

  <case>         case name, read from evals/cases/<case>.json
  <condition>    condition name, read from evals/conditions/<condition>.json:
                 { "model": "tencent/Hy4-flash", "effort": "max", "system1": "<text>", "system2": "<text>" }
                 effort defaults to max. system1 and system2 are optional prompt text
                 that replaces system.md and system-2.md
  --replies <n>  replies to generate (default 5)
  --no-live      make web_search and web_extract return Done like every other tool, instead of calling Tavily`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    replies: { type: 'string' },
    live: { type: 'boolean' },
  },
  allowNegative: true,
})

const ArgsSchema = z.object({
  case: z.string('give a case name'),
  condition: z.string('give a condition name'),
  replies: z.coerce.number().int().positive().default(5),
  live: z.boolean().default(true),
})

const opts = ArgsSchema.safeParse({ ...values, case: positionals[0], condition: positionals[1] })
if (!opts.success) {
  throw Error(`${z.prettifyError(opts.error)}\n\n${usage}`)
}
const { case: caseName, condition: conditionName, replies: replyCount, live } = opts.data

const parsedCondition = ConditionSchema.safeParse(
  JSON.parse(readFileSync(`evals/conditions/${conditionName}.json`, 'utf8')),
)
if (!parsedCondition.success) {
  throw Error(`Invalid condition ${conditionName}\n${z.prettifyError(parsedCondition.error)}`)
}
const { model, effort } = parsedCondition.data
const system1 = parsedCondition.data.system1 ?? readFileSync('system.md', 'utf8').trim()
const system2 = parsedCondition.data.system2 ?? readFileSync('system-2.md', 'utf8').trim()

const parsed = CaseSchema.safeParse(
  JSON.parse(readFileSync(`evals/cases/${caseName}.json`, 'utf8')),
)
if (!parsed.success) {
  throw Error(`Invalid case ${caseName}\n${z.prettifyError(parsed.error)}`)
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
  [conditionName]: {
    model,
    effort,
    system1,
    system2,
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
    system1,
    system2,
  })

  // web_extract only opens URLs from a search result or a user's message, as in the handler
  const trustedUrls = new Set(
    testCase.transcript
      .filter((m) => m.role === 'user')
      .flatMap((m) => findUrls(String(m.content))),
  )

  // stub all  tools except web_search and web_extract, which run live unless --no-live,
  // capped at 20 calls per reply so a looping model can't run up Tavily
  let searches = 0
  const tools = chatTools({
    guild: {} as Guild,
    senderId: '1442817365190450001',
    channelId,
    trustedUrls,
  }).map((t) =>
    live && ['web_search', 'web_extract'].includes(t.definition.function.name)
      ? {
          ...t,
          run: async (args: unknown) => (++searches > 20 ? 'Search limit reached' : t.run(args)),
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

  const start = dayjs()
  const res = await agentLoop({
    ...context,
    primary: { model, effort },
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
    ms: dayjs().diff(start),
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