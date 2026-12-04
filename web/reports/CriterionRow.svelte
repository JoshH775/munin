<script lang="ts">
  import Bar from '../components/Bar.svelte'
  import Row from '../components/Row.svelte'
  import Tooltip from '../components/Tooltip.svelte'
  import ByCase from './ByCase.svelte'
  import Figures from './Figures.svelte'
  import { colour, sum, type Condition, type Criterion } from './report'

  type Props = { criterion: Criterion; conditions: Condition[]; replies: number }
  let { criterion, conditions, replies }: Props = $props()
</script>

{#snippet breakdown()}
  <ByCase cases={criterion.values} {conditions} />
{/snippet}

{#if criterion.type === 'faults'}
  {@const totals = sum(criterion.values)}
  <Row label={criterion.name}>
    <Tooltip tip={breakdown}>
      <div class="grid gap-1">
        {#each conditions as condition, i}
          <Bar count={totals[condition.name]} of={replies} colour={colour(i)} />
        {/each}
      </div>
    </Tooltip>
  </Row>
{:else}
  <Row label={criterion.name} unit={criterion.unit}>
    <Tooltip tip={breakdown}>
      <Figures values={criterion.overall} {conditions} />
    </Tooltip>
  </Row>
{/if}
