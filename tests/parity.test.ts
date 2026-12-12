// Simple Budget runs dashboards on DuckDB compiled to WebAssembly; Simple Viz on native DuckDB. For every compiled
// chart query in the corpus (fixtures/chart-sql.jsonl, recorded from Simple Viz's chart and model tests), over the
// same seeded tables, both must give the same values once each engine's results go through query/result.ts.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api'
import { asTextSql, numberCells, type Cell } from '../src/query/result'
import { checkBudgetTable, finishSelect, stageRow } from '../src/link'

type Corpus = { sql: string; tables: Record<string, { name: string; type: string }[]> }
const corpus: Corpus[] = readFileSync(path.join(import.meta.dirname, 'fixtures/chart-sql.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

const q = (s: string) => `"${s.replace(/"/g, '""')}"`
/** Deterministic rows for a column type: the same SQL seeds both engines. */
function seed(type: string, k: number): string {
  const nul = (e: string) => `CASE WHEN (i + ${k}) % 11 = 0 THEN NULL ELSE ${e} END`
  if (type === 'VARCHAR') return nul(`chr(97 + ((i * 7 + ${k}) % 5)::INTEGER)`)
  if (type === 'INTEGER' || type === 'BIGINT') return nul(`((i * 13 + ${k}) % 17 - 3)::${type}`)
  if (type === 'DOUBLE') return nul(`((i * 31 + ${k}) % 97) / 7.0`)
  if (type.startsWith('DECIMAL')) return nul(`(((i * 11 + ${k}) % 90) / 10)::${type}`)
  if (type === 'DATE') return nul(`DATE '2024-01-01' + ((i * 37 + ${k}) % 400)::INTEGER`)
  throw new Error(`no seed for ${type}`)
}
const setup = (tables: Corpus['tables']) =>
  Object.entries(tables).flatMap(([t, cols]) => [
    `CREATE OR REPLACE TABLE ${q(t)} (${cols.map((c) => `${q(c.name)} ${c.type}`).join(', ')})`,
    `INSERT INTO ${q(t)} SELECT ${cols.map((c, k) => seed(c.type, k)).join(', ')} FROM range(40) r(i)`
  ])

type Engine = { run(sql: string): Promise<void>; rows(sql: string): Promise<{ columns: { name: string; type: string }[]; rows: Cell[][] }> }

async function native(): Promise<Engine> {
  const c: DuckDBConnection = await (await DuckDBInstance.create(':memory:')).connect()
  return {
    run: async (s) => void (await c.run(s)),
    rows: async (s) => {
      const r = await c.runAndReadAll(s)
      const columns = r.columnNames().map((name, i) => ({ name, type: r.columnType(i).toString() }))
      return { columns, rows: numberCells(columns, r.getRowsJson() as Cell[][]) }
    }
  }
}

async function wasm(): Promise<Engine> {
  const require = createRequire(import.meta.url)
  const dist = path.dirname(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs'))
  const duckdb = require(path.join(dist, 'duckdb-node-blocking.cjs'))
  const db = await duckdb.createDuckDB({ base: { mainModule: path.join(dist, 'duckdb-base.wasm'), mainWorker: '' } }, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME)
  await db.instantiate()
  const c = db.connect()
  for (const s of ['SET autoinstall_known_extensions=false', 'SET autoload_known_extensions=false', 'SET enable_external_access=false', 'SET lock_configuration=true']) c.query(s)
  type T = { numRows: number; getChildAt(i: number): { get(r: number): Cell }; toArray(): { toJSON(): Record<string, string> }[] }
  return {
    run: async (s) => void c.query(s),
    rows: async (s) => {
      const columns = (c.query(`DESCRIBE ${s}`) as T).toArray().map((r) => ({ name: r.toJSON().column_name, type: r.toJSON().column_type }))
      const t = c.query(asTextSql(s, columns, 1e9)) as T
      const rows: Cell[][] = []
      for (let r = 0; r < t.numRows; r++) rows.push(columns.map((_, i) => t.getChildAt(i).get(r)))
      return { columns, rows: numberCells(columns, rows) }
    }
  }
}

// Row order without ORDER BY and the last bits of a float sum may differ between engines; values may not.
const canon = (rows: Cell[][]) => rows.map((r) => JSON.stringify(r.map((v) => (typeof v === 'number' ? Number(v.toPrecision(12)) : v)))).sort()

describe('the same values from native DuckDB and WebAssembly', () => {
  let a: Engine
  let b: Engine
  beforeAll(async () => {
    ;[a, b] = await Promise.all([native(), wasm()])
  }, 120_000)

  it(`every compiled chart in the corpus (${corpus.length})`, async () => {
    let compared = 0
    for (const [i, c] of corpus.entries()) {
      for (const s of setup(c.tables)) {
        await a.run(s)
        await b.run(s)
      }
      const [x, y] = await Promise.all([a.rows(c.sql).catch((e: Error) => e), b.rows(c.sql).catch((e: Error) => e)])
      // A query the tests meant to fail fails in both.
      expect(x instanceof Error, `#${i} fails in one engine only: ${x instanceof Error ? x.message : (y as Error).message}`).toBe(y instanceof Error)
      if (x instanceof Error || y instanceof Error) continue
      expect(y.columns, `#${i} columns`).toEqual(x.columns)
      expect(canon(y.rows), `#${i} rows`).toEqual(canon(x.rows))
      compared++
    }
    expect(compared).toBeGreaterThan(60)
  }, 120_000)

  it('a Simple Budget table loads to the same values', async () => {
    const t = { ref: 'transactions', columns: [{ name: 'date', type: 'DATE' }, { name: 'amount', type: 'DECIMAL(18,2)' }, { name: 'payee', type: 'VARCHAR' }, { name: 'txn_id', type: 'BIGINT' }, { name: 'pending', type: 'BOOLEAN' }], rows: [['2026-01-31', -1234, 'Café', 9007199254740991, true], ['2026-02-01', 5, null, 1, false], [null, null, 'x', null, null]] }
    const lt = checkBudgetTable(t)
    const staged = t.rows.map((r) => stageRow(lt, r))
    const lit = (v: Cell) => (v === null ? 'NULL' : typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v))
    for (const e of [a, b]) {
      await e.run('CREATE OR REPLACE TABLE stage (date VARCHAR, amount BIGINT, payee VARCHAR, txn_id BIGINT, pending BOOLEAN)')
      await e.run(`INSERT INTO stage VALUES ${staged.map((r) => `(${r.map(lit).join(', ')})`).join(', ')}`)
      await e.run(`CREATE OR REPLACE TABLE transactions AS ${finishSelect(lt, 'stage')}`)
    }
    const [x, y] = await Promise.all([a.rows('SELECT * FROM transactions ORDER BY txn_id NULLS LAST'), b.rows('SELECT * FROM transactions ORDER BY txn_id NULLS LAST')])
    expect(y).toEqual(x)
    expect(x.rows[0]).toEqual(['2026-02-01', 0.05, null, 1, false])
    expect(x.rows[1]).toEqual(['2026-01-31', -12.34, 'Café', 9007199254740991, true])
  })
})
