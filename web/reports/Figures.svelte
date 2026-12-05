<script lang="ts">
  import Swatch from '../components/Swatch.svelte'
  import { colour, type Condition, type ConditionName } from './report'

  type Props = {
    values: Record<ConditionName, number>
    conditions: Condition[]
    format?: (value: number) => string
  }
  let { values, conditions, format = String }: Props = $props()
</script>

<div class="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
  {#each conditions as condition, i}
    <span class="inline-flex items-center">
      <Swatch colour={colour(i)} /><b>{format(values[condition.name])}</b>
    </span>
  {/each}
</div>
