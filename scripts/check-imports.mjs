// The core runs in both apps' windows and engines, so it imports nothing but itself: no packages, no Node, no app
// code. Fails on any import that isn't relative and inside src/, except in react/: the peer dependencies both apps
// already have (package.json peerDependencies), so the runtime uses each app's single copy.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

const peers = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).peerDependencies ?? {})
const isPeer = (spec) => peers.some((p) => spec === p || spec.startsWith(p + '/'))

const root = path.resolve('src')
const bad = []
for (const f of readdirSync(root, { recursive: true })) {
  if (!/\.tsx?$/.test(f)) continue
  const file = path.join(root, f)
  for (const m of readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const spec = m[1]
    const inside = spec.startsWith('.') && path.resolve(path.dirname(file), spec).startsWith(root + path.sep)
    if (!inside && !(f.startsWith('react' + path.sep) && isPeer(spec))) bad.push(`${f}: ${spec}`)
  }
}
if (bad.length) {
  console.error(`Imports from outside the core:\n${bad.join('\n')}`)
  process.exit(1)
}
console.log('imports: ok')
