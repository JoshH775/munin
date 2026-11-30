import { parseArgs } from "node:util";
import { PackSchema, RunFileSchema, ScoresSchema } from "./schema";
import z from "zod";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const usage = `Usage: pnpm eval:score <case> <<'EOF'
<scores JSON>
EOF

  <case>   case name, so evals/out/<case>.runs.json is the file scored
  stdin    scores as JSON, keyed by run id and then criterion, such as
           { "<run id>": { "<criterion>": { "yes": true, "evidence": ["..."] } } }

Checks that every run in the runs file has scores, saves them there and deletes evals/out/<case>.pack.json`

const { positionals } = parseArgs({ allowPositionals: true })
const [caseName] = positionals
const throwWithUsage = () => { throw Error(`${usage}`) }

if (!caseName || process.stdin.isTTY) {
    throwWithUsage()
}

const scoresInput = readFileSync(0, 'utf8')

const { data: pack, success, error: packError } = PackSchema.safeParse(JSON.parse(readFileSync(`evals/out/${caseName}.pack.json`, 'utf8')))
if (!success || !pack) {
    throw Error(`Invalid pack file for case ${caseName}\n${z.prettifyError(packError)}\n\n${usage}`)
}

const { data: scores, success: scoresSuccess, error: scoresError} = ScoresSchema.safeParse(JSON.parse(scoresInput))
if (!scoresSuccess || !scores) {
    throw Error(`Invalid scores JSON\n${z.prettifyError(scoresError)}\n\n${usage}`)
}


const runIds = [...new Set(pack.replies.map(r => r.id))]
const missingRuns = runIds.filter(id => !scores[id])
if (missingRuns.length) {
    throw Error(`Scores missing for ${missingRuns.length} runs: ${missingRuns.join(', ')}\n\n${usage}`)
}

for (const id of Object.keys(scores)) {
    if (!runIds.includes(id)) {
        delete scores[id]
    }
}

const runFilePath = `evals/out/${caseName}.runs.json`
const runFile = RunFileSchema.parse(JSON.parse(readFileSync(runFilePath, 'utf8')))
writeFileSync(runFilePath, JSON.stringify({ ...runFile, scores }, null, 2))
rmSync(`evals/out/${caseName}.pack.json`)











