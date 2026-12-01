import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

createServer((req, res) => {
  const repliesFiles = readdirSync('evals/out').filter((f) => f.endsWith('.replies.json'))
  const file = decodeURIComponent(req.url ?? '').replace('/files/', '')
  if (req.url === '/') {
    res.writeHead(200, { 'content-type': 'text/html' }).end(readFileSync('evals/viewer.html'))
  } else if (req.url === '/files') {
    res.end(JSON.stringify(repliesFiles))
  } else if (repliesFiles.includes(file)) {
    res.end(readFileSync(`evals/out/${file}`))
  } else {
    res.writeHead(404).end()
  }
}).listen(20140, '127.0.0.1', () => console.log('Viewer on http://127.0.0.1:20140'))
