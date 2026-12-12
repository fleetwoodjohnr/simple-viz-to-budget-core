// What the dashboard runtime needs from the app showing it: the charts and what they use (the workbook), the tables it
// can query (relations, a version that changes with the data), a way to run SQL (the connector) and the app's own
// services (the host). Simple Viz fills it from its project and engine; Simple Budget from a published package and its
// DuckDB in the window. Everything under react/ reads it here, never an app's store.

import { createContext, useContext, type ReactNode } from 'react'
import type { CalcField, Chart, Parameter } from '../types/charts'
import type { ColumnInfo, RelationInfo } from '../types/engine'
import type { CustomMap, Model } from '../types/model'

export type Value = string | number | boolean | null

/** The charts a dashboard shows and everything they use. */
export interface Workbook {
  charts: Chart[]
  calcs: CalcField[]
  params: Parameter[]
  models: Model[]
  maps?: CustomMap[]
}

/** Runs one SELECT (already gated by the app) and can be cancelled. */
export interface Connector {
  query(sql: string, opts: { limit?: number }): { done: Promise<{ columns: ColumnInfo[]; rows: Value[][] }>; cancel(): void }
}

/** How fresh the data behind a chart is, for its tile's badge. */
export interface Freshness {
  error?: string
  stale: boolean
  refreshedAt: number
}

export interface Host {
  dark: boolean
  /** Settings that change how charts are drawn (redraw when they change). */
  look?: { accent?: string; patterns?: boolean; reduceMotion?: boolean; mapTiles?: string; mapTilesAttribution?: string }
  /** Opens a web or email address the person clicked (already checked as one). */
  openUrl(url: string): void
  notify(message: string, kind?: 'error' | 'info' | 'success'): void
  /** A parameter or set changed by a dashboard control or action. */
  setParam(name: string, value: unknown): void
  setSetValues(name: string, values: (string | number | boolean)[]): void
  /** A dashboard's Refresh button. */
  refresh(): void
  /** A background map tile, an image (absent: point maps draw without tiles). */
  mapTile?(z: number, x: number, y: number): Promise<{ type: string; data: Uint8Array } | null>
  /** A hook: the freshness of a chart's data (absent: no badges). */
  useFreshness?(chart: Chart | undefined): Freshness | null
  /** "5 minutes ago". */
  timeAgo?(t: number): string
}

export interface Runtime {
  workbook: Workbook
  relations: RelationInfo[]
  /** Changes whenever the data changes: charts query again. */
  dataVersion: number
  connector: Connector
  host: Host
}

const Ctx = createContext<Runtime | null>(null)

export function RuntimeProvider({ value, children }: { value: Runtime; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useRuntime(): Runtime {
  const r = useContext(Ctx)
  if (!r) throw new Error('A chart or dashboard was drawn outside a RuntimeProvider.')
  return r
}

export const timeAgoDefault = (t: number) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86_400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86_400)} d ago`
}

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export const inputCls = 'h-8 w-full rounded-lg border border-border bg-panel px-2.5 text-[13px] text-text outline-none transition-shadow placeholder:text-text-3 focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)]'

/** Columns of a model's tables, named table.column. */
export function modelColumns(model: Model, relations: RelationInfo[]): ColumnInfo[] {
  return model.tables.flatMap((t) => (relations.find((r) => r.name.toLowerCase() === (t.source ?? t.name).toLowerCase())?.columns ?? []).map((c) => ({ name: `${t.name}.${c.name}`, type: c.type })))
}
