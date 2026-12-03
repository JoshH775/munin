<script lang="ts">
  import Section from '../components/Section.svelte'
  import Swatch from '../components/Swatch.svelte'
  import { colour, words, type Condition } from './report'

  type Props = { conditions: Condition[] }
  let { conditions }: Props = $props()
</script>

{#snippet prompt(label: string, text?: string)}
  {#if text}
    <p class="mt-3 text-sm font-semibold">{label}</p>
    <blockquote class="mt-1 rounded bg-tint px-4 py-3 text-sm whitespace-pre-wrap">{text}</blockquote>
  {/if}
{/snippet}

<Section id="conditions" title="Conditions" sub="What each condition is, with the exact text it tested.">
  <div class="flex flex-wrap gap-8">
    {#each conditions as condition, i}
      <article class="grow basis-72">
        <h3 class="mb-1 text-lg font-extrabold">
          <Swatch colour={colour(i)} />{words(condition.name)}
        </h3>
        <p class="mt-2 text-sm text-muted">{condition.model} at {condition.effort} effort.</p>
        {@render prompt('System 1', condition.system1)}
        {@render prompt('System 2', condition.system2)}
      </article>
    {/each}
  </div>
</Section>
