import process from 'node:process'
import { runSsgCli } from './cli'

// pnpm may invoke this entry through a symlink, so don't compare argv[1] to import.meta.url.
runSsgCli().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
