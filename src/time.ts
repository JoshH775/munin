import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'

dayjs.extend(utc)
dayjs.extend(timezone)
dayjs.tz.setDefault('Europe/London')

export function parseTime(s: string) {
  return s.endsWith('Z') ? dayjs(s) : dayjs.tz(s)
}

export { dayjs }
