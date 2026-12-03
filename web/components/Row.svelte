<script lang="ts">
  import type { Snippet } from 'svelte'

  type Props = { label: string; unit?: string; sub?: string; children: Snippet }
  let { label, unit, sub, children }: Props = $props()
</script>

<div class="grid gap-x-6 gap-y-2 border-t border-rule py-4 md:grid-cols-[15rem_minmax(0,1fr)]">
  <div class="font-semibold">
    {label}
    {#if unit}
      <span class="font-normal text-muted">({unit})</span>
    {/if}
    {#if sub}
      <small class="block text-xs font-normal text-muted">{sub}</small>
    {/if}
  </div>
  <div class="grid gap-2">
    {@render children()}
  </div>
</div>
