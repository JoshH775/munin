<script lang="ts">
  type Props = { count: number; of: number; colour: string }
  let { count, of, colour }: Props = $props()
</script>

<div class="flex items-center gap-2">
  <div class="h-2.5 flex-1 overflow-hidden rounded-xs bg-track">
    <span class="block h-full" style:width="{(count / of) * 100}%" style:background={colour}></span>
  </div>
  <b class="w-10 text-right tabular-nums">{count}</b>
</div>
