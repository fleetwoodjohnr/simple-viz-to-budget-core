# The `.simpleviz` dashboard package

A Simple Viz dashboard, published to Simple Budget or saved as a file: everything needed to show it over Simple
Budget's tables, and nothing else. UTF-8 JSON, at most 20 MB. Read with `parsePackage` (`src/package/index.ts`).

**Never in a package:** data rows, credentials, tokens, file paths (a chart's `.svisual` path is dropped), anything
from the computer that made it. Simple Budget's data stays in Simple Budget; a package only says how to draw it.

| Field | |
| --- | --- |
| `format` | `"simple-viz-dashboard"` |
| `schemaVersion` | `1`. Older packages are migrated step by step; a newer one asks for an app update. |
| `id` | A UUID, kept across revisions: publishing again updates the same dashboard. |
| `revision`, `baseRevision` | The revision, and the one it was made from (an edit made elsewhere meanwhile is a conflict). |
| `name`, `createdAt`, `updatedAt` | |
| `app` | `{ name, version }` of the app that wrote it. |
| `engine` | `{ version, requires }`: the core it was made with, and the oldest core that can show it. |
| `home` | The dashboard shown first. |
| `dashboards`, `charts`, `calcs`, `params`, `hierarchies`, `models`, `maps` | As in a Simple Viz project. |
| `datasets` | `[{ name, sql, description? }]`: SQL over Simple Budget's tables and the datasets before it. |
| `requires` | `{ source: "simple-budget", tables: [{ name, columns: [{ name, type }] }] }`: what it reads. |
| `placement` | `{ section?, home? }`: where Simple Budget shows it. |

## Checks

`parsePackage` refuses: more than 20 MB, invalid JSON, nesting deeper than 64 or more than 2 million values,
`__proto__`/`constructor`/`prototype` keys, another format, a newer schema, no dashboards, a source other than Simple
Budget, a malformed engine version. It leaves out, and reports: datasets without a valid name, charts over tables or
datasets the package doesn't declare, images that aren't PNG, JPEG or WebP data (no SVG, no addresses), link actions
to anything but web and email addresses. Unknown fields at the top are dropped.

SQL is checked by `checkPackageSql` with the app's DuckDB: each dataset must be one SELECT reading only the declared
tables, earlier datasets and `range`/`generate_series`/`unnest`. No files, no `COPY`, `ATTACH`, `INSTALL`, `PRAGMA`,
settings, catalogs or web addresses. The runtime gates every query again, and its DuckDB runs with external access
off and its configuration locked.

`compat(pkg, engineVersion)` says whether this app's engine can show it. `mapFields(pkg, describe)` lists the columns
the package needs that the connected Simple Budget doesn't offer, with same-typed candidates; `applyMapping` renames
them everywhere they are used.

`tests/package.test.ts` holds a corpus of hostile packages and SQL; every one must be refused or defused.
