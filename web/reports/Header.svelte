<script lang="ts">
  import Icon from '../components/Icon.svelte'
  import ReportPicker from './ReportPicker.svelte'
  import { date, goal, type Report } from './report'

  type Props = { name: string; report: Report }
  let { name, report }: Props = $props()
</script>

<header id="header" class="bg-tint px-4 py-8 md:px-12 md:py-14">
  <div class="mx-auto max-w-7xl">
    <ReportPicker {name} />

    <div class="flex flex-col gap-4 md:flex-row md:items-center md:gap-14">
      <div class="flex-1">
        <h1 class="text-3xl font-extrabold tracking-tight md:text-5xl">{goal(name)}</h1>
        <p class="mt-1 text-muted">{date(name)}</p>
        <p class="mt-8 max-w-prose">
          <b class="block text-3xl font-extrabold tracking-tight md:text-5xl">
            {report.highlight.stat}
          </b>
          <span class="mt-2 block">{report.highlight.text}</span>
        </p>
      </div>
      <Icon class="order-first size-18 shrink-0 md:order-none md:size-56" />
    </div>
  </div>
</header>
