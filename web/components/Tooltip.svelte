<script lang="ts">
  import type { Snippet } from 'svelte'

  type Props = { tip: Snippet; children: Snippet }
  let { tip, children }: Props = $props()
  let open = $state(false)
  let box = $state<HTMLDivElement>()

  function closeOutside(event: MouseEvent) {
    if (!box?.contains(event.target as Node)) open = false
  }

  function toggleOnKey(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    open = !open
  }
</script>

<svelte:window onclick={closeOutside} />

  <div
    bind:this={box}
    class="group relative cursor-pointer"
    role="button"
    tabindex="0"
    aria-expanded={open}
    onclick={() => (open = !open)}
    onkeydown={toggleOnKey}
  >
    {@render children()}
    <div
      class={[
        'pointer-events-none absolute top-full left-0 z-10 mt-2 w-max max-w-[90vw] rounded border border-rule bg-white p-3 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100',
        open ? 'visible opacity-100' : 'invisible opacity-0',
      ]}
    >
      {@render tip()}
    </div>
  </div>
