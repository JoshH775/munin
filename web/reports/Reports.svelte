<script lang="ts">
  import { z } from 'zod'
  import Conditions from './Conditions.svelte'
  import Header from './Header.svelte'
  import Notes from './Notes.svelte'
  import Results from './Results.svelte'
  import { date, goal, names, reportNamed } from './report'

  let name = $state(fromHash())
  let parsed = $derived(reportNamed(name))

  function fromHash() {
    const hash = decodeURIComponent(location.hash.slice(1))
    return names.includes(hash) ? hash : names[0]
  }
</script>

<svelte:window onhashchange={() => (name = fromHash())} />

<svelte:head>
  <title>{goal(name)}, {date(name)}</title>
</svelte:head>

{#if parsed.success}
  {@const report = parsed.data}
  <main class="text-ink">
    <Header {name} {report} />

    <div class="px-4 py-8 md:px-12 md:py-14">
      <div class="mx-auto max-w-7xl space-y-14">
        <Results {report} />
        <Conditions conditions={report.conditions} />
        <Notes {report} />
      </div>
    </div>
  </main>
{:else}
  <main class="mx-auto max-w-3xl px-4 py-14 text-ink">
    <h1 class="text-2xl font-extrabold">evals/reports/{name}.json doesn't match the report schema</h1>
    <pre class="mt-4 text-sm whitespace-pre-wrap text-muted">{z.prettifyError(parsed.error)}</pre>
  </main>
{/if}
