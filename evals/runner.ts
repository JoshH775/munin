import 'dotenv/config'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { efforts, turn } from '../src/ai'
import { assembleContext } from '../src/ai/context'
import { chatTools } from '../src/ai/tools'
import { findUrls } from '../src/urls'
import type { Client, Guild } from 'discord.js'
import { CaseSchema, RunFileSchema, type Case, type Pack, type RunFile } from './schema'
import { randomBytes } from 'node:crypto'

const usage = `Usage: pnpm eval:run --case <file> --model <id> --condition <name> [options]

  --case <file>       case JSON to run
  --model <id>        DeepInfra model id, such as tencent/Hy4-preview
  --condition <name>  condition the runs belong to, such as baseline
  --effort <level>    low, medium, high, xhigh or max (default max)
  --system <file>     system prompt to use in place of system.md
  --runs <n>          replies to generate (default 5)
  --live              run web_search and web_extract against Tavily; without it they return Done like every other tool`

const { values } = parseArgs({
  options: {
    case: { type: 'string' },
    model: { type: 'string' },
    effort: { type: 'string' },
    system: { type: 'string' },
    runs: { type: 'string' },
    live: { type: 'boolean' },
    condition: { type: 'string' },
  },
})

const ArgsSchema = z.object({
  case: z.string().endsWith('.json', 'must be a .json file'),
  model: z.string(),
  effort: z.enum(efforts).default('max'),
  system: z
    .string()
    .refine((p) => p.endsWith('.md') || p.endsWith('.txt'), 'must be a .md or .txt file')
    .optional(),
  runs: z.coerce.number().int().positive().default(5),
  live: z.boolean().default(false),
  condition: z.string('define a condition name')
})

const opts = ArgsSchema.safeParse(values)
if (!opts.success) {
  throw Error(`${z.prettifyError(opts.error)}\n\n${usage}`)
}
const { case: casePath, model, effort, system: systemPath, runs, live } = opts.data

const parsed = CaseSchema.safeParse(JSON.parse(readFileSync(casePath, 'utf8')))
if (!parsed.success) {
  throw Error(`Invalid case ${casePath}\n${z.prettifyError(parsed.error)}`)
}
const testCase: Case = parsed.data

const caseResults = []

for (let i = 0; i < runs; i++) {
  const res = await runCase()
  caseResults.push(res)
}

const outFile = `evals/out/${testCase.name}.runs.json`
let existing: RunFile | undefined
if (existsSync(outFile)) {
   existing = RunFileSchema.parse(JSON.parse(readFileSync(outFile, 'utf8')))
}

if (existing) {
  const oldCase = existing.case
  if (oldCase.name !== testCase.name || oldCase.memory !== testCase.memory || oldCase.transcript.length !== testCase.transcript.length || oldCase.channel !== testCase.channel || oldCase.memory !== testCase.memory) {
    throw Error(`Case ${testCase.name} differs from saved case in ${outFile}`)
  }
}

const conditions: RunFile['conditions'] = {
  ...(existing?.conditions ?? {}),
  [opts.data.condition]: {
    model,
    effort,
    system: systemPath ? readFileSync(systemPath, 'utf8') : undefined,
    runs: caseResults,
  },
}

const out: RunFile = {
  case: {...testCase, now: testCase.now.tz().format('YYYY-MM-DD HH:mm') },
  live,
  conditions,
}

writeFileSync(outFile, JSON.stringify(out, null, 2))

const allRuns = []
for (const condition of Object.values(conditions)) {
  allRuns.push(...condition.runs)
}
writePack(allRuns)

console.log(`Wrote ${runs} runs to ${outFile}`)

async function runCase() {
  const runId = randomBytes(8).toString('hex')
  const channelId = '1442817365190451234'

  const context = assembleContext({
    channel: { id: channelId, name: testCase.channel },
    ephemeral: false,
    memory: testCase.memory,
    transcript: testCase.transcript,
    now: testCase.now,
    system: systemPath ? readFileSync(systemPath, 'utf8') : undefined,
  })

  // web_extract only opens URLs from a search result or a user's message, as in the handler
  const trustedUrls = new Set(
    testCase.transcript
      .filter((m) => m.role === 'user')
      .flatMap((m) => findUrls(String(m.content))),
  )

  // stub all  tools except web_search and web_extract, which can be run live with --live
  const tools = chatTools({
    client: {} as Client,
    guild: {} as Guild,
    senderId: '1442817365190450001',
    channelId,
    trustedUrls,
  }).map((t) =>
    live && ['web_search', 'web_extract'].includes(t.definition.function.name)
      ? t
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
    reply: texts.join('\n\n'),
    rounds: res.rounds,
    usage: res.usage,
    id: runId,
  }

  return out
}

function writePack(data: Awaited<ReturnType<typeof runCase>>[]) {
  const { builtFor, now, ...packCase } = testCase
  const pack: Pack = {
    case: { ...packCase, now: now.tz().format('YYYY-MM-DD HH:mm') },
    // sorted by the random ids so the order says nothing about the condition
    replies: data
      .map(({ id, toolCalls, reply }) => ({ id, toolCalls, reply }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  }
  writeFileSync(`evals/out/${testCase.name}.pack.json`, JSON.stringify(pack, null, 2))
}