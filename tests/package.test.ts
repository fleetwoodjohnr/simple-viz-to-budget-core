// The .simpleviz package: what a good one keeps, and a corpus of hostile ones, each refused or defused.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api'
import { applyMapping, checkPackageSql, comparePackages, compat, ENGINE_VERSION, mapFields, packageSqlRules, parsePackage, PackageError, type DashboardPackage } from '../src/package'
import { sqlProblems } from '../src/sql/gate'

const good = (): DashboardPackage => ({
  format: 'simple-viz-dashboard',
  schemaVersion: 1,
  id: '0b7c2c8e-1c2d-4c38-9a59-6d0f5c1f7e11',
  revision: 3,
  baseRevision: 2,
  name: 'Spending',
  createdAt: 1,
  updatedAt: 2,
  app: { name: 'Simple Viz', version: '0.4.0' },
  engine: { version: ENGINE_VERSION, requires: '1.0.0' },
  home: 'd1',
  dashboards: [
    {
      id: 'd1',
      name: 'Overview',
      size: { mode: 'fit', w: 1366, h: 768 },
      items: [
        { id: 'i1', kind: 'chart', chartId: 'c1', x: 0, y: 0, w: 400, h: 300 },
        { id: 'i2', kind: 'image', image: 'data:image/png;base64,iVBORw0KGgo=', x: 0, y: 0, w: 10, h: 10 },
        { id: 'i3', kind: 'filter', filter: { field: 'merchant', mode: 'list' }, x: 0, y: 0, w: 10, h: 10 }
      ],
      actions: [{ id: 'a1', kind: 'url', source: '*', target: 'https://example.com/search?q={merchant}' }],
      updatedAt: 1
    }
  ],
  charts: [{ id: 'c1', name: 'By merchant', dataset: 'transactions', type: 'bar', enc: { x: [{ field: 'merchant' }], y: [{ field: 'spending', agg: 'sum' }], detail: [], tooltip: [] }, filters: [{ id: 'f1', field: 'spending', op: 'gte', values: [0] }], options: {}, updatedAt: 1 }],
  calcs: [{ id: 'k1', dataset: 'transactions', name: 'Big', formula: '[spending] > 100' }],
  params: [],
  hierarchies: [],
  datasets: [{ name: 'by_month', sql: 'SELECT date_trunc(\'month\', date) AS month, sum(spending) AS spent FROM transactions GROUP BY ALL' }],
  models: [],
  maps: [],
  requires: { source: 'simple-budget', tables: [{ name: 'transactions', columns: [{ name: 'date', type: 'DATE' }, { name: 'merchant', type: 'VARCHAR' }, { name: 'spending', type: 'DECIMAL(18,2)' }] }] }
})
const parse = (p: unknown) => parsePackage(JSON.stringify(p))

describe('a dashboard package', () => {
  it('keeps everything a good package has', () => {
    const { pkg, problems } = parse(good())
    expect(problems).toEqual([])
    expect(pkg).toMatchObject({ id: good().id, revision: 3, baseRevision: 2, home: 'd1', name: 'Spending' })
    expect(pkg.dashboards[0].items).toHaveLength(3)
    expect(pkg.dashboards[0].actions).toHaveLength(1)
    expect(pkg.charts[0].enc.y[0]).toMatchObject({ field: 'spending', agg: 'sum' })
    expect(compat(pkg)).toEqual([])
  })

  it('asks for a newer app when the package needs a newer engine', () => {
    const { pkg } = parse({ ...good(), engine: { version: '1.4.0', requires: '1.3.0' } })
    expect(compat(pkg, '1.0.0')[0]).toMatch(/Update the app/)
    expect(compat(pkg, '1.3.0')).toEqual([])
  })

  it('finds the columns a package needs that Simple Budget doesn’t offer, and renames them everywhere', () => {
    const { pkg } = parse(good())
    const missing = mapFields(pkg, [{ name: 'transactions', columns: [{ name: 'date', type: 'DATE' }, { name: 'merchant', type: 'VARCHAR' }, { name: 'outflow', type: 'DECIMAL(18,2)' }] }])
    expect(missing).toEqual([{ table: 'transactions', column: 'spending', type: 'DECIMAL(18,2)', candidates: ['outflow'] }])
    const m = applyMapping(pkg, 'transactions', { spending: 'outflow' })
    expect(m.charts[0].enc.y[0].field).toBe('outflow')
    expect(m.charts[0].filters[0].field).toBe('outflow')
    expect(m.calcs[0].formula).toBe('[outflow] > 100')
    expect(m.datasets[0].sql).toBe("SELECT date_trunc('month', date) AS month, sum(outflow) AS spent FROM transactions GROUP BY ALL")
    expect(mapFields(m, [{ name: 'transactions', columns: [{ name: 'date', type: 'DATE' }, { name: 'merchant', type: 'VARCHAR' }, { name: 'outflow', type: 'DECIMAL(18,2)' }] }])).toEqual([])
    // Text that merely looks like the name is left alone.
    expect(applyMapping({ ...pkg, datasets: [{ name: 'x', sql: "SELECT 'spending' AS label, spending_total FROM transactions" }] }, 'transactions', { spending: 'outflow' }).datasets[0].sql).toBe("SELECT 'spending' AS label, spending_total FROM transactions")
    expect(() => applyMapping(pkg, 'transactions', { spending: 'x; DROP' })).toThrow(PackageError)
  })
})

describe('a hostile package', () => {
  it.each([
    ['not JSON', '{'],
    ['another format', JSON.stringify({ ...good(), format: 'something-else' })],
    ['a newer schema', JSON.stringify({ ...good(), schemaVersion: 99 })],
    ['a prototype key', JSON.stringify(good()).replace('"name":"Spending"', '"name":"Spending","__proto__":{"admin":true}')],
    ['a constructor key', JSON.stringify({ ...good(), charts: [{ ...good().charts[0], constructor: { prototype: {} } }] })],
    ['deep nesting', JSON.stringify({ ...good(), x: JSON.parse('['.repeat(200) + ']'.repeat(200)) })],
    ['more than 20 MB', JSON.stringify({ ...good(), pad: 'x'.repeat(21 * 1024 * 1024) })],
    ['no dashboards', JSON.stringify({ ...good(), dashboards: [] })],
    ['another source', JSON.stringify({ ...good(), requires: { source: 'postgres', tables: [] } })],
    ['a bad engine version', JSON.stringify({ ...good(), engine: { version: 'x', requires: '1.0' } })]
  ])('refuses %s', (_what, text) => {
    expect(() => parsePackage(text)).toThrow(PackageError)
  })

  it('drops links to anything but web and email addresses', () => {
    for (const target of ['javascript:alert(1)', 'file:///etc/passwd', 'vbscript:x', 'data:text/html,<script>', 'simple-budget://x', '{merchant}']) {
      const d = good().dashboards[0]
      const { pkg, problems } = parse({ ...good(), dashboards: [{ ...d, actions: [{ id: 'a', kind: 'url', source: '*', target }] }] })
      expect(pkg.dashboards[0].actions, target).toEqual([])
      expect(problems.join(' ')).toMatch(/web or email/)
    }
  })

  it('drops images that aren’t pictures, SVG included', () => {
    for (const image of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/x.png', 'data:text/html;base64,PHA+', 'data:image/png;base64,"><script>']) {
      const d = good().dashboards[0]
      const { pkg } = parse({ ...good(), dashboards: [{ ...d, items: [{ id: 'i', kind: 'image', image, x: 0, y: 0, w: 1, h: 1 }] }] })
      expect(pkg.dashboards[0].items, image).toEqual([])
    }
  })

  it('drops charts over tables it doesn’t declare, a .svisual path, and bad table names', () => {
    const { pkg, problems } = parse({
      ...good(),
      charts: [...good().charts, { ...good().charts[0], id: 'c2', dataset: 'secrets' }, { ...good().charts[0], id: 'c3', publish: { path: '/home/x/.bashrc' } }],
      requires: { source: 'simple-budget', tables: [...good().requires.tables, { name: 'x"; DROP', columns: [] }] }
    })
    expect(pkg.charts.map((c) => c.id)).toEqual(['c1', 'c3'])
    expect(pkg.charts[1]).not.toHaveProperty('publish')
    expect(pkg.requires.tables.map((t) => t.name)).toEqual(['transactions'])
    expect(problems.join(' ')).toMatch(/secrets/)
  })

  it('says what changed between two revisions', () => {
    const a = good()
    const b = good()
    b.name = 'Spending 2'
    b.charts = [{ ...b.charts[0], name: 'By store' }, { ...b.charts[0], id: 'c9', name: 'New one' }]
    b.datasets = []
    b.dashboards[0].updatedAt = 99
    expect(comparePackages(a, b)).toEqual(['Renamed “Spending” to “Spending 2”', 'Changed chart “By merchant” (now “By store”)', 'Added chart “New one”', 'Removed dataset “by_month”'])
    expect(comparePackages(a, good())).toEqual([])
  })

  it('refuses an id that could pass for a command-line option', () => {
    expect(() => parse({ ...good(), id: '--inspect-brk' })).toThrow(PackageError)
  })

  it('drops a dataset named like a table or another dataset (one name, one relation)', () => {
    const { pkg, problems } = parse({ ...good(), datasets: [...good().datasets, { name: 'Transactions', sql: 'SELECT 1' }, { name: 'BY_MONTH', sql: 'SELECT 2' }] })
    expect(pkg.datasets.map((d) => d.name)).toEqual(['by_month'])
    expect(problems).toHaveLength(2)
  })
})

describe('package SQL through the gate', () => {
  let db: DuckDBInstance
  let c: DuckDBConnection
  const scalar = async (q: string) => String((await c.runAndReadAll(q)).getRows()[0][0])
  beforeAll(async () => {
    db = await DuckDBInstance.create(':memory:')
    c = await db.connect()
  })
  afterAll(() => c?.closeSync())
  const rules = packageSqlRules(parse(good()).pkg)

  it('checks every dataset of a package', async () => {
    expect(await checkPackageSql(parse(good()).pkg, scalar)).toEqual([])
    const bad = parse({ ...good(), datasets: [...good().datasets, { name: 'leak', sql: "SELECT * FROM read_csv('/etc/passwd')" }] }).pkg
    expect((await checkPackageSql(bad, scalar))[0]).toMatch(/^leak: /)
  })

  it('lets a package read its tables and datasets', async () => {
    expect(await sqlProblems(good().datasets[0].sql, scalar, rules)).toEqual([])
    expect(await sqlProblems('SELECT * FROM by_month JOIN transactions USING (month)', scalar, rules)).toEqual([])
  })

  it('can’t read the environment: getenv exists only in the DuckDB shell', async () => {
    await expect(c.run("SELECT getenv('HOME')")).rejects.toThrow(/getenv/)
  })

  it.each([
    ['COPY out', "COPY (SELECT 1) TO '/tmp/x.csv'"],
    ['ATTACH', "ATTACH '/home/x/budget.db' AS b"],
    ['a file', "SELECT * FROM read_csv('/etc/passwd')"],
    ['a file by path', "SELECT * FROM '/etc/passwd'"],
    ['INSTALL', 'INSTALL httpfs'],
    ['LOAD', 'LOAD httpfs'],
    ['PRAGMA', 'PRAGMA database_list'],
    ['SET', "SET enable_external_access = true"],
    ['two statements', 'SELECT 1; SELECT 2'],
    ['a table it doesn’t declare', 'SELECT * FROM accounts'],
    ['the catalog', 'SELECT * FROM information_schema.tables'],
    ['duckdb_ functions', 'SELECT * FROM duckdb_settings()'],
    ['query()', "SELECT * FROM query('SELECT 1')"],
    ['a web address', "SELECT * FROM read_parquet('https://example.com/x.parquet')"],
    ['a write', 'CREATE TABLE x AS SELECT 1'],
    ['a delete', 'DELETE FROM transactions']
  ])('refuses %s', async (_what, sql) => {
    expect((await sqlProblems(sql, scalar, rules)).length).toBeGreaterThan(0)
  })
})
