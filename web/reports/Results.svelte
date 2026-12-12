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
  let replies = $derived(report.cases.length * report.repliesPerCase)
  let tenets = $derived([...Map.groupBy(report.criteria, (criterion) => criterion.tenet)])
  const cost = (value: number) => `$${value.toFixed(4)}`
  const seconds = (value: number) => (value === -1 ? 'unmeasured' : `${value}s`)
</script>

{#snippet webCallsBreakdown()}
  <ByCase cases={report.cases} values={report.usage.webCalls} conditions={report.conditions} />
{/snippet}

{#snippet costBreakdown()}
  <ByCase cases={report.cases} values={report.usage.cost} conditions={report.conditions} format={cost} />
{/snippet}

{#snippet replyTimeBreakdown()}
  <ByCase cases={report.cases} values={report.usage.replyTime.values} conditions={report.conditions} format={seconds} />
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
          <CriterionRow {criterion} cases={report.cases} conditions={report.conditions} {replies} />
        {/each}
      </Group>
    {/each}

    <Group title="Usage">
      <Row label="Web calls">
        <Tooltip tip={webCallsBreakdown}>
          <Figures values={sum(report.usage.webCalls, report.conditions)} conditions={report.conditions} />
        </Tooltip>
      </Row>
      <Row label="Cost">
        <Tooltip tip={costBreakdown}>
          <Figures values={sum(report.usage.cost, report.conditions)} conditions={report.conditions} format={cost} />
        </Tooltip>
      </Row>
      <Row label="Reply time" unit="median">
        <Tooltip tip={replyTimeBreakdown}>
          <Figures values={report.usage.replyTime.overall} conditions={report.conditions} format={seconds} />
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
