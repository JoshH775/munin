<script lang="ts">
  import Section from '../components/Section.svelte'
  import type { Report } from './report'

  type Props = { report: Report }
  let { report }: Props = $props()
</script>

<Section id="notes" title="Notes">
  {#each report.notes as note}
    <p class="mb-3">{note}</p>
  {/each}
  <footer class="text-sm text-muted">
    Method: {report.cases.length} cases, {report.repliesPerCase} replies per condition per case,
    {report.cases.length * report.repliesPerCase} per condition. One munin-judge agent per case scored
    every reply blind, with conditions hidden and replies in random order. Judges can see a reply's
    length. Scores compare only within this eval. No conversation or reply text appears on this
    page.
  </footer>
</Section>
