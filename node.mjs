// For code Node runs itself (end-to-end tests, scripts), not app bundles: Node won't strip types from files under
// node_modules, nor resolve imports without an extension, so this loads the core's .ts files: resolved with their
// extension, made JavaScript here (Node's own TypeScript transform). Use: node --import simple-viz-to-budget-core/node …,
// or import it first.
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = new URL('./src/', import.meta.url).href

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(root) && !/\.(ts|json)$/.test(specifier)) return nextResolve(`${specifier}.ts`, context)
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(root) || !url.endsWith('.ts')) return nextLoad(url, context)
    return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }), shortCircuit: true }
  }
})
