<script lang="ts">
  type Props = { count: number; of: number; colour: string }
  let { count, of, colour }: Props = $props()
</script>

<div class="grid grid-cols-[minmax(0,1fr)_2.5em] items-center gap-2">
  <div class="h-2.5 overflow-hidden rounded-xs bg-track">
    <span class="block h-full" style:width="{(count / of) * 100}%" style:background={colour}></span>
  </div>
  <b class="text-right tabular-nums">{count}</b>
</div>
