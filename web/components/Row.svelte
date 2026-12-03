<script lang="ts">
  import type { Snippet } from 'svelte'

  type Props = { label: string; unit?: string; sub?: string; children: Snippet }
  let { label, unit, sub, children }: Props = $props()
</script>

<div class="flex flex-col gap-2 border-t border-rule py-4 md:flex-row md:gap-6">
  <div class="font-semibold md:w-60 md:shrink-0">
    {label}
    {#if unit}
      <span class="font-normal text-muted">({unit})</span>
    {/if}
    {#if sub}
      <small class="block text-xs font-normal text-muted">{sub}</small>
    {/if}
  </div>
  <div class="grid flex-1 gap-2">
    {@render children()}
  </div>
</div>
