<script lang="ts">
  import type { Snippet } from 'svelte'

  type Props = { title: string; sub?: string; children: Snippet }
  let { title, sub, children }: Props = $props()
</script>

<section>
  <h2 class="mb-2 text-2xl font-extrabold">{title}</h2>
  {#if sub}
    <p class="mb-4 text-sm text-muted">{sub}</p>
  {/if}
  {@render children()}
</section>
