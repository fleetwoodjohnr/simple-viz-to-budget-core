// A Simple Budget table as the Simple Suite link serves it (docs/SIMPLE_SUITE_LINK.md in either app), and the one way
// an engine takes it in: names checked (they become SQL), every value checked against its column's type, money from
// whole cents to exact dollars, dates parsed strictly. Simple Viz and Simple Budget's dashboard engine both load
// tables with these rules, so the same table gives the same figures in each.

export type LinkType = 'VARCHAR' | 'DATE' | 'BIGINT' | 'DOUBLE' | 'BOOLEAN' | 'DECIMAL(18,2)'
type Cell = string | number | boolean | null

export interface BudgetTable {
  ref: string
  columns: { name: string; type: string }[]
  rows: unknown[][]
}

/** What each column type is staged as: cents and dates arrive as integers and text. */
export const STAGE: Record<LinkType, 'VARCHAR' | 'BIGINT' | 'DOUBLE' | 'BOOLEAN'> = { VARCHAR: 'VARCHAR', DATE: 'VARCHAR', BIGINT: 'BIGINT', DOUBLE: 'DOUBLE', BOOLEAN: 'BOOLEAN', 'DECIMAL(18,2)': 'BIGINT' }
const TABLE = /^[a-z][a-z0-9_]{0,59}$/
const COLUMN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`

/** A table whose names and column types passed checkBudgetTable. */
export type LinkTable = Omit<BudgetTable, 'columns'> & { columns: { name: string; type: LinkType }[] }

/** The table with its names and column types checked; throws if any isn't allowed. */
export function checkBudgetTable(t: BudgetTable): LinkTable {
  if (!TABLE.test(t.ref)) throw new Error('Simple Budget sent an invalid table name.')
  if (!t.columns.length || t.columns.length > 200 || new Set(t.columns.map((c) => c.name)).size !== t.columns.length) throw new Error(`Simple Budget sent invalid columns for ${t.ref}.`)
  for (const c of t.columns) if (!COLUMN.test(c.name) || !(c.type in STAGE)) throw new Error(`Simple Budget sent an invalid column in ${t.ref}.`)
  return t as LinkTable
}

/** One row's values, checked against the columns and ready to stage (text for VARCHAR). Throws on any misfit. */
export function stageRow(t: LinkTable, row: unknown): Cell[] {
  if (!Array.isArray(row) || row.length !== t.columns.length) throw new Error(`Simple Budget sent a row that doesn’t fit ${t.ref}.`)
  return t.columns.map((c, i) => {
    const v = row[i]
    const stage = STAGE[c.type]
    if (v === null || v === undefined) return null
    if (stage === 'BIGINT' && Number.isSafeInteger(v)) return v as number
    if (stage === 'DOUBLE' && typeof v === 'number' && Number.isFinite(v)) return v
    if (stage === 'BOOLEAN' && typeof v === 'boolean') return v
    if (c.type === 'DATE' && typeof v === 'string' && DATE.test(v)) return v
    if (c.type === 'VARCHAR' && (typeof v === 'string' || typeof v === 'number')) return String(v)
    throw new Error(`Simple Budget sent a value of the wrong type in ${t.ref}.${c.name}.`)
  })
}

/** The SELECT that copies a staged table into its final one: dates parsed, cents made exact dollars. */
export function finishSelect(t: LinkTable, stage: string): string {
  const cols = t.columns.map(({ name, type }) => {
    const c = ident(name)
    // CAST, not TRY_CAST: an impossible date fails the load instead of quietly dropping out of every chart.
    if (type === 'DATE') return `CAST(${c} AS DATE) AS ${c}`
    if (type === 'DECIMAL(18,2)') return `CAST(${c} * 0.01::DECIMAL(3,2) AS DECIMAL(18,2)) AS ${c}`
    return c
  })
  return `SELECT ${cols.join(', ')} FROM ${stage}`
}
