# simple-viz-to-budget-core

The chart and dashboard engine that [Simple Viz](https://github.com/fleetwoodjohnr/simple-viz) and Simple Budget
share, so a dashboard looks and computes the same in both:

- `calc/`: calculated fields (Tableau-style formulas) compiled to SQL.
- `query/`: a chart's query, over one table or a model of related tables.
- `charts/`: chart types and their drawing options (ECharts); `geo` for maps.
- `stats/`: forecasting, trends, clusters and the statistics behind them.
- `sql/`: the SQL gate (one SELECT reading only allowed tables) for any DuckDB.
- `dashboard.ts`: filters, highlighting and actions between dashboard tiles.
- `package/`: the `.simpleviz` dashboard package ([docs/DASHBOARD_PACKAGE.md](docs/DASHBOARD_PACKAGE.md)).
- `react/`: the dashboard runtime both apps render with (React, ECharts). An app wraps it in `RuntimeProvider` with
  its workbook, a `Connector` that runs SQL and a `Host` for what only the app can do (`react/context.tsx`).
- `node.mjs`: for code Node runs itself (tests, scripts): `node --import simple-viz-to-budget-core/node` loads
  the TypeScript source.

TypeScript source, compiled by each app's bundler: there is no build step. `src/` imports nothing outside itself
except, in `react/`, the peer dependencies both apps already have (React, ECharts, zustand, lucide-react).

```sh
npm ci
npm test            # unit tests and the hostile-package corpus
npm run typecheck
npm run check-imports
```

Apps depend on a tag: `"simple-viz-to-budget-core": "github:fleetwoodjohnr/simple-viz-to-budget-core#v1.0.0"`.
`ENGINE_VERSION` in `src/package/index.ts` follows the package version: a dashboard needing a newer engine asks for an
app update instead of drawing something wrong.

MIT License.
