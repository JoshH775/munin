<script lang="ts">
  import Figures from './Figures.svelte'
  import type { CaseKind, Condition, ConditionName } from './report'

  type Props = {
    cases: CaseKind[]
    values: Record<CaseKind, Record<ConditionName, number>>
    conditions: Condition[]
    format?: (value: number) => string
  }
  let { cases, values, conditions, format }: Props = $props()
</script>

<div class="grid gap-1 text-sm">
  {#each cases as kind}
    <div class="flex gap-3">
      <span class="w-40 shrink-0 text-muted">{kind}</span>
      <Figures values={values[kind]} {conditions} {format} />
    </div>
  {/each}
</div>
