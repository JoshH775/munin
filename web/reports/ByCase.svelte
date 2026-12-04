<script lang="ts">
  import Figures from './Figures.svelte'
  import type { Condition } from './report'

  type Props = {
    cases: Record<string, Record<string, number>>
    conditions: Condition[]
    format?: (value: number) => string
  }
  let { cases, conditions, format }: Props = $props()
</script>

<div class="grid gap-1 text-sm">
  {#each Object.entries(cases) as [kind, values]}
    <div class="flex gap-3">
      <span class="w-40 shrink-0 text-muted">{kind}</span>
      <Figures {values} {conditions} {format} />
    </div>
  {/each}
</div>
