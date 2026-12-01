import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createServer, type Server } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'

const here = dirname(fileURLToPath(import.meta.url))
const desktopDir = resolve(here, '..')
const electronPath = createRequire(import.meta.url)('electron') as string

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Polls until `fn` is truthy; the UI talks to the main process asynchronously. */
export async function eventually<T>(fn: () => T | Promise<T>, what: string, timeout = 5000): Promise<T> {
  const end = Date.now() + timeout
  for (;;) {
    try {
      const v = await fn()
      if (v) return v
    } catch {
      /* retry */
    }
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`)
    await sleep(50)
  }
}

export interface Ctx {
  app: ElectronApplication
  page: Page
  /** Workspace folder the app was pointed at. */
  ws: string
  /** Electron userData folder (holds settings.json). */
  userData: string
  /** Base URL of a local echo server for Send tests. */
  api: string
  pageErrors: string[]
}

interface Options {
  files?: Record<string, string>
  preferredFormat?: 'json' | 'http'
  /** Extra environment for the app, e.g. a fake home directory. */
  env?: Record<string, string>
}

// macOS throttles a window it considers hidden, which stalls the animation frames Playwright
// waits on before it clicks.
const NO_THROTTLING = [
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling'
]

/** Windows keeps files locked briefly after Electron exits; a leftover temp folder must not fail a test. */
function removeTemp(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch (e) {
    console.warn(`Could not remove ${dir}: ${String(e)}`)
  }
}

/** Starts the built app against a temp workspace + local API, runs `fn`, always cleans up. */
export async function withApp(opts: Options, fn: (ctx: Ctx) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'deadletter-e2e-'))
  const ws = join(root, 'workspace')
  const userData = join(root, 'user-data')
  mkdirSync(ws, { recursive: true })
  mkdirSync(userData, { recursive: true })
  for (const [rel, content] of Object.entries(opts.files ?? {})) {
    mkdirSync(dirname(join(ws, rel)), { recursive: true })
    writeFileSync(join(ws, rel), content)
  }
  writeFileSync(
    join(userData, 'settings.json'),
    JSON.stringify({ workspacePath: ws, preferredFormat: opts.preferredFormat ?? 'http' })
  )

  const server: Server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/cookies') {
      res.setHeader('set-cookie', ['sid=abc123; Path=/; HttpOnly', 'theme=dark; Max-Age=3600'])
    }
    // Echoes what the engine actually sent, so tests can check auth, content type and body.
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      res.end(
        JSON.stringify({
          ok: true,
          method: req.method,
          path: req.url,
          auth: req.headers.authorization ?? null,
          type: req.headers['content-type'] ?? null,
          body: Buffer.concat(chunks).toString('utf8')
        })
      )
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port

  const app = await _electron.launch({
    executablePath: electronPath,
    args: [...NO_THROTTLING, `--user-data-dir=${userData}`, desktopDir],
    env: { ...process.env, ...opts.env } as Record<string, string>
  })
  const proc = app.process()
  try {
    const page = await app.firstWindow()
    const pageErrors: string[] = []
    page.on('pageerror', (e) => pageErrors.push(String(e)))
    page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()))
    // Shorter than the test timeout, so a stuck step fails naming itself.
    page.setDefaultTimeout(30_000)
    await page.waitForSelector('[role=tree]')
    // Always confirm. A native confirm box can block the window where nothing can dismiss it.
    await page.evaluate(() => {
      window.confirm = () => true
    })
    await fn({ app, page, ws, userData, api: `http://127.0.0.1:${port}`, pageErrors })
  } finally {
    // A dirty window pops a native "discard?" box on close; never let a test hang on it, or on
    // an app that has stopped responding.
    const quit = app
      .evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 0
      })
      .then(() => app.close())
      .catch(() => {})
    await Promise.race([quit, sleep(5000)])
    const exited = proc.exitCode !== null || proc.signalCode !== null ? Promise.resolve() : once(proc, 'exit')
    proc.kill('SIGKILL')
    await Promise.race([exited, sleep(5000)])
    server.close()
    removeTemp(root)
  }
}
