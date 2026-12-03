<script lang="ts">
  import Section from '../components/Section.svelte'
  import Swatch from '../components/Swatch.svelte'
  import { colour, words, type Condition } from './report'

  type Props = { conditions: Condition[] }
  let { conditions }: Props = $props()
</script>

<Section id="conditions" title="Conditions" sub="What each condition is, with the exact text it tested.">
  <div class="flex flex-wrap gap-8">
    {#each conditions as condition, i}
      <article class="grow basis-72">
        <h3 class="mb-1 text-lg font-extrabold">
          <Swatch colour={colour(i)} />{words(condition.name)}
        </h3>
        <p class="mt-2">{condition.does}</p>
        <p class="mt-2 text-sm text-muted">{condition.model} at {condition.effort} effort.</p>

        {#each condition.prompts as prompt}
          <blockquote class="mt-2 rounded bg-tint px-4 py-3 text-sm whitespace-pre-wrap">
            {prompt.text}
          </blockquote>
        {/each}
      </article>
    {/each}
  </div>
</Section>
