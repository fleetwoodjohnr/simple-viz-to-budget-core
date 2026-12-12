// The .simpleviz dashboard package (docs/DASHBOARD_PACKAGE.md): dashboards, their charts and everything they use,
// over Simple Budget's tables. Never data rows, credentials or tokens. A package comes from a file or another app, so
// everything in it is checked here before an app keeps or shows it; its SQL is checked again by the app's SQL gate
// (packageSqlRules) and by the engine's lockdown when it runs.

import type { CalcField, Chart, Parameter } from '../types/charts'
import type { Dashboard, DashItem } from '../types/dashboards'
import type { CustomMap, Hierarchy, Model } from '../types/model'
import { isSafeExternalUrl } from '../urls'
import { SAFE_TABLE_FUNCTIONS, type GateRules } from '../sql/ast'
import { sqlProblems } from '../sql/gate'

export const PACKAGE_FORMAT = 'simple-viz-dashboard'
export const PACKAGE_SCHEMA = 1
/** This core's engine version: a package needing a newer one can't be shown by an app bundling this core. */
export const ENGINE_VERSION = '1.0.0'
export const MAX_PACKAGE_BYTES = 20 * 1024 * 1024
const MAX_DEPTH = 64
const MAX_NODES = 2_000_000

export interface PackageDataset {
  name: string
  sql: string
  description?: string
}

/** A Simple Budget table the package reads, with the columns it uses. */
export interface RequiredTable {
  name: string
  columns: { name: string; type: string }[]
}

export interface DashboardPackage {
  format: typeof PACKAGE_FORMAT
  schemaVersion: number
  /** Stable across revisions: republishing updates the same dashboard. */
  id: string
  revision: number
  /** The revision this one was made from (conflict detection). */
  baseRevision?: number
  name: string
  createdAt: number
  updatedAt: number
  app: { name: string; version: string }
  engine: { version: string; requires: string }
  /** The dashboard shown first. */
  home: string
  dashboards: Dashboard[]
  charts: Chart[]
  calcs: CalcField[]
  params: Parameter[]
  hierarchies: Hierarchy[]
  datasets: PackageDataset[]
  models: Model[]
  maps: CustomMap[]
  requires: { source: 'simple-budget'; tables: RequiredTable[] }
  placement?: { section?: string; home?: boolean }
}

export class PackageError extends Error {}

const TABLE = /^[a-z][a-z0-9_]{0,59}$/
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const SEMVER = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const str = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.slice(0, max) : d)
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Compares x.y.z versions: negative, zero or positive. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a)
  const pb = SEMVER.exec(b)
  if (!pa || !pb) return Number.NaN
  for (let i = 1; i <= 3; i++) if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) - Number(pb[i])
  return 0
}

/** Refuses prototype keys and anything too deep or too large to be a dashboard. */
function checkShape(v: unknown) {
  const stack: [unknown, number][] = [[v, 0]]
  let nodes = 0
  while (stack.length) {
    const [x, depth] = stack.pop()!
    if (++nodes > MAX_NODES) throw new PackageError('This dashboard package is too large.')
    if (depth > MAX_DEPTH) throw new PackageError('This dashboard package is nested too deeply.')
    if (Array.isArray(x)) for (const y of x) stack.push([y, depth + 1])
    else if (isObj(x))
      for (const k of Object.keys(x)) {
        if (FORBIDDEN_KEYS.has(k)) throw new PackageError('This dashboard package is damaged (it has a forbidden key).')
        stack.push([x[k], depth + 1])
      }
  }
}

/** Steps from each older schema version to the next. Add one per incompatible change; never edit old steps. */
const MIGRATIONS: Record<number, (p: Record<string, unknown>) => Record<string, unknown>> = {}

/**
 * Reads a package from its text: size, JSON, shape, version, then every part checked and normalized. Throws
 * PackageError for what can't be read; returns problems for parts it left out (unsafe links or images, references
 * to things the package doesn't have).
 */
export function parsePackage(text: string): { pkg: DashboardPackage; problems: string[] } {
  if (text.length > MAX_PACKAGE_BYTES) throw new PackageError('This dashboard package is larger than 20 MB.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new PackageError('This dashboard package is damaged (it isn’t valid JSON).')
  }
  checkShape(raw)
  if (!isObj(raw) || raw.format !== PACKAGE_FORMAT) throw new PackageError('This isn’t a Simple Viz dashboard package.')
  let p = raw
  const v = Number(p.schemaVersion)
  if (!Number.isInteger(v) || v < 1) throw new PackageError('This dashboard package is damaged (unknown version).')
  if (v > PACKAGE_SCHEMA) throw new PackageError('This dashboard package was made by a newer version. Update the app to open it.')
  for (let s = v; s < PACKAGE_SCHEMA; s++) p = MIGRATIONS[s](p)
  return normalize(p)
}

function normalize(p: Record<string, unknown>): { pkg: DashboardPackage; problems: string[] } {
  const problems: string[] = []
  const id = str(p.id, 64)
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(id)) throw new PackageError('This dashboard package is damaged (no id).')
  const engine = isObj(p.engine) ? p.engine : {}
  const requiresVersion = str(engine.requires, 20, ENGINE_VERSION)
  if (!SEMVER.test(requiresVersion)) throw new PackageError('This dashboard package is damaged (engine version).')
  const requires = isObj(p.requires) ? p.requires : {}
  if (requires.source !== 'simple-budget') throw new PackageError('This dashboard package doesn’t read Simple Budget.')
  const tables: RequiredTable[] = arr<Record<string, unknown>>(requires.tables)
    .filter((t) => isObj(t) && TABLE.test(str(t.name, 64)))
    .slice(0, 100)
    .map((t) => ({ name: t.name as string, columns: arr<Record<string, unknown>>(t.columns).filter((c) => isObj(c) && NAME.test(str(c.name, 64))).slice(0, 500).map((c) => ({ name: c.name as string, type: str(c.type, 40) })) }))

  const datasets: PackageDataset[] = []
  const taken = new Set(tables.map((t) => t.name.toLowerCase()))
  for (const d of arr<Record<string, unknown>>(p.datasets).slice(0, 500)) {
    if (!isObj(d) || !NAME.test(str(d.name, 64)) || typeof d.sql !== 'string' || d.sql.length > 1_000_000) {
      problems.push('A dataset without a valid name or SQL was left out.')
      continue
    }
    // One name, one relation: a dataset can't share its name with a table or another dataset.
    if (taken.has((d.name as string).toLowerCase())) {
      problems.push(`The dataset “${d.name as string}” has the same name as a table or another dataset; it was left out.`)
      continue
    }
    taken.add((d.name as string).toLowerCase())
    datasets.push({ name: d.name as string, sql: d.sql, ...(typeof d.description === 'string' ? { description: d.description.slice(0, 2000) } : {}) })
  }
  const relations = new Set([...tables.map((t) => t.name), ...datasets.map((d) => d.name)].map((n) => n.toLowerCase()))
  const models: Model[] = arr<Record<string, unknown>>(p.models)
    .filter((m) => isObj(m) && typeof m.id === 'string' && typeof m.name === 'string')
    .slice(0, 100)
    .map((m) => ({
      id: str(m.id, 64),
      name: str(m.name, 200),
      tables: arr<Record<string, unknown>>(m.tables).filter((t) => isObj(t) && typeof t.name === 'string').map((t) => ({ name: str(t.name, 64), ...(typeof t.source === 'string' ? { source: t.source.slice(0, 64) } : {}), x: num(t.x), y: num(t.y) })),
      relationships: arr<Record<string, unknown>>(m.relationships).filter((r) => isObj(r) && ['left', 'leftField', 'right', 'rightField'].every((k) => typeof r[k] === 'string')).map((r) => ({ id: str(r.id, 64), left: str(r.left, 64), leftField: str(r.leftField, 64), right: str(r.right, 64), rightField: str(r.rightField, 64) }))
    }))
  const modelNames = new Set(models.map((m) => m.name.toLowerCase()))

  const charts: Chart[] = []
  for (const c of arr<Record<string, unknown>>(p.charts).slice(0, 2000)) {
    if (!isObj(c) || typeof c.id !== 'string' || typeof c.dataset !== 'string' || typeof c.type !== 'string') continue
    if (!relations.has(c.dataset.toLowerCase()) && !modelNames.has(c.dataset.toLowerCase())) {
      problems.push(`The chart “${str(c.name, 100)}” reads ${c.dataset.slice(0, 64)}, which the package doesn’t have; it was left out.`)
      continue
    }
    // publish: a .svisual path on the computer that made the package; never carried over.
    const { publish: _publish, ...rest } = c
    charts.push({ filters: [], options: {}, ...rest, name: str(c.name, 200), enc: { x: [], y: [], detail: [], tooltip: [], ...(isObj(c.enc) ? c.enc : {}) }, updatedAt: num(c.updatedAt) } as unknown as Chart)
  }
  const chartIds = new Set(charts.map((c) => c.id))

  const dashboards: Dashboard[] = []
  const rawDash = arr<Record<string, unknown>>(p.dashboards).filter((d) => isObj(d) && typeof d.id === 'string').slice(0, 200)
  const dashIds = new Set(rawDash.map((d) => d.id as string))
  for (const d of rawDash) {
    const items: DashItem[] = []
    for (const it of arr<Record<string, unknown>>(d.items).slice(0, 1000)) {
      if (!isObj(it) || typeof it.id !== 'string' || typeof it.kind !== 'string') continue
      if (it.kind === 'chart' && !chartIds.has(str(it.chartId, 64))) continue
      if (it.kind === 'image' && !IMAGE.test(str(it.image, 15_000_000))) {
        problems.push('An image that isn’t a PNG, JPEG or WebP picture was left out.')
        continue
      }
      const item = { ...it, x: num(it.x), y: num(it.y), w: num(it.w, 100), h: num(it.h, 100) } as DashItem
      if (item.button?.action === 'navigate' && !dashIds.has(str(item.button.target, 64))) item.button = { ...item.button, target: undefined }
      items.push(item)
    }
    const actions = arr<Record<string, unknown>>(d.actions).filter((a) => {
      if (!isObj(a) || typeof a.kind !== 'string' || typeof a.target !== 'string') return false
      if (a.kind === 'url' && !isSafeExternalUrl(a.target.replace(/\{[^}]*\}|<[^>]*>/g, 'x'))) {
        problems.push('A link action to an address that isn’t a web or email address was left out.')
        return false
      }
      if (a.kind === 'navigate' && !dashIds.has(a.target)) return false
      return true
    }) as unknown as Dashboard['actions']
    const background = typeof d.background === 'string' && /^(#[0-9a-fA-F]{3,8}|[a-z]{3,20})$/.test(d.background) ? d.background : undefined
    dashboards.push({ size: { mode: 'fit', w: 1366, h: 768 }, ...d, name: str(d.name, 200, 'Dashboard'), items, actions, background, updatedAt: num(d.updatedAt) } as Dashboard)
  }
  if (!dashboards.length) throw new PackageError('This dashboard package has no dashboards.')
  const home = dashIds.has(str(p.home, 64)) ? (p.home as string) : dashboards[0].id

  const placement = isObj(p.placement) ? { ...(typeof p.placement.section === 'string' ? { section: p.placement.section.slice(0, 40) } : {}), ...(p.placement.home === true ? { home: true } : {}) } : undefined
  const app = isObj(p.app) ? p.app : {}
  const pkg: DashboardPackage = {
    format: PACKAGE_FORMAT,
    schemaVersion: PACKAGE_SCHEMA,
    id,
    revision: Math.max(1, Math.floor(num(p.revision, 1))),
    ...(Number.isInteger(p.baseRevision) ? { baseRevision: p.baseRevision as number } : {}),
    name: str(p.name, 200, 'Dashboard'),
    createdAt: num(p.createdAt),
    updatedAt: num(p.updatedAt),
    app: { name: str(app.name, 60), version: str(app.version, 20) },
    engine: { version: str(engine.version, 20), requires: requiresVersion },
    home,
    dashboards,
    charts,
    calcs: arr<Record<string, unknown>>(p.calcs).filter((c) => isObj(c) && typeof c.name === 'string' && typeof c.formula === 'string' && typeof c.dataset === 'string').slice(0, 2000) as unknown as CalcField[],
    params: arr<Record<string, unknown>>(p.params).filter((x) => isObj(x) && typeof x.name === 'string' && ['number', 'text', 'date', 'boolean'].includes(x.type as string)).slice(0, 500) as unknown as Parameter[],
    hierarchies: arr<Record<string, unknown>>(p.hierarchies).filter((h) => isObj(h) && typeof h.name === 'string' && Array.isArray(h.levels)).slice(0, 500) as unknown as Hierarchy[],
    datasets,
    models,
    maps: arr<Record<string, unknown>>(p.maps).filter((m) => isObj(m) && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.nameProp === 'string' && isObj(m.geojson) && m.geojson.type === 'FeatureCollection' && Array.isArray(m.geojson.features)) as unknown as CustomMap[],
    requires: { source: 'simple-budget', tables },
    ...(placement && Object.keys(placement).length ? { placement } : {})
  }
  return { pkg, problems: [...new Set(problems)] }
}

/** The SQL gate's rules for a package's SQL: Simple Budget's tables it declares and its own datasets, nothing else. */
export function packageSqlRules(pkg: DashboardPackage): GateRules {
  return { relations: new Set([...pkg.requires.tables.map((t) => t.name), ...pkg.datasets.map((d) => d.name)].map((n) => n.toLowerCase())), tableFunctions: SAFE_TABLE_FUNCTIONS }
}

/**
 * Every dataset's SQL through the gate (sql/gate.ts) with the package's rules, in order, so a dataset may read the
 * ones before it. `scalar` runs one query in the app's DuckDB and returns its single text value. Empty: all may run.
 * An app calls this before keeping a package; the runtime gates each query again as it runs.
 */
export async function checkPackageSql(pkg: DashboardPackage, scalar: (query: string) => Promise<string>): Promise<string[]> {
  const rules = packageSqlRules(pkg)
  const out: string[] = []
  for (const d of pkg.datasets) for (const p of await sqlProblems(d.sql, scalar, rules)) out.push(`${d.name}: ${p}`)
  return out
}

/** What stops an app with this engine from showing the package (empty: it can). */
export function compat(pkg: DashboardPackage, engineVersion = ENGINE_VERSION): string[] {
  const c = compareVersions(pkg.engine.requires, engineVersion)
  return Number.isNaN(c) || c > 0 ? [`This dashboard needs a newer version (engine ${pkg.engine.requires}; this app has ${engineVersion}). Update the app to show it.`] : []
}

export interface MissingField {
  table: string
  /** Absent: the whole table is missing. */
  column?: string
  type?: string
  /** Columns of the same type in that table, to choose from. */
  candidates: string[]
}

/** The tables and columns a package needs that the connected Simple Budget doesn't offer. */
export function mapFields(pkg: DashboardPackage, offered: { name: string; columns: { name: string; type: string }[] }[]): MissingField[] {
  const byName = new Map(offered.map((t) => [t.name.toLowerCase(), t]))
  const out: MissingField[] = []
  for (const t of pkg.requires.tables) {
    const have = byName.get(t.name.toLowerCase())
    if (!have) {
      out.push({ table: t.name, candidates: offered.map((x) => x.name) })
      continue
    }
    const cols = new Set(have.columns.map((c) => c.name.toLowerCase()))
    for (const c of t.columns) if (!cols.has(c.name.toLowerCase())) out.push({ table: t.name, column: c.name, type: c.type, candidates: have.columns.filter((x) => x.type === c.type).map((x) => x.name) })
  }
  return out
}

const reIdent = (name: string) => new RegExp(`(?<![A-Za-z0-9_"])("?)${name.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')}\\1(?![A-Za-z0-9_"])`, 'gi')

/**
 * Renames columns of one Simple Budget table everywhere the package uses them: field references of charts, filters
 * and hierarchies over that table, dashboard filters, calculation formulas ([column]) and dataset SQL (as identifiers, outside
 * string literals). The result is checked again (parsePackage, the SQL gate) like any package.
 */
export function applyMapping(pkg: DashboardPackage, table: string, renames: Record<string, string>): DashboardPackage {
  for (const to of Object.values(renames)) if (!NAME.test(to)) throw new PackageError(`“${to}” isn’t a column name.`)
  const lower = new Map(Object.entries(renames).map(([a, b]) => [a.toLowerCase(), b]))
  const t = table.toLowerCase()
  const field = (f: unknown) => (typeof f === 'string' ? (lower.get(f.toLowerCase()) ?? f) : f)
  // Field references: every `field` and `fields` value under a chart or hierarchy reading the table.
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (!isObj(v)) return v
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'field' || k === 'by' ? field(x) : k === 'fields' && Array.isArray(x) ? x.map(field) : walk(x)]))
  }
  const formula = (s: string) => s.replace(/\[([^\]]+)\]/g, (m, name: string) => (lower.has(name.toLowerCase()) ? `[${lower.get(name.toLowerCase())}]` : m))
  const sql = (s: string) =>
    s
      .split(/('(?:[^']|'')*')/)
      .map((part, i) => (i % 2 ? part : [...lower].reduce((acc, [from, to]) => acc.replace(reIdent(from), (_m, q: string) => `${q}${to}${q}`), part)))
      .join('')
  return {
    ...pkg,
    charts: pkg.charts.map((c) => (c.dataset.toLowerCase() === t ? (walk(c) as Chart) : c)),
    calcs: pkg.calcs.map((c) => (c.dataset.toLowerCase() === t ? { ...c, formula: formula(c.formula) } : c)),
    hierarchies: pkg.hierarchies.map((h) => (h.dataset.toLowerCase() === t ? (walk(h) as Hierarchy) : h)),
    // Dashboard filters name fields without their table: a column that is gone is renamed wherever it is named.
    dashboards: walk(pkg.dashboards) as Dashboard[],
    datasets: pkg.datasets.map((d) => (reIdent(table).test(d.sql) ? { ...d, sql: sql(d.sql) } : d)),
    requires: { ...pkg.requires, tables: pkg.requires.tables.map((x) => (x.name.toLowerCase() === t ? { ...x, columns: x.columns.map((c) => ({ ...c, name: field(c.name) as string })) } : x)) }
  }
}

/**
 * What changed from one revision of a package to another, part by part, in sentences: dashboards, charts, calculated
 * fields, parameters and datasets added, removed or changed (matched by id, or by name where parts have none).
 */
export function comparePackages(from: DashboardPackage, to: DashboardPackage): string[] {
  const out: string[] = []
  const parts: [string, (p: DashboardPackage) => { key: string; name: string; v: unknown }[]][] = [
    ['dashboard', (p) => p.dashboards.map((d) => ({ key: d.id, name: d.name, v: { ...d, updatedAt: 0 } }))],
    ['chart', (p) => p.charts.map((c) => ({ key: c.id, name: c.name, v: { ...c, updatedAt: 0 } }))],
    ['calculated field', (p) => p.calcs.map((c) => ({ key: c.id ?? c.name, name: c.name, v: c }))],
    ['parameter', (p) => p.params.map((x) => ({ key: x.id ?? x.name, name: x.name, v: x }))],
    ['dataset', (p) => p.datasets.map((d) => ({ key: d.name.toLowerCase(), name: d.name, v: d }))]
  ]
  for (const [what, list] of parts) {
    const a = new Map(list(from).map((x) => [x.key, x]))
    const b = new Map(list(to).map((x) => [x.key, x]))
    for (const [k, x] of b) {
      const old = a.get(k)
      if (!old) out.push(`Added ${what} “${x.name}”`)
      else if (JSON.stringify(old.v) !== JSON.stringify(x.v)) out.push(old.name === x.name ? `Changed ${what} “${x.name}”` : `Changed ${what} “${old.name}” (now “${x.name}”)`)
    }
    for (const [k, x] of a) if (!b.has(k)) out.push(`Removed ${what} “${x.name}”`)
  }
  if (from.name !== to.name) out.unshift(`Renamed “${from.name}” to “${to.name}”`)
  return out
}
