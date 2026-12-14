// Shorten the renderer's private fields after tsc: every property whose name ends in an underscore.
// The mapping is the same in all modules, which is what the server's component stack and the
// 'tag_' checks in view transitions need.
import { transform } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

// One group for each kind of object. The short names of a group all differ, also from `rest`: what
// such an object has that is not shortened, or must not seem to have. Groups share short names
// (those compress best), so a field of one kind of object must never be asked of another kind.
const groups = [
  {
    // A fiber (`Fiber` in core.ts; in part also what dev.ts and server.ts make for a component stack).
    fields: {
      parent_: 'p', child_: 'c', sibling_: 's', flags_: 'f', lanes_: 'L', state_: 'N', node_: 'n',
      tag_: 't', alt_: 'a', index_: 'i', sub_: 'u', deps_: 'd', del_: 'e',
      type_: 'y', key_: 'k', props_: 'r', cl_: 'C', fx_: 'x', cv_: 'v', pl_: 'l',
    },
    rest: [],
  },
  {
    // A root (`Root` in core.ts). `t`: what is not a fiber has no `tag_`, which is how the two are told apart.
    fields: { cur_: 'u', el_: 'e', pending_: 'p', suspended_: 's', pinged_: 'i' },
    rest: ['c', 'h', 'o', 'd', 't'],
  },
  {
    // The hydration of a root (`Hydration` in core.ts, made in hydrate.ts).
    fields: {
      on_: 'o', reset_: 'r', root_: 'c', miss_: 'm', hydrating_: 'h', fail_: 'f', single_: 'l', drop_: 'd',
      save_: 's', restore_: 'e', caught_: 'u', off_: 'x', back_: 'b', element_: 'n', close_: 'k', text_: 't',
      boundary_: 'y', end_: 'a', range_: 'g', listen_: 'i', commit_: 'j', id_: 'p', form_: 'v',
    },
    rest: [],
  },
  {
    // A FragmentInstance (fragment.ts).
    fields: { l_: 'l', o_: 'o' },
    rest: [],
  },
]
// A `Kept` of transition.ts is told from a fiber by having no `tag_` either.
const kept = ['f', 'o', 'up', 'c', 'm', 'h', 'r', 'a', 'on']

const mangleCache = {}
for (const { fields, rest } of groups) {
  const short = [...Object.values(fields), ...rest]
  if (new Set(short).size !== short.length) throw Error('mangle: a short name is given twice in a group')
  for (const name in fields) {
    if (name in mangleCache) throw Error(`mangle: ${name} is in two groups`)
    mangleCache[name] = fields[name]
  }
}
if (kept.includes(mangleCache.tag_)) throw Error('mangle: the short name of tag_ is a property of Kept')
const mangleProps = new RegExp(`^(${Object.keys(mangleCache).join('|')})$`)

for (const name of ['core', 'dev', 'hydrate', 'transition', 'fragment', 'server', 'compat/its-fine']) {
  const file = `dist/${name}.js`
  const { code } = await transform(await readFile(file, 'utf8'), { mangleProps, mangleCache, mangleQuoted: true })
  // A field that the mapping does not know would stay as it is written, and work: say so instead.
  const missed = code.match(/(?<=\.)[A-Za-z]\w*_\b(?=[^\w$]|$)|\b[A-Za-z]\w*_(?=:\s)/g)
  if (missed) throw Error(`mangle: ${file} has fields that are not in the mapping: ${[...new Set(missed)].join(', ')}`)
  await writeFile(file, code)
}

// The internal Fiber, Hydration and FiberLike interfaces are also emitted by tsc.
for (const name of ['core', 'dev']) {
  const file = `dist/${name}.d.ts`
  const types = await readFile(file, 'utf8')
  await writeFile(file, types.replace(/^( +(?:readonly )?)(\w+_)(?=\??[:(])/gm, (_, indent, key) => indent + (mangleCache[key] ?? key)))
}
