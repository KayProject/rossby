import type { SessionTypes } from '@walletconnect/types'

type SignClient = InstanceType<typeof import('@walletconnect/sign-client').SignClient>

const PROJECT = (process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? '').trim()
const CHAIN = 'stellar:testnet'
const METHOD = 'stellar_signXDR'
// The shortest request WalletConnect accepts, and as long as a prepared transaction stays valid.
const ANSWER_SECONDS = 300
// WalletConnect answers on both names, so a network that blocks one may let the other through.
const RELAYS = ['wss://relay.walletconnect.org', 'wss://relay.walletconnect.com']
// How long each try may take, counting only time when the page is on screen. The library alone can need 5 s before it opens a socket.
const TRIES_MS = [12000, 25000]
// Android can cut a page's connections once it is out of sight for this long.
const AWAY_MS = 3000

/** Whether this page can connect the phone app. It needs a WalletConnect project id, and Varial signs only for https pages. */
export const phoneReady = () => /^[0-9a-f]{32}$/i.test(PROJECT) && globalThis.location?.protocol === 'https:'

/** Opens the phone app, with a pairing link when there is one. */
export const appLink = (uri?: string) => (uri ? `freighterwallet://wc-redirect/wc?uri=${encodeURIComponent(uri)}` : 'freighterwallet://wc-redirect')

type Accounts = { namespaces: Record<string, { accounts: string[]; methods: string[] }> }
/** The testnet account a session may sign with, or null. */
export function accountOf(session: Accounts): string | null {
  const stellar = session.namespaces.stellar
  const account = stellar?.accounts.find((a) => a.startsWith(`${CHAIN}:`))?.slice(CHAIN.length + 1)
  return account && /^G[A-Z2-7]{55}$/.test(account) && stellar.methods.includes(METHOD) ? account : null
}

const ENDED = 'Varial closed the connection. Connect again.'

const STEPS = {
  offline: 'You’re offline. Reconnect and try again.',
  load: 'Couldn’t load the phone connection. Check your internet and try again.',
  start: 'This browser couldn’t start the phone connection. Reload the page and try again.',
  reach: 'Couldn’t reach WalletConnect, the only way Varial’s phone app connects to a site. Switch between Wi-Fi and mobile data, or turn off any VPN or ad blocker. On a computer, you can use the Varial extension instead.',
  refused: 'WalletConnect refused the connection. If this device’s date and time are right, the problem is on our side.',
  code: 'WalletConnect didn’t return a pairing code. Try again.',
}
type Step = keyof typeof STEPS
/** The step that failed while setting up the link to the phone. */
export class Stuck extends Error {
  step: Step
  constructor(step: Step) {
    super(STEPS[step])
    this.step = step
  }
}

export const OTHER_NETWORK = 'Varial is on another network. In its Settings, choose Network, then Testnet.'

/** Turns what WalletConnect or the phone app reported into a sentence the person can act on. */
export function explain(error: unknown): string {
  if (error instanceof Stuck) return error.message
  const text = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? '')
  if (/disconnected/i.test(text)) return ENDED
  if (/reject|declin|denied/i.test(text)) return 'You closed the request in Varial. Nothing was sent.'
  if (/switch to|wrong network/i.test(text)) return OTHER_NETWORK
  if (/connection not found|no matching key|session topic/i.test(text)) return 'Varial is on another account, or the connection ended. Switch back, or disconnect here and connect again.'
  if (/not authenticated|log ?in|unlock/i.test(text)) return 'Varial is locked. Unlock it and try again.'
  if (/expired/i.test(text)) return 'Varial didn’t answer within five minutes. Nothing was sent. Check that it is unlocked and on Testnet.'
  if (/no internet/i.test(text)) return STEPS.offline
  if (/publish/i.test(text)) return 'Couldn’t send the request to your phone. Check your connection and try again.'
  if (/socket|network|relay|connection|timed? ?out/i.test(text)) return 'Lost the connection to your phone. Try again.'
  return 'Varial couldn’t finish this. Try again.'
}

/** Ends the current wait for the phone. */
let end: ((reason: Error) => void) | undefined
export const stopWaiting = () => end?.(new Error('You stopped waiting. Nothing was sent.'))

function waitFor<T>(work: Promise<T>): Promise<T> {
  stopWaiting()
  return new Promise<T>((resolve, reject) => {
    const mine = (reason: Error) => {
      if (end === mine) end = undefined
      reject(reason)
    }
    end = mine
    work.then(
      (value) => {
        if (end === mine) end = undefined
        resolve(value)
      },
      mine,
    )
  })
}

const plainly = (error: unknown): never => {
  throw new Error(explain(error))
}

class Away extends Error {}
const visible = () => document.visibilityState === 'visible'

/** Calls `run` when the page comes back after being out of sight for a while. Returns a function that stops it. */
function onReturn(run: () => void): () => void {
  let left = visible() ? 0 : Date.now()
  const change = () => {
    if (!visible()) left = Date.now()
    else if (left && Date.now() - left > AWAY_MS) run()
  }
  document.addEventListener('visibilitychange', change)
  return () => document.removeEventListener('visibilitychange', change)
}

/** Waits up to `ms` of on-screen time. It stops when the page comes back from out of sight, because its connection is probably dead. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let stop = () => {}
  const late = new Promise<never>((_, reject) => {
    const off = onReturn(() => reject(new Away('away')))
    const timer = setInterval(() => {
      if (visible() && (ms -= 250) <= 0) reject(new Error('timed out'))
    }, 250)
    stop = () => {
      off()
      clearInterval(timer)
    }
  })
  return Promise.race([work, late]).finally(() => stop())
}

let session: SessionTypes.Struct | null = null
let ended = () => {}
/** Runs when the phone closes the connection or it runs out. */
export const onPhoneEnd = (run: () => void) => (ended = run)

let client: Promise<SignClient> | undefined
let live: SignClient | undefined
let step: Step = 'load'
let starts = 0
let refusal: ((reason: Error) => void) | undefined

function open(relayUrl = RELAYS[0]): Promise<SignClient> {
  const mine = (client ??= start(relayUrl).catch((e) => {
    if (client === mine) client = undefined
    throw e
  }))
  return mine
}

async function start(relayUrl: string): Promise<SignClient> {
  const turn = ++starts
  step = 'load'
  const { SignClient } = await import('@walletconnect/sign-client')
  if (turn !== starts) throw new Error('replaced')
  step = 'start'
  const { origin } = window.location
  const c = await SignClient.init({
    projectId: PROJECT,
    relayUrl,
    telemetryEnabled: false,
    logger: 'silent',
    // Varial refuses to sign for a page whose address differs from this one.
    metadata: { name: 'Rossby', description: 'Lost and found for Stellar payments, on testnet.', url: origin, icons: [`${origin}/apple-icon.png`] },
  })
  if (turn !== starts) {
    retire(c)
    throw new Error('replaced')
  }
  step = 'reach'
  live = c
  // 3000 is how the relay turns a page away, for a bad project id, address or clock.
  c.core.relayer.on('relayer_error', (e: Error) => {
    if (c !== live || !/code: 3000/.test(e.message)) return
    note('refused', e)
    refusal?.(new Stuck('refused'))
  })
  const over = ({ topic }: { topic: string }) => {
    if (c !== live || topic !== session?.topic) return
    session = null
    end?.(new Error(ENDED))
    ended()
  }
  c.on('session_delete', over)
  c.on('session_expire', over)
  return c
}

/** Closes a client for good. */
function retire({ core: { relayer, heartbeat } }: SignClient) {
  const close = () => void relayer.transportClose().catch(() => {})
  // A socket that opens late must not compete with the new one.
  relayer.on('relayer_connect', close)
  heartbeat.stop()
  close()
}

/** Drops the client so the next one starts clean. Saved sessions stay in the browser. */
function discard() {
  const old = live
  client = live = undefined
  starts++
  // The library keeps one shared core for each page and would hand the broken one back.
  const shared = globalThis as Record<string, unknown>
  delete shared._walletConnectCore_
  delete shared._walletConnectCore__count
  if (old) retire(old)
}

const note = (at: Step, e: unknown) => console.warn(`Rossby phone link, step "${at}":`, e instanceof Error ? e.message : e)

/** Runs `work` with a connected client. Each new try gets a fresh client and the other relay address. */
async function tryAll<T>(work: (c: SignClient) => Promise<T>, wanted: () => boolean, onRetry?: () => void): Promise<T> {
  for (let i = 0; ; ) {
    if (i) onRetry?.()
    const refused = new Promise<never>((_, reject) => (refusal = reject))
    try {
      return await within(Promise.race([open(RELAYS[i % RELAYS.length]).then(work), refused]), TRIES_MS[i])
    } catch (e) {
      const at: Step = e instanceof Stuck ? e.step : !navigator.onLine ? 'offline' : step === 'reach' && live?.core.relayer.connected ? 'code' : step
      discard()
      if (!wanted()) throw e
      // Time away says nothing about the network, so it does not use up a try.
      if (e instanceof Away) continue
      if (at !== 'refused') note(at, e)
      if (at === 'refused' || ++i === TRIES_MS.length) throw new Stuck(at)
      await new Promise((r) => setTimeout(r, 1000))
    } finally {
      refusal = undefined
    }
  }
}

/** Reconnects when the person comes back from the wallet app, so an answer given meanwhile arrives. */
const reconnectOnReturn = () => onReturn(() => live?.core.relayer.restartTransport().catch(() => {}))

const drop = (c: SignClient, topic: string) => c.disconnect({ topic, reason: { code: 6000, message: 'User disconnected.' } }).catch(() => {})

/** Pairs with the phone app. `onLink` gets the link to scan or open, `onRetry` runs before each new try. The result is the account it shared. */
export function connectPhone(onLink: (uri: string) => void, onRetry?: () => void): Promise<string> {
  let wanted = true
  const work = (async () => {
    const { c, uri, answer } = await tryAll(async (c) => {
      const { uri, approval } = await c.connect({ optionalNamespaces: { stellar: { chains: [CHAIN], methods: [METHOD], events: ['accountsChanged'] } } })
      if (!uri) throw new Error('no pairing link')
      // Asked for at once: an answer that comes before this call is lost.
      const answer = approval()
      answer.catch(() => {})
      return { c, uri, answer }
    }, () => wanted, onRetry)
    if (wanted) onLink(uri)
    const done = reconnectOnReturn()
    const next = await answer.finally(done)
    const account = accountOf(next)
    if (!wanted || !account) {
      void drop(c, next.topic)
      throw new Error('wrong network')
    }
    const old = session
    session = next
    if (old) void drop(c, old.topic)
    return account
  })().catch(plainly)
  return waitFor(work).catch((e) => {
    wanted = false
    throw e
  })
}

/** Picks up the last connection after a reload, and returns its account. */
export async function restorePhone(): Promise<string | null> {
  const c = await open()
  const saved = c.session.getAll().filter((x) => x.expiry * 1000 > Date.now() && accountOf(x))
  session = saved.sort((a, b) => b.expiry - a.expiry)[0] ?? null
  return session && accountOf(session)
}

/** Prepares one transaction, asks the phone app to sign it, and returns it signed. */
export function signOnPhone(prepare: () => Promise<string>): Promise<string> {
  let wanted = true
  const ask = async (c: SignClient, xdr: string) => {
    if (!wanted) throw new Error('stopped')
    if (!session) throw new Error('connection not found')
    const result = await c.request<{ signedXDR?: string }>({ topic: session.topic, chainId: CHAIN, expiry: ANSWER_SECONDS, request: { method: METHOD, params: { xdr } } })
    if (!result?.signedXDR) throw new Error('nothing signed')
    return result.signedXDR
  }
  const work = async () => {
    // The link comes first, because a prepared transaction is only valid for a few minutes.
    const c = await tryAll(async (c) => {
      if (!c.core.relayer.connected) await c.core.relayer.transportOpen()
      return c
    }, () => wanted)
    const xdr = await prepare()
    const done = reconnectOnReturn()
    return ask(c, xdr).catch(plainly).finally(done)
  }
  return waitFor(work()).catch((e) => {
    wanted = false
    throw e
  })
}

export async function disconnectPhone() {
  stopWaiting()
  const topic = session?.topic
  session = null
  if (topic) await drop(await open(), topic)
}
