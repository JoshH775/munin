import { Cron } from 'croner'
import { setupClient } from './discord/client'
import { sweepEphemeral, dispatchReminders, sweepMemory, archiveQuietChannels } from './jobHandlers'
import { log } from './logger'

const client = await setupClient().catch((err) => {
  log.fatal({ err }, 'Startup failed, exiting')
  process.exit(1)
})

// Every job runs on London time and skips a tick while its previous run is still going.
function schedule(pattern: string, name: string, job: () => Promise<void>) {
  new Cron(
    pattern,
    {
      timezone: 'Europe/London',
      protect: true,
      catch: (err) => log.error({ err }, `${name} failed`),
    },
    job,
  )
}

schedule('0 4 * * *', 'Ephemeral sweep', () => sweepEphemeral(client))
schedule('0 4 * * *', 'Channel archive', () => archiveQuietChannels(client))
schedule('* * * * *', 'Reminder dispatch', () => dispatchReminders(client))
schedule('* * * * *', 'Memory sweep', () => sweepMemory(client))
