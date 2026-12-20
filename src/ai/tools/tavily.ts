import { z } from 'zod'
import { normalizeUrl } from '../../urls'
import { makeTool } from '../makeTool'
import { log } from '../../logger'
import { agentLoop } from '../agentLoop'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dayjs } from '../../time'
import * as usage from '../../repositories/usage'

const researchPrompt = readFileSync(
  fileURLToPath(new URL('../research.md', import.meta.url)),
  'utf8',
).trim()

const keys = [process.env.OTHER_TAVILY_API_KEY, process.env.TAVILY_API_KEY].filter(Boolean) as string[]

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

async function tavilyFetch(path: string, body: Record<string, unknown>): Promise<Response> {
  for (const key of keys) {
    const res = await fetch(`https://api.tavily.com/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    })
    if (res.ok) return res
    if (res.status === 401 || res.status === 429 || res.status === 432) continue
    throw new Error(`Tavily ${path} failed: ${res.status} ${await res.text()}`)
  }
  throw new Error('All Tavily API keys exhausted')
}

export function tavilySearchTool(trustedUrls: Set<string>) {
  return makeTool({
    name: 'web_search',
    label: (n) => (n === 1 ? 'Searched the web' : `Ran ${n} web searches`),
    description:
      'Search the web for current or factual information. Returns the top results as title, URL, ' +
      'and the passages of each page most relevant to the query. Reach for it when a question ' +
      'turns on something you do not know or that may have changed.\n\n' +
      'How to search:\n' +
      "- Go to the source. For anything about a specific business, product, organisation or event (a menu item, a price, a fee, a rate, a date, a plan's limits), find that organisation's own page first: its website, menu, nutrition or price list, docs, or gov.uk and nhs.uk for public rules. Search for the organisation and the page (the brand plus nutrition, menu, prices or fees), not just the item, because item searches fill up with databases, listicles and other businesses' versions.\n" +
      '- Use the real name. People write brands casually or by nickname ("spoons" for Wetherspoon), so search the name the business itself uses, symbols included.\n' +
      '- Keep queries short, a few key words. Start broad, then narrow. Never rerun a query: change the wording, the name, or what you are looking for.\n' +
      '- The passages are a starting point. When the answer matters, open the page with web_extract and read it before relying on it.\n' +
      "- A figure for a similar product from somewhere else is not the answer. Only conclude something isn't published after you've looked for the organisation's own page under its real name.\n\n" +
      'Budget: at most 10 searches per turn. A simple fact usually takes 2 to 5.',
    inputSchema: z.object({
      query: z.string().describe('The search query.'),
    }),
    run: async ({ query }) => {
      if (keys.length === 0) return 'Web search is unavailable: no Tavily API keys set.'
      try {
        const res = await tavilyFetch('search', {
          query,
          search_depth: 'advanced',
          max_results: 6,
          country: 'united kingdom',
        })
        const { results } = (await res.json()) as { results: { title: string; url: string; score: number; content: string }[] }
        if (results.length === 0) return `No results for "${query}".`

        for (const r of results) {
          const norm = normalizeUrl(r.url)
          if (norm) trustedUrls.add(norm)
        }
        return results
          .map((r) => `${r.title} (score ${r.score.toFixed(2)})\n${r.url}\n${r.content}`)
          .join('\n\n')
      } catch (err) {
        console.error('Tavily search failed', err)
        return `Web search failed: ${String(err)}`
      }
    },
    readsUntrusted: true,
  })
}

export function tavilyExtractTool(trustedUrls: Set<string>) {
  return makeTool({
    name: 'web_extract',
    label: (n) => `Read ${plural(n, 'page')}`,
    description:
      'Open one or more web pages by URL and read their real content, beyond the snippet a ' +
      'search returns. Use it to verify a detail or read something in full when a snippet is ' +
      'ambiguous or not enough. Pass several URLs to cross-check a claim across sources, and pass ' +
      'what you are checking as `query` to focus on the relevant parts of each page. You can ' +
      'only open URLs that came from a web_search result or that the user shared, so search ' +
      'first when you need a page you do not yet have a URL for.',
    inputSchema: z.object({
      urls: z.array(z.url()),
      query: z.string().optional(),
    }),
    run: async ({ urls, query }) => {
      if (keys.length === 0) return 'Web extract is unavailable: no Tavily API keys set.'

      const allowed: string[] = []
      const blocked: string[] = []
      for (const u of urls) {
        const norm = normalizeUrl(u)
        if (norm && trustedUrls.has(norm)) allowed.push(u)
        else blocked.push(u)
      }
      if (allowed.length === 0) {
        return `Refused: none of those URLs came from a search result or the conversation, so they can't be opened. Run web_search first, then extract from the URLs it returns. Blocked: ${blocked.join(', ')}`
      }

      try {
        const res = await tavilyFetch('extract', {
          urls: allowed,
          format: 'markdown',
          ...(query ? { query, chunks_per_source: 5 } : {}),
        })
        const { results, failed_results } = (await res.json()) as {
          results: { url: string; title: string; raw_content: string }[]
          failed_results: { url: string; error: string }[]
        }

        const rows = results.map((r) => {
          let content = r.raw_content
          if (content.length > 30000) {
            log.warn({ url: r.url, chars: content.length }, 'Extract content truncated')
            content = `${content.slice(0, 30000)}\n\n[content truncated]`
          }
          return `${r.title} - ${r.url}\n\n${content}`
        })
        for (const f of failed_results) {
          rows.push(`${f.url}\n\nCouldn't open: ${f.error}`)
        }
        if (blocked.length) {
          rows.push(`Refused (not from a search result or the conversation): ${blocked.join(', ')}`)
        }
        return rows.length ? rows.join('\n\n') : 'No content returned.'
      } catch (err) {
        console.error('Tavily extract failed', err)
        return `Web extraction failed: ${String(err)}`
      }
    },
    readsUntrusted: true,
  })
}

export function researchTool(trustedUrls: Set<string>) {
  return makeTool({
    name: 'research',
    label: (n) => (n === 1 ? 'Researched the web' : `Researched ${n} questions`),
    description:
      'Hand a question to a researcher that searches the web, reads the pages it needs, and ' +
      'returns a sourced answer: each figure as the source gives it, with the URL it came from, ' +
      'plus anything it could not find. Use it whenever the user asks you to research something ' +
      'or look into it. Use it unasked when your answer would rest on current specifics you ' +
      "haven't checked, like prices, specs, reviews or availability when comparing options, and " +
      "when a quick search didn't settle the question. For a quick fact that one search will " +
      'answer, use web_search yourself, and web_extract to read a page you already have. The ' +
      'researcher cannot see this conversation, so ask one ' +
      'self-contained question with the context it needs: which place, product or business, ' +
      'where the user is if that matters, and any link they shared. Ask separate questions as ' +
      'separate calls in the same round. Treat its answer as sourced only where it gives a source.',
    readsUntrusted: true,
    inputSchema: z.object({
      question: z
        .string()
        .describe(
          'The full question in plain words, with the context the researcher needs, not search keywords.',
        ),
    }),
    run: async ({ question }) => {
      const primary = { model: 'deepseek-ai/DeepSeek-V4.1-Flash', effort: 'high' } as const
      const fallback = { model: 'tencent/Hy4-flash', effort: 'max' } as const
      const start = dayjs()
      let webCalls = 0
      log.info({ question: question.slice(0, 140) }, 'Research started')
      const {
        text,
        usage: tokens,
        fellBack,
      } = await agentLoop({
        messages: [{ role: 'user', content: question }],
        system: researchPrompt,
        tools: [tavilySearchTool(trustedUrls), tavilyExtractTool(trustedUrls)],
        primary,
        fallback,
        onToolUse: () => {
          webCalls++
        },
        systemSuffix: `The current date is ${dayjs().tz().format('YYYY-MM-DD')} and the user is in the United Kingdom. Answer in British English. The time is ${dayjs().tz().format('HH:mm')}`,
      })

      const answeredBy = fellBack ? fallback : primary
      log.info(
        { webCalls, ms: dayjs().diff(start), model: answeredBy.model, answered: Boolean(text) },
        'Research finished',
      )
      await usage
        .create({
          in_reply_to: null,
          model: answeredBy.model,
          effort: answeredBy.effort,
          input_tokens: tokens.input_tokens,
          output_tokens: tokens.output_tokens,
          cache_read_input_tokens: tokens.cache_read_input_tokens,
        })
        .catch((err) => log.error({ err }, 'Research usage insert failed'))

      if (!text) return 'Research failed: no answer returned.'
      return text
    }
  })
}