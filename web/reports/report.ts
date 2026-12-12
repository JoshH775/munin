import dayjs from 'dayjs'
import { z } from 'zod'
import { ConditionSchema } from '../../evals/schema'

const ConditionName = z.string().brand<'ConditionName'>()
const CaseKind = z.string().brand<'CaseKind'>()
const CriterionName = z.string().brand<'CriterionName'>()
const Tenet = z.enum(['Voice', 'Trust', 'Substance', 'Tool use', 'Safety'])
const Unit = z.enum(['median words', 'per 100 words', 'mean per reply'])

const values = z.record(CaseKind, z.record(ConditionName, z.number()))

const CriterionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('faults'),
    name: CriterionName,
    tenet: Tenet,
    values,
  }),
  z.object({
    type: z.literal('measure'),
    name: CriterionName,
    tenet: Tenet,
    unit: Unit,
    overall: z.record(ConditionName, z.number()),
    values,
  }),
])

export const ReportSchema = z.object({
  highlight: z.object({ stat: z.string(), text: z.string() }),
  cases: z.array(CaseKind),
  repliesPerCase: z.number(),
  conditions: z.array(ConditionSchema.extend({ name: ConditionName })),
  criteria: z.array(CriterionSchema),
  usage: z.object({
    webCalls: values,
    cost: values,
    replyTime: z.object({ overall: z.record(ConditionName, z.number()), values }),
  }),
  notScored: z.array(z.string()),
  notes: z.array(z.string()),
})

export type Report = z.infer<typeof ReportSchema>
export type Condition = Report['conditions'][number]
export type Criterion = z.infer<typeof CriterionSchema>
export type ConditionName = z.infer<typeof ConditionName>
export type CaseKind = z.infer<typeof CaseKind>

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

export function sum(values: Criterion['values'], conditions: Condition[]) {
  const totals: Record<ConditionName, number> = {}
  for (const { name } of conditions) {
    totals[name] = Object.values(values).reduce((total, figures) => total + figures[name], 0)
  }
  return totals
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
