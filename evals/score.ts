import { parseArgs } from "node:util";
import { PackSchema, RepliesFileSchema, ScoresSchema } from "./schema";
import z from "zod";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const usage = `Usage: pnpm eval:score <case> <<'EOF'
<scores JSON>
EOF

  <case>   case name, so evals/out/<case>.replies.json is the file scored
  stdin    scores as JSON, keyed by reply id and then criterion, such as
           { "<reply id>": { "<criterion>": { "yes": true, "evidence": ["..."] } } }

Checks that every reply in the replies file has scores, saves them there and deletes evals/out/<case>.pack.json`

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


const replyIds = [...new Set(pack.replies.map(r => r.id))]
const missingReplies = replyIds.filter(id => !scores[id])
if (missingReplies.length) {
    throw Error(`Scores missing for ${missingReplies.length} replies: ${missingReplies.join(', ')}\n\n${usage}`)
}

for (const id of Object.keys(scores)) {
    if (!replyIds.includes(id)) {
        delete scores[id]
    }
}

const repliesFilePath = `evals/out/${caseName}.replies.json`
const repliesFile = RepliesFileSchema.parse(JSON.parse(readFileSync(repliesFilePath, 'utf8')))
writeFileSync(repliesFilePath, JSON.stringify({ ...repliesFile, scores }, null, 2))
rmSync(`evals/out/${caseName}.pack.json`)











