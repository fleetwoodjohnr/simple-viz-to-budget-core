// What a query engine reports: column types and the relations (tables, datasets) SQL can use.

export interface ColumnInfo {
  name: string
  /** DuckDB type name: INTEGER, DOUBLE, VARCHAR, DATE, TIMESTAMP, DECIMAL(18,2)… */
  type: string
}

export interface RelationInfo {
  name: string
  kind: 'extract' | 'live' | 'dataset'
  columns: ColumnInfo[]
  /** Source id (extracts and live tables). */
  source?: string
}
