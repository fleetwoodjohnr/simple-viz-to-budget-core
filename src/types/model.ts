// Models: tables related by fields (Tableau's logical layer), so charts can use fields from all of them.

export interface Model {
  id: string
  name: string
  /** name: the table as the model calls it (fields are name.column); source: the data it reads, when the same table
   *  plays several roles (order dates and ship dates from one dates table). */
  tables: { name: string; source?: string; x: number; y: number }[]
  relationships: Relationship[]
}

/** The data a model table reads. */
export const tableSource = (t: { name: string; source?: string }) => t.source ?? t.name

export interface Relationship {
  id: string
  left: string
  leftField: string
  right: string
  rightField: string
}

/** A named drill path (Region → State → City), reusable across charts. */
export interface Hierarchy {
  id: string
  name: string
  dataset: string
  levels: import('./charts').FieldRef[]
}

/** A custom map (GeoJSON areas) for map charts. */
export interface CustomMap {
  id: string
  name: string
  /** The property naming each area (matched against the chart's values). */
  nameProp: string
  geojson: import('../charts/geo').FeatureCollection
}
