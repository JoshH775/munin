<script lang="ts">
  import Bar from '../components/Bar.svelte'
  import Row from '../components/Row.svelte'
  import Figures from './Figures.svelte'
  import { colour, type Condition, type Criterion } from './report'

  type Props = { criterion: Criterion; conditions: Condition[]; replies: number }
  let { criterion, conditions, replies }: Props = $props()
</script>

{#if criterion.type === 'faults'}
  <Row label={criterion.name} sub={criterion.tenet}>
    <div class="grid gap-1">
      {#each conditions as condition, i}
        <Bar count={criterion.values[condition.name]} of={replies} colour={colour(i)} />
      {/each}
    </div>
  </Row>
{:else}
  <Row label={criterion.name} unit={criterion.unit} sub={criterion.tenet}>
    <Figures values={criterion.values} {conditions} />
  </Row>
{/if}
