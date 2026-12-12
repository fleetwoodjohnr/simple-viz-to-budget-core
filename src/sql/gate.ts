// The SQL gate for any DuckDB (native in Simple Viz, WebAssembly in Simple Budget): one SELECT statement reading only
// allowed relations and table functions (ast.ts). The app supplies a function that runs one query and returns its
// single text value; the gate asks DuckDB itself to parse the SQL, so what is checked is what DuckDB will run.

import { gateProblems, type GateRules } from './ast'

/** A DuckDB string literal. */
export const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`

/** Problems with running `sql` under `rules` (empty: it may run). */
export async function sqlProblems(sql: string, scalar: (query: string) => Promise<string>, rules: GateRules): Promise<string[]> {
  const text = sql.trim().replace(/;\s*$/, '')
  if (!text) return ['There is no query to run.']
  let json: { error: boolean; error_message?: string; statements?: unknown[] }
  try {
    json = JSON.parse(await scalar(`SELECT json_serialize_sql(${sqlString(text)})`))
  } catch (e) {
    return [String((e as Error)?.message ?? e)]
  }
  if (json.error) return [/Only SELECT statements/i.test(json.error_message ?? '') ? 'Only queries that read data (SELECT) can run here.' : (json.error_message ?? 'This query can’t be read.')]
  if (!Array.isArray(json.statements) || json.statements.length !== 1) return ['Run one statement at a time.']
  return gateProblems(json.statements, rules)
}
