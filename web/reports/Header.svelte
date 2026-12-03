<script lang="ts">
  import Icon from '../components/Icon.svelte'
  import { date, goal, names, type Report } from './report'

  type Props = { name: string; report: Report }
  let { name, report }: Props = $props()
  let others = $derived(names.filter((other) => other !== name))
</script>

<header id="header" class="bg-tint px-4 py-8 md:px-12 md:py-14">
  <div class="mx-auto max-w-7xl">
    {#if others.length}
      <nav class="mb-6 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        <span>Other reports:</span>
        {#each others as other}
          <a class="font-semibold text-ink" href="#{other}">{goal(other)}, {date(other, 'D MMM YYYY')}</a>
        {/each}
      </nav>
    {/if}

    <div class="flex flex-col gap-4 md:flex-row md:items-center md:gap-14">
      <div class="flex-1">
        <h1 class="text-3xl font-extrabold tracking-tight md:text-5xl">{goal(name)}</h1>
        <p class="mt-1 text-muted">{date(name)}</p>
        <p class="mt-8 max-w-prose">
          <b class="block text-3xl font-extrabold tracking-tight md:text-5xl">
            {report.highlight.stat}
          </b>
          <span class="mt-2 block">{report.highlight.text}</span>
        </p>
        <p class="mt-6 max-w-prose text-muted">{report.intro}</p>
      </div>
      <Icon class="order-first size-18 shrink-0 md:order-none md:size-56" />
    </div>
  </div>
</header>
