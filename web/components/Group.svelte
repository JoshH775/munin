<script lang="ts">
  import type { Snippet } from 'svelte'

  type Props = { title: string; children: Snippet }
  let { title, children }: Props = $props()
</script>

<div>
  <h3 class="mb-2 text-lg font-extrabold">{title}</h3>
  {@render children()}
</div>
