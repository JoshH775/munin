<script lang="ts">
  import { date, goal, names } from './report'

  type Props = { name: string }
  let { name }: Props = $props()
</script>

<select
  class="mb-6 rounded border border-rule bg-white px-3 py-1.5 text-sm font-semibold"
  aria-label="Report"
  value={name}
  onchange={(event) => (location.hash = event.currentTarget.value)}
>
  {#each names as option}
    <option value={option}>{goal(option)}, {date(option, 'D MMM YYYY')}</option>
  {/each}
</select>
