<script lang="ts">
  type Props = { colour: string }
  let { colour }: Props = $props()
</script>

<i class="mr-1.5 inline-block size-2.5 shrink-0 rounded-full" style:background={colour}></i>
