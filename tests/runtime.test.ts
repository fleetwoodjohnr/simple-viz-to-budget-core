import { describe, expect, it } from 'vitest'
import { distinctValues } from '../src/react/Tile'
import type { Runtime } from '../src/react/context'

// A connector that answers from a fixed list and remembers what it was asked.
function rt(rows: unknown[][]) {
  const asked: string[] = []
  const r: Pick<Runtime, 'workbook' | 'relations' | 'connector'> = {
    workbook: { charts: [], calcs: [], params: [], models: [{ name: 'Budget', tables: [{ name: 'tx', source: 'transactions' }], relationships: [] } as never] },
    relations: [{ name: 'sales', columns: [{ name: 'region', type: 'VARCHAR' }], kind: 'table' } as never],
    connector: { query: (sql) => (asked.push(sql), { done: Promise.resolve({ columns: [], rows: rows as never }), cancel: () => {} }) }
  }
  return { r, asked }
}

describe('distinctValues', () => {
  it('counts a relation field through the compiled query, sorted naturally', async () => {
    const { r, asked } = rt([['b10', 1], ['b9', 4]])
    expect(await distinctValues(r, 'Sales', 'region')).toEqual([{ value: 'b9', n: 4 }, { value: 'b10', n: 1 }])
    expect(asked[0]).toMatch(/ORDER BY m0 DESC LIMIT 1000$/)
  })
  it('reads a model field from its own table', async () => {
    const { r, asked } = rt([['Food', '3']])
    expect(await distinctValues(r, 'budget', 'tx.category')).toEqual([{ value: 'Food', n: 3 }])
    expect(asked[0]).toBe('SELECT "category", count(*) FROM "tx" GROUP BY 1 ORDER BY 2 DESC LIMIT 1000')
  })
  it('has nothing for an unknown dataset', async () => {
    const { r, asked } = rt([])
    expect(await distinctValues(r, 'nope', 'x')).toEqual([])
    expect(asked).toEqual([])
  })
})
