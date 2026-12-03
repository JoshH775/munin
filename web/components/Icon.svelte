<script lang="ts">
  type Props = { class?: string }
  let { class: className }: Props = $props()
</script>

<svg class={className} viewBox="0 0 512 512" aria-hidden="true">
  <circle cx="256" cy="256" r="256" fill="#1e2547" />
  <circle cx="256" cy="256" r="224" fill="none" stroke="#e3b24a" stroke-width="10" />
  <path
    d="M172 132V380M340 132V380M172 132L340 300M340 132L172 300"
    fill="none"
    stroke="#e3b24a"
    stroke-width="36"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>
