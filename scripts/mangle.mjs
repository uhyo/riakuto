// Shorten the renderer's private fields after tsc. Keep the mapping stable across modules,
// including the server's component stack and the 'tag_' checks in view transitions.
// Keep tag_ distinct from all fields of Root and Kept: it discriminates both unions.
import { transform } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

const mangleCache = {
  parent_: 'p', child_: 'c', sibling_: 's', flags_: 'f', lanes_: 'L', state_: 'N', node_: 'n',
  tag_: 't', alt_: 'a', index_: 'i', sub_: 'u', deps_: 'd', del_: 'e',
}
const mangleProps = new RegExp(`^(${Object.keys(mangleCache).join('|')})$`)

for (const name of ['core', 'dev', 'hydrate', 'transition', 'server']) {
  const file = `dist/${name}.js`
  const { code } = await transform(await readFile(file, 'utf8'), { mangleProps, mangleCache, mangleQuoted: true })
  await writeFile(file, code)
}

// The internal Fiber and FiberLike interfaces are also emitted by tsc.
for (const name of ['core', 'dev']) {
  const file = `dist/${name}.d.ts`
  const types = await readFile(file, 'utf8')
  await writeFile(file, types.replace(/^( +)(\w+_)(?=\??:)/gm, (_, indent, key) => indent + (mangleCache[key] ?? key)))
}
