import 'dotenv/config'
import type OpenAI from 'openai'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { efforts, turn } from '../src/ai'
import { dayjs } from '../src/time'
import { assembleContext } from '../src/ai/context'
import { chatTools } from '../src/ai/tools'
import { findUrls } from '../src/urls'
import type { Client, Guild } from 'discord.js'

const CaseSchema = z.object({
  name: z.string(),
  channel: z.string(),
  now: z
    .string()
    .transform((s) => dayjs.tz(s))
    .refine((d) => d.isValid(), 'now must be a date and time, like 2026-11-14 10:12'),
  memory: z.string(),
  transcript: z.array(
    z.custom<OpenAI.ChatCompletionMessageParam>((m) => typeof m === 'object' && m !== null && 'role' in m),
  ),
  builtFor: z.array(z.string()).default([]),
})
type Case = z.infer<typeof CaseSchema>

const usage = `Usage: pnpm eval-run --case <file> --model <id> [options]

  --case <file>     case JSON to run
  --model <id>      DeepInfra model id, such as tencent/Hy4-preview
  --effort <level>  low, medium, high, xhigh or max (default xhigh)
  --system <file>   system prompt to use in place of system.md
  --runs <n>        replies to generate (default 5)
  --live            run web_search and web_extract against Tavily; without it they return Done like every other tool
  --out <file>      file to write the replies to (default evals/out/<case name>.<model>@<effort>[.<system>][.live].<datetime>.json)`

const { values } = parseArgs({
  options: {
    case: { type: 'string' },
    model: { type: 'string' },
    effort: { type: 'string' },
    system: { type: 'string' },
    runs: { type: 'string' },
    live: { type: 'boolean' },
    out: { type: 'string' },
  },
})

const ArgsSchema = z.object({
  case: z.string().endsWith('.json', 'must be a .json file'),
  model: z.string(),
  effort: z.enum(efforts).default('xhigh'),
  system: z
    .string()
    .refine((p) => p.endsWith('.md') || p.endsWith('.txt'), 'must be a .md or .txt file')
    .optional(),
  runs: z.coerce.number().int().positive().default(5),
  live: z.boolean().default(false),
  out: z.string().optional(),
})


const opts = ArgsSchema.safeParse(values)
if (!opts.success) {
  throw Error(`${z.prettifyError(opts.error)}\n\n${usage}`)
}
const { case: casePath, model, effort, system: systemPath, runs, live, out: outPath } = opts.data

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

const name = [
  testCase.name,
  `${model.split('/').pop()}@${effort}`,
  systemPath && basename(systemPath, extname(systemPath)),
  live && 'live',
  dayjs().tz().format('YYYY-MM-DD[T]HHmmss'),
]
  .filter(Boolean)
  .join('.')
const outFile = outPath ?? `evals/out/${name}.json`

writeFileSync(
  outFile,
  JSON.stringify(
    {
      case: testCase,
      model,
      effort,
      system: systemPath ? readFileSync(systemPath, 'utf8') : undefined,
      live,
      runs: caseResults,
    },
    null,
    2,
  ),
)
console.log(`Wrote ${runs} runs to ${outFile}`)


async function runCase(){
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
        testCase.transcript.filter((m) => m.role === 'user').flatMap((m) => findUrls(String(m.content))),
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
    const toolCalls: { tool: string; args: unknown; output: string }[] = []

    const res = await turn({
        ...context,
        model,
        effort,
        tools,
        onText: (text) => {
            texts.push(text)
        },
        onToolUse: (tool, outcome) => {
            toolCalls.push({ tool: tool.function.name, args: tool.function.arguments, output: outcome.output })
        }
    })

    const out = {
        toolCalls,
        reply: texts.join('\n\n'),
        rounds: res.rounds,
        usage: res.usage,
    }

    return out
}

