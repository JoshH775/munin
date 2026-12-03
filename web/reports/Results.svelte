<script lang="ts">
  import Group from '../components/Group.svelte'
  import Row from '../components/Row.svelte'
  import Section from '../components/Section.svelte'
  import Swatch from '../components/Swatch.svelte'
  import CriterionRow from './CriterionRow.svelte'
  import Figures from './Figures.svelte'
  import { colour, words, type Criterion, type Report } from './report'

  type Props = { report: Report }
  let { report }: Props = $props()
  let replies = $derived(report.cases * report.repliesPerCase)
  let shown = $derived(report.criteria.filter((criterion) => !faultless(criterion)))
  let clean = $derived(report.criteria.filter(faultless).map((criterion) => criterion.name))
  let tenets = $derived([...Map.groupBy(shown, (criterion) => criterion.tenet)])

  function faultless(criterion: Criterion) {
    if (criterion.type !== 'faults') return false
    return Object.values(criterion.values).every((count) => count === 0)
  }
</script>

<Section
  id="results"
  title="Results"
  sub="Bars count the replies the judge marked with each fault, out of {replies} per condition.
    Rows of plain numbers are measures, in the unit beside the name. Every criterion is defined
    in the eval guide, evals/munin-evals.typ."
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
        <Figures values={report.usage.webCalls} conditions={report.conditions} />
      </Row>
      <Row label="Cost">
        <Figures
          values={report.usage.cost}
          conditions={report.conditions}
          format={(cost) => `$${cost.toFixed(2)}`}
        />
      </Row>
    </Group>
  </div>

  {#if clean.length}
    <p class="mt-8 text-sm text-muted">No faults in any condition: {clean.join(', ')}.</p>
  {/if}
  {#if report.notScored.length}
    <p class="mt-2 text-sm text-muted">
      Not scored, as no case was built for them: {report.notScored.join(', ')}.
    </p>
  {/if}
</Section>
