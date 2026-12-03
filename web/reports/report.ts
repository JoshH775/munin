import dayjs from 'dayjs'
import { z } from 'zod'

const byCondition = z.record(z.string(), z.number())

const ConditionSchema = z.object({
  name: z.string(),
  does: z.string(),
  model: z.string(),
  effort: z.string(),
  prompts: z.array(z.object({ file: z.string(), text: z.string() })),
})

const CriterionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('faults'),
    name: z.string(),
    tenet: z.string(),
    values: byCondition,
  }),
  z.object({
    type: z.literal('measure'),
    name: z.string(),
    tenet: z.string(),
    unit: z.string(),
    values: byCondition,
  }),
])

export const ReportSchema = z.object({
  highlight: z.object({ stat: z.string(), text: z.string() }),
  intro: z.string(),
  cases: z.number(),
  repliesPerCase: z.number(),
  conditions: z.array(ConditionSchema),
  criteria: z.array(CriterionSchema),
  usage: z.object({ webCalls: byCondition, cost: byCondition }),
  notScored: z.array(z.string()),
  notes: z.array(z.string()),
})

export type Report = z.infer<typeof ReportSchema>
export type Condition = z.infer<typeof ConditionSchema>
export type Criterion = z.infer<typeof CriterionSchema>

const files = import.meta.glob('../../evals/reports/*.json', {
  eager: true,
  import: 'default',
})

export const names = Object.keys(files)
  .map((path) => path.replace('../../evals/reports/', '').replace('.json', ''))
  .sort()
  .reverse()

export function reportNamed(name: string) {
  return ReportSchema.safeParse(files[`../../evals/reports/${name}.json`])
}

export function colour(i: number) {
  return ['#b3b8cb', '#4f5d95', '#d6a640', '#7ea398', '#b98070'][i % 5]
}

export function words(id: string) {
  return id.replace(/-/g, ' ').replace(/^./, (letter) => letter.toUpperCase())
}

export function goal(name: string) {
  return words(name.slice(11))
}

export function date(name: string, format = 'D MMMM YYYY') {
  return dayjs(name.slice(0, 10)).format(format)
}
