import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { isDevServerAlreadyRunningError } from './devLock'
import { buildSite, createDevServer, previewSite } from './site'

/**
 * Print URLs ourselves: the servers run with logLevel "warn", which silences
 * Vite's info-level printUrls and leaves the CLI looking hung.
 */
function printUrls(server: { resolvedUrls: { local: string[]; network: string[] } | null }) {
  const urls = server.resolvedUrls
  if (!urls) return
  for (const url of urls.local) console.log(`  ➜ Local:   ${url}`)
  for (const url of urls.network) console.log(`  ➜ Network: ${url}`)
}

export async function runSsgCli(
  argv = process.argv.slice(2),
  cwd = process.cwd()
): Promise<void> {
  const [command = 'dev', rootArg] = argv
  const root = rootArg || cwd

  if (command === 'build') {
    const result = await buildSite(root)
    console.log(`TNotes SSG built ${result.pageCount} pages into ${result.config.outDir}`)
    return
  }
  if (command === 'preview') {
    const server = await previewSite(root)
    printUrls(server)
    return
  }
  if (command === 'dev') {
    console.log('TNotes SSG dev server starting…')
    try {
      const server = await createDevServer(root)
      printUrls(server)
    } catch (error) {
      if (isDevServerAlreadyRunningError(error)) {
        console.log('本知识库的开发预览已在运行')
        console.log(`  ➜ Local:   ${error.url}`)
        return
      }
      throw error
    }
    return
  }
  throw new Error(`Unknown command: ${command}. Use dev, build, or preview.`)
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (entry === fileURLToPath(import.meta.url)) {
  runSsgCli().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
