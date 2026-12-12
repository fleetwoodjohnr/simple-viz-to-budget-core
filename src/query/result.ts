// Query results in the shapes charts read, the same from any DuckDB: dates, times and timestamps as DuckDB's own text,
// big integers and decimals as numbers when nothing a chart shows is lost (else text), everything else as is.

export type Cell = string | number | boolean | null

const NUMERIC = /^(BIGINT|HUGEINT|UBIGINT|UHUGEINT|DECIMAL)/
const AS_TEXT = /^(DATE|TIME|TIMESTAMP|INTERVAL|UUID|BLOB|BIT|BIGINT|HUGEINT|UBIGINT|UHUGEINT|DECIMAL|VARINT|BIGNUM)/

/** Numbers for numeric columns an engine handed over as text (in place). */
export function numberCells(columns: { type: string }[], rows: Cell[][]): Cell[][] {
  const numeric = columns.map((c) => NUMERIC.test(c.type))
  const decimal = columns.map((c) => c.type.startsWith('DECIMAL'))
  for (const row of rows)
    for (let i = 0; i < row.length; i++) {
      const v = row[i]
      if (numeric[i] && typeof v === 'string') {
        const n = Number(v)
        if (Number.isFinite(n) && (decimal[i] || Number.isSafeInteger(n))) row[i] = n
      }
    }
  return rows
}

/**
 * For an engine whose own values aren't text (Arrow in the browser): a query returning the same columns with every
 * text-shaped one cast to VARCHAR by DuckDB, so dates and timestamps read exactly as Simple Viz's engine gives them.
 * Needs the query's columns first (DESCRIBE); their names must be distinct, as compiled chart SQL's always are.
 */
export function asTextSql(sql: string, columns: { name: string; type: string }[], limit: number): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`
  const select = columns.map((c) => (AS_TEXT.test(c.type) ? `CAST(${q(c.name)} AS VARCHAR) AS ${q(c.name)}` : q(c.name))).join(', ')
  return `SELECT ${select} FROM (${sql}) LIMIT ${Math.max(0, Math.floor(limit))}`
}
