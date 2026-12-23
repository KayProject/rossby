import type { SessionTypes } from '@walletconnect/types'

type SignClient = InstanceType<typeof import('@walletconnect/sign-client').SignClient>

const PROJECT = (process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? '').trim()
const CHAIN = 'stellar:testnet'
const METHOD = 'stellar_signXDR'
// The shortest request WalletConnect accepts, and as long as a prepared transaction stays valid.
const ANSWER_SECONDS = 300
const REACH_MS = 20000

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

const ENDED = 'Varial closed the connection. Connect again to carry on.'

/** Turns what WalletConnect or the phone app reported into a sentence the person can act on. */
export function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? '')
  if (/disconnected/i.test(text)) return ENDED
  if (/reject|declin|denied/i.test(text)) return 'You closed the request in Varial, so nothing was sent. Try again when you’re ready.'
  if (/switch to|wrong network/i.test(text)) return 'Varial is on another network. In Varial, open Settings, then Network, and choose Testnet.'
  if (/connection not found|no matching key|session topic/i.test(text)) return 'Varial is showing another account, or the connection has ended. Switch back to the account you connected, or disconnect here and connect again.'
  if (/not authenticated|log ?in|unlock/i.test(text)) return 'Varial is locked. Unlock it and try again.'
  if (/expired/i.test(text)) return 'Varial didn’t answer within five minutes, so nothing was sent. Check that it is unlocked and on Testnet, then try again.'
  if (/socket|network|internet|publish|relay|connection|timed? ?out/i.test(text)) return 'Couldn’t reach WalletConnect, which links this page to your phone. Check your connection and try again.'
  return 'Varial couldn’t finish this. Try again.'
}

/** Ends the current wait for the phone. */
let end: ((reason: Error) => void) | undefined
export const stopWaiting = () => end?.(new Error('You stopped waiting for your phone, so nothing was sent.'))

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

function within<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('timed out')), REACH_MS)))]).finally(() => clearTimeout(timer))
}

let session: SessionTypes.Struct | null = null
let ended = () => {}
/** Runs when the phone closes the connection or it runs out. */
export const onPhoneEnd = (run: () => void) => (ended = run)

let client: Promise<SignClient> | undefined
function open(): Promise<SignClient> {
  client ??= start().catch((e) => {
    client = undefined
    throw e
  })
  return client
}

async function start(): Promise<SignClient> {
  const { SignClient } = await import('@walletconnect/sign-client')
  const { origin } = window.location
  const c = await SignClient.init({
    projectId: PROJECT,
    telemetryEnabled: false,
    logger: 'silent',
    // Varial refuses to sign for a page whose address differs from this one.
    metadata: { name: 'Rossby', description: 'Lost and found for Stellar payments, on testnet.', url: origin, icons: [`${origin}/apple-icon.png`] },
  })
  const over = ({ topic }: { topic: string }) => {
    if (topic !== session?.topic) return
    session = null
    end?.(new Error(ENDED))
    ended()
  }
  c.on('session_delete', over)
  c.on('session_expire', over)
  return c
}

const drop = (c: SignClient, topic: string) => c.disconnect({ topic, reason: { code: 6000, message: 'User disconnected.' } }).catch(() => {})

/** Pairs with the phone app. `onLink` gets the link to scan or open; the result is the account it shared. */
export function connectPhone(onLink: (uri: string) => void): Promise<string> {
  let wanted = true
  const work = (async () => {
    const c = await within(open())
    const { uri, approval } = await within(c.connect({ optionalNamespaces: { stellar: { chains: [CHAIN], methods: [METHOD], events: ['accountsChanged'] } } }))
    if (!uri) throw new Error('relay')
    if (wanted) onLink(uri)
    const next = await approval()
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
  const live = c.session.getAll().filter((x) => x.expiry * 1000 > Date.now() && accountOf(x))
  session = live.sort((a, b) => b.expiry - a.expiry)[0] ?? null
  return session && accountOf(session)
}

/** Prepares one transaction, asks the phone app to sign it, and returns it signed. */
export function signOnPhone(prepare: () => Promise<string>): Promise<string> {
  let wanted = true
  const ask = async (xdr: string) => {
    const c = await open()
    if (!wanted) throw new Error('stopped')
    if (!session) throw new Error('connection not found')
    const result = await c.request<{ signedXDR?: string }>({ topic: session.topic, chainId: CHAIN, expiry: ANSWER_SECONDS, request: { method: METHOD, params: { xdr } } })
    if (!result?.signedXDR) throw new Error('nothing signed')
    return result.signedXDR
  }
  return waitFor(prepare().then((xdr) => ask(xdr).catch(plainly))).catch((e) => {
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
