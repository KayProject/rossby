import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { DepositState, Reason } from './types.ts'

// Local copy of what the contract and the payment events say, plus invoice notes and retry times.
// Amounts are whole numbers of 1e-7 units stored as text. Times are milliseconds unless they are ISO text.
export type DepositRow = {
  id: string
  original_tx: string
  route: 'contract' | 'intake'
  token: string
  /** What this record covers. */
  amount: string
  /** What the payment brought in. */
  arrived_amount: string
  sender: string
  named: string | null
  arrived_ledger: number
  arrived_at: string
  /** The deposit this one was split from. */
  parent: string | null
  state: DepositState
  /** Receipt holder: a customer or invoice number. */
  customer: string | null
  reason: Reason | null
  needs_id: number
  needs_approval: number
  approved: number
  expires_at: number | null
  ready_at: number | null
  refund_to: string | null
  credit_to: string | null
  /** Ledger in which the contract recorded the deposit. */
  recorded_ledger: number | null
  read_ledger: number
  /** Ledger of the newest contract event not read back yet, or 0. */
  dirty: number
  /** 1 when the payment can never be recorded. */
  blocked: number
  error: string | null
  attempts: number
  next_attempt_at: number | null
}

export type InvoiceRow = {
  id: string
  note: string
  token: string
  amount: string
  paid: string
  excess: string
  cancelled: number
  created_at: string
  /** 0 until the contract has the invoice. */
  confirmed: number
  read_ledger: number
  dirty: number
}

export type StepRow = { deposit: string; kind: string; tx: string; at: string }

const migrations = [
  `CREATE TABLE deposits (
     id TEXT PRIMARY KEY,
     original_tx TEXT NOT NULL,
     route TEXT NOT NULL CHECK (route IN ('contract','intake')),
     token TEXT NOT NULL,
     amount TEXT NOT NULL,
     arrived_amount TEXT NOT NULL,
     sender TEXT NOT NULL,
     named TEXT,
     arrived_ledger INTEGER NOT NULL,
     arrived_at TEXT NOT NULL,
     parent TEXT,
     state TEXT NOT NULL DEFAULT 'seen',
     customer TEXT,
     reason TEXT,
     needs_id INTEGER NOT NULL DEFAULT 0,
     needs_approval INTEGER NOT NULL DEFAULT 0,
     approved INTEGER NOT NULL DEFAULT 0,
     expires_at INTEGER,
     ready_at INTEGER,
     refund_to TEXT,
     credit_to TEXT,
     recorded_ledger INTEGER,
     read_ledger INTEGER NOT NULL DEFAULT 0,
     dirty INTEGER NOT NULL DEFAULT 0,
     blocked INTEGER NOT NULL DEFAULT 0,
     error TEXT,
     attempts INTEGER NOT NULL DEFAULT 0,
     next_attempt_at INTEGER
   );
   CREATE INDEX deposits_state ON deposits(state);
   CREATE INDEX deposits_tx ON deposits(original_tx);
   CREATE INDEX deposits_named ON deposits(named);
   CREATE INDEX deposits_customer ON deposits(customer);
   CREATE TABLE steps (
     deposit TEXT NOT NULL,
     kind TEXT NOT NULL,
     tx TEXT NOT NULL,
     at TEXT NOT NULL,
     PRIMARY KEY (deposit, kind, tx)
   );
   CREATE TABLE invoices (
     id TEXT PRIMARY KEY,
     note TEXT NOT NULL DEFAULT '',
     token TEXT NOT NULL,
     amount TEXT NOT NULL,
     paid TEXT NOT NULL DEFAULT '0',
     excess TEXT NOT NULL DEFAULT '0',
     cancelled INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     confirmed INTEGER NOT NULL DEFAULT 0,
     read_ledger INTEGER NOT NULL DEFAULT 0,
     dirty INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE customers (id TEXT PRIMARY KEY);
   CREATE TABLE custodians (account TEXT PRIMARY KEY, voucher TEXT);
   CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE lease (name TEXT PRIMARY KEY, holder TEXT NOT NULL, until INTEGER NOT NULL);`,
]

export class Db {
  readonly sql: DatabaseSync

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
    this.sql = new DatabaseSync(file, { timeout: 5000 })
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;')
    this.tx(() => {
      const { user_version: from } = this.sql.prepare('PRAGMA user_version').get() as { user_version: number }
      for (const m of migrations.slice(from)) this.sql.exec(m)
      this.sql.exec(`PRAGMA user_version = ${migrations.length}`)
    })
  }

  close() {
    this.sql.close()
  }

  // The write lock is taken up front, so two processes cannot interleave.
  tx<T>(run: () => T): T {
    this.sql.exec('BEGIN IMMEDIATE')
    try {
      const out = run()
      this.sql.exec('COMMIT')
      return out
    } catch (e) {
      this.sql.exec('ROLLBACK')
      throw e
    }
  }

  all<T>(query: string, ...args: (string | number | null)[]): T[] {
    return this.sql.prepare(query).all(...args) as T[]
  }
  one<T>(query: string, ...args: (string | number | null)[]): T | undefined {
    return this.sql.prepare(query).get(...args) as T | undefined
  }
  run(query: string, ...args: (string | number | null)[]): number {
    return Number(this.sql.prepare(query).run(...args).changes)
  }

  deposit = (id: string) => this.one<DepositRow>('SELECT * FROM deposits WHERE id = ?', id)
  invoice = (id: string) => this.one<InvoiceRow>('SELECT * FROM invoices WHERE id = ?', id)

  patch(table: 'deposits' | 'invoices', id: string, fields: Record<string, string | number | null>): void {
    const keys = Object.keys(fields)
    if (keys.length) this.run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(fields), id)
  }

  step(deposit: string, kind: string, tx: string, at: string): boolean {
    return this.run('INSERT OR IGNORE INTO steps (deposit, kind, tx, at) VALUES (?, ?, ?, ?)', deposit, kind, tx, at) > 0
  }
  steps = (deposit: string) => this.all<StepRow>('SELECT * FROM steps WHERE deposit = ? ORDER BY at, rowid', deposit)

  get<T>(key: string): T | undefined {
    const row = this.one<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)
    return row && (JSON.parse(row.value) as T)
  }
  set(key: string, value: unknown): void {
    this.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value))
  }

  addCustomers(ids: string[]): void {
    for (const id of ids) this.run('INSERT OR IGNORE INTO customers (id) VALUES (?)', id)
  }
  hasCustomer = (id: string) => !!this.one('SELECT 1 FROM customers WHERE id = ?', id)

  addCustodian(account: string, voucher: string | null): void {
    this.run('INSERT INTO custodians (account, voucher) VALUES (?, ?) ON CONFLICT (account) DO UPDATE SET voucher = coalesce(excluded.voucher, voucher)', account, voucher)
  }
  isCustodian = (account: string) => !!this.one('SELECT 1 FROM custodians WHERE account = ?', account)

  // Named locks shared by every process that uses this file. An owner that dies loses the lock when it runs out.
  claimLease(name: string, holder: string, ms: number, now = Date.now()): boolean {
    return this.run(
      `INSERT INTO lease (name, holder, until) VALUES (?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, until = excluded.until WHERE lease.until < ?`,
      name, holder, now + ms, now) > 0
  }
  renewLease(name: string, holder: string, ms: number, now = Date.now()): boolean {
    return this.run('UPDATE lease SET until = ? WHERE name = ? AND holder = ?', now + ms, name, holder) > 0
  }
  releaseLease(name: string, holder: string): void {
    this.run('DELETE FROM lease WHERE name = ? AND holder = ?', name, holder)
  }
}

// Opens the database for one collector. A file that belongs to another collector is left alone and a second file is used.
export function openDb(file: string, collector: string): Db {
  const bind = (db: Db): string => db.tx(() => {
    const owner = db.get<string>('collector')
    if (!owner) db.set('collector', collector)
    return owner ?? collector
  })
  const db = new Db(file)
  if (bind(db) === collector) return db
  db.close()
  const other = new Db(file.replace(/(\.\w+)?$/, `-${collector.slice(-8)}$1`))
  if (bind(other) !== collector) throw new Error('the database belongs to another collector')
  return other
}
