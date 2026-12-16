// What the build does to dist/ after tsc, all of it for the size of a bundle after gzip.
//
// It shortens the renderer's private fields: every property whose name ends in an underscore. The mapping is the
// same in all modules, which is what the server's component stack and the 'tag_' checks in view transitions need.
// It also gives a letter to each name of what `S` has (`shortenShared`), and writes the functions that a module
// declares as arrow functions (`arrows`).
//
// And it puts what a module may have in any order in the order of scripts/order.json: see order.mjs. That file
// also has the short name of each field. `npm run order` (scripts/order-search.mjs) writes it.
import { transform } from 'esbuild'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parse } from 'acorn'
import { alternate, rearrange, reorder, walk } from './order.mjs'

// One group for each kind of object. The short names of a group all differ, also from `rest`: what
// such an object has that is not shortened, or must not seem to have. Groups share short names
// (those compress best), so a field of one kind of object must never be asked of another kind.
//
// The names here are the ones that a field has when order.json has none for it, or one that its group cannot
// take: `shortNames`.
export const groups = [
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
      boundary_: 'y', end_: 'a', range_: 'g', listen_: 'i', commit_: 'j', id_: 'p', form_: 'v', first_: 'w',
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

for (const { fields, rest } of groups) {
  const short = [...Object.values(fields), ...rest]
  if (new Set(short).size !== short.length) throw Error('mangle: a short name is given twice in a group')
}
const LETTERS = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ']
/** A field that keeps the name that it has here: other kinds of object are told from a fiber by not having it. */
export const FIXED = 'tag_'
if (kept.includes(groups[0].fields[FIXED]) || !groups[1].rest.includes(groups[0].fields[FIXED])) throw Error('mangle: the short name of tag_ is a property of Kept, or may be one of a root')

/**
 * The short name of every field: the one that `wish` (field → name) has for it, if it is one letter that nothing
 * else in its group has, or else the one above, or else a letter that is free.
 */
export function shortNames(wish = {}) {
  const cache = {}
  for (const { fields, rest } of groups) {
    const taken = new Set(rest)
    const take = (name, short) => {
      if (name in cache || !short || taken.has(short)) return
      taken.add((cache[name] = short))
    }
    take(FIXED, fields[FIXED])
    for (const name in fields) if (typeof wish[name] === 'string' && /^[A-Za-z$_]$/.test(wish[name])) take(name, wish[name])
    for (const name in fields) take(name, fields[name])
    for (const name in fields) take(name, LETTERS.find((c) => !taken.has(c)))
  }
  return cache
}
{
  const names = groups.flatMap((g) => Object.keys(g.fields))
  if (new Set(names).size !== names.length) throw Error('mangle: a field is in two groups')
}

/** The modules that have such fields. */
const mangled = ['core', 'dev', 'hydrate', 'transition', 'fragment', 'server', 'compat/its-fine']

/** `files` (path → text: the modules of dist/ and their declarations, as tsc wrote them) with the fields shortened. */
export async function shorten(files, wish) {
  const mangleCache = shortNames(wish)
  const mangleProps = new RegExp(`^(${Object.keys(mangleCache).join('|')})$`)
  const out = new Map(files)
  await Promise.all(
    mangled.map(async (name) => {
      const file = `dist/${name}.js`
      const { code } = await transform(files.get(file), { mangleProps, mangleCache: { ...mangleCache }, mangleQuoted: true })
      // A field that the mapping does not know would stay as it is written, and work: say so instead.
      const missed = code.match(/(?<=\.)[A-Za-z]\w*_\b(?=[^\w$]|$)|\b[A-Za-z]\w*_(?=:\s)/g)
      if (missed) throw Error(`mangle: ${file} has fields that are not in the mapping: ${[...new Set(missed)].join(', ')}`)
      out.set(file, code)
    }),
  )
  // The internal Fiber, Hydration and FiberLike interfaces are also emitted by tsc.
  for (const name of ['core', 'dev']) {
    const file = `dist/${name}.d.ts`
    if (out.has(file)) out.set(file, out.get(file).replace(/^( +(?:readonly )?)(\w+_)(?=\??[:(])/gm, (_, indent, key) => indent + (mangleCache[key] ?? key)))
  }
  return out
}

/** The module that has `S`, through which the modules tell each other what is there (see src/dom.ts). */
const SHARED = 'dist/dom.js'
/**
 * What `S` has, in every module of `files` that names it: `[path, start, end, name]` for each place where a property
 * of it is written. Nothing if `S` is anywhere used as more than `S.name`: then its properties keep their names.
 */
export function shared(files) {
  const found = []
  for (const [path, code] of files) {
    if (!path.endsWith('.js') || !/\bS\b/.test(code)) continue
    const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
    let local = path === SHARED ? 'S' : null
    for (const s of ast.body)
      if (s.type === 'ImportDeclaration' && new URL(s.source.value, 'file:///' + path).pathname.slice(1) === SHARED)
        for (const q of s.specifiers) {
          if (q.type !== 'ImportSpecifier') return []
          if (q.imported.name === 'S') local = q.local.name
        }
      else if (s.source && new URL(s.source.value, 'file:///' + path).pathname.slice(1) === SHARED && (s.type === 'ExportAllDeclaration' || s.specifiers.some((q) => q.local.name === 'S'))) return []
    if (!local) continue
    let loose = false
    walk(ast, [], (node, up) => {
      const p = up.at(-1)
      if (node.type !== 'Identifier' || node.name !== local) return
      if (p.type === 'MemberExpression' && p.object === node && !p.computed) found.push([path, p.property.start, p.property.end, p.property.name])
      else if (p.type === 'VariableDeclarator' && p.id === node && path === SHARED && p.init?.type === 'ObjectExpression' && p.init.properties.every((q) => q.type === 'Property' && !q.computed && q.key.type === 'Identifier' && !q.shorthand))
        for (const q of p.init.properties) found.push([path, q.key.start, q.key.end, q.key.name])
      else if (p.type !== 'ImportSpecifier' && !(p.type === 'MemberExpression' && p.property === node && !p.computed) && !(p.type === 'Property' && p.key === node && !p.computed && !p.shorthand)) loose = true
    })
    if (loose) return []
  }
  return found
}
/**
 * A letter for each name that `S` has in `found` (what `shared` gives): the one that `wish` (name → letter) has for
 * it, or else a letter that is free. No module outside of dist/ can name `S`, so no name of it has to stay.
 */
export function sharedNames(found, wish = {}) {
  const names = [...new Set(found.map((f) => f[3]))].sort()
  const short = {}
  const taken = new Set()
  const take = (name, letter) => !(name in short) && letter && !taken.has(letter) && taken.add((short[name] = letter))
  for (const name of names) if (typeof wish[name] === 'string' && /^[A-Za-z$_]$/.test(wish[name])) take(name, wish[name])
  for (const name of names) take(name, name.length === 1 ? name : '')
  for (const name of names) take(name, LETTERS.find((c) => !taken.has(c)))
  return short
}
/** `files` with what `S` has under those letters. */
export function shortenShared(files, wish) {
  const found = shared(files)
  const short = sharedNames(found, wish)
  const out = new Map(files)
  for (const [path, start, end, name] of found.sort((a, b) => b[1] - a[1])) out.set(path, out.get(path).slice(0, start) + short[name] + out.get(path).slice(end))
  // Its declaration says the same.
  const types = SHARED.replace(/js$/, 'd.ts')
  if (found.length && out.has(types))
    out.set(
      types,
      out.get(types).replace(/^(export declare const S: \{\n)([^]*?)(?=^\};)/m, (_, open, body) => open + body.replace(/^( +)(\w+)(?=\??[:(])/gm, (_, indent, key) => indent + (Object.hasOwn(short, key) ? short[key] : key))),
    )
  return out
}

/**
 * `files` with the functions that a module declares written as arrow functions: `function f(a) {}` as
 * `const f = (a) => {}`, which is shorter in a bundle, where `const f = ..., g = ...` is one statement. Not a function
 * that could tell: one that has `this` or `arguments`, a generator, and one that anything in dist/ uses as more than
 * a function to call (`new f()`, `f.prototype`, `instanceof f`, `f = ...`). A function is there before its module is
 * evaluated and a constant is not, so `ordered` has to come after this: it puts a constant before the statements that
 * need it.
 */
export function arrows(files) {
  const asts = new Map()
  for (const [path, code] of files) if (path.endsWith('.js')) asts.set(path, parse(code, { ecmaVersion: 'latest', sourceType: 'module' }))
  // The names that are used as more than a function, in any module (a name may be another one's there: that only
  // keeps more functions as they are).
  const kept = new Set()
  for (const ast of asts.values())
    walk(ast, [], (node, up) => {
      const p = up.at(-1)
      if (node.type !== 'Identifier' || !p) return
      if ((p.type === 'NewExpression' && p.callee === node) || (p.type === 'AssignmentExpression' && p.left === node) || p.type === 'UpdateExpression') kept.add(node.name)
      if (p.type === 'MemberExpression' && p.object === node && (p.computed || p.property.name === 'prototype')) kept.add(node.name)
      if ((p.type === 'BinaryExpression' && p.operator === 'instanceof' && p.right === node) || p.superClass === node) kept.add(node.name)
    })
  // Where modules import each other, the one that is evaluated first may call a function of the other, which is
  // there, but could not read a constant of it, which is not yet. What such modules import of each other stays.
  const imports = new Map()
  for (const [path, ast] of asts) imports.set(path, ast.body.filter((s) => s.source).map((s) => [new URL(s.source.value, 'file:///' + path).pathname.slice(1), s]))
  const reach = (from, to, seen = new Set()) => imports.get(from)?.some(([p]) => p === to || (!seen.has(p) && (seen.add(p), reach(p, to, seen))))
  for (const [path, list] of imports)
    for (const [from, s] of list)
      if (from !== path && reach(from, path))
        for (const q of s.specifiers ?? []) kept.add(q.type === 'ImportSpecifier' ? q.imported.name : q.type === 'ExportSpecifier' ? q.local.name : '*' + from)
  const out = new Map(files)
  for (const [path, ast] of asts) {
    let code = files.get(path)
    for (const s of ast.body.toReversed()) {
      const f = s.type === 'ExportNamedDeclaration' ? s.declaration : s
      if (f?.type !== 'FunctionDeclaration' || f.generator || kept.has(f.id.name) || kept.has('*' + path)) continue
      // What an arrow function does not have of its own. (In a function inside it, it is that function's.)
      let own = false
      walk(f.body, [], (node, up) => {
        if (!/^(ThisExpression|Super|MetaProperty)$/.test(node.type) && !(node.type === 'Identifier' && node.name === 'arguments')) return
        if (!up.some((n) => n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration' || (n.type === 'MethodDefinition' && n.value !== node) || n.type === 'Property' && n.method)) own = true
      })
      if (own || f.params.some((q) => q.type === 'Identifier' && q.name === 'this')) continue
      const open = code.indexOf('(', f.id.end)
      code = code.slice(0, f.start) + `const ${f.id.name} = ${f.async ? 'async ' : ''}` + code.slice(open, f.body.start) + '=> ' + code.slice(f.body.start, f.end) + ';' + code.slice(f.end)
    }
    out.set(path, code)
  }
  return out
}

/** Such `files` in the order of `order` (what scripts/order.json has): see order.mjs. */
export function ordered(files, order) {
  const out = rearrange(alternate(files, order.alternatives), order.members)
  for (const path of out.keys()) {
    if (!path.endsWith('.js')) continue
    // The search asks this again and again, of modules that are mostly the same as the last time.
    const last = lastOrdered.get(path)
    const code = out.get(path)
    // A module that it has no order for stays as it is, but for what `arrange` has to move.
    const list = order.declarations[path]
    if (last?.code !== code || last.list !== list) lastOrdered.set(path, { code, list, out: reorder(code, list) })
    out.set(path, lastOrdered.get(path).out)
  }
  return out
}
const lastOrdered = new Map()

/**
 * All of it: `files` as tsc wrote them, as the build leaves them with `order` (what scripts/order.json has). The
 * orders come before the names, so that an order, which is one of names and of statements as tsc wrote them, stays
 * the same order when a short name changes.
 */
export const finish = async (files, order) => shortenShared(await shorten(ordered(arrows(files), order), order.fields), order.shared)

/** What scripts/order.json has. */
export const readOrder = async () => ({ fields: {}, shared: {}, alternatives: [], members: [], declarations: {}, ...JSON.parse(await readFile(new URL('order.json', import.meta.url), 'utf8').catch(() => '{}')) })

/** The modules of dist/ and the declarations that have such names, as they are now: path → text. */
export async function readDist(root) {
  const files = new Map()
  for (const f of await readdir(root + 'dist', { recursive: true })) {
    const path = 'dist/' + f.replaceAll('\\', '/')
    if (/\.js$|^dist\/(core|dev|dom)\.d\.ts$/.test(path)) files.set(path, await readFile(root + path, 'utf8'))
  }
  return files
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const order = await readOrder()
  const files = await readDist(root)
  for (const [path, text] of await finish(files, order)) if (text !== files.get(path)) await writeFile(root + path, text)
}
