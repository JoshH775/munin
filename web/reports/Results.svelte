<script lang="ts">
  import Group from '../components/Group.svelte'
  import Row from '../components/Row.svelte'
  import Section from '../components/Section.svelte'
  import Swatch from '../components/Swatch.svelte'
  import Tooltip from '../components/Tooltip.svelte'
  import ByCase from './ByCase.svelte'
  import CriterionRow from './CriterionRow.svelte'
  import Figures from './Figures.svelte'
  import { colour, sum, words, type Report } from './report'

  type Props = { report: Report }
  let { report }: Props = $props()
  let replies = $derived(report.cases * report.repliesPerCase)
  let tenets = $derived([...Map.groupBy(report.criteria, (criterion) => criterion.tenet)])
  const cost = (value: number) => `$${value.toFixed(4)}`
</script>

{#snippet webCallsByCase()}
  <ByCase cases={report.usage.webCalls} conditions={report.conditions} />
{/snippet}

{#snippet costByCase()}
  <ByCase cases={report.usage.cost} conditions={report.conditions} format={cost} />
{/snippet}

<Section
  id="results"
  title="Results"
  sub="Bars count the replies the judge marked with each fault, out of {replies} per condition.
    Hover or click a row to see each case's figures, out of {report.repliesPerCase} replies. Rows of plain numbers are measures, in the unit beside the name. Every criterion is defined in the
    eval guide, evals/munin-evals.typ."
>
  <div class="mb-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
    {#each report.conditions as condition, i}
      <span class="inline-flex items-center">
        <Swatch colour={colour(i)} />{words(condition.name)}
      </span>
    {/each}
  </div>

  <div class="space-y-10">
    {#each tenets as [tenet, criteria]}
      <Group title={tenet}>
        {#each criteria as criterion}
          <CriterionRow {criterion} conditions={report.conditions} {replies} />
        {/each}
      </Group>
    {/each}

    <Group title="Usage">
      <Row label="Web calls">
        <Tooltip tip={webCallsByCase}>
          <Figures values={sum(report.usage.webCalls)} conditions={report.conditions} />
        </Tooltip>
      </Row>
      <Row label="Cost">
        <Tooltip tip={costByCase}>
          <Figures values={sum(report.usage.cost)} conditions={report.conditions} format={cost} />
        </Tooltip>
      </Row>
    </Group>
  </div>

  {#if report.notScored.length}
    <p class="mt-8 text-sm text-muted">
      Not scored, as no case was built for them: {report.notScored.join(', ')}.
    </p>
  {/if}
</Section>
