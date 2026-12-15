// What the build may order as it likes in a module of dist/, ordered for the size of a compressed bundle.
//
// gzip writes what it has seen before as a reference to it, and a near one costs less than a far one: a bundle whose
// similar parts are next to each other is smaller than the same bundle in another order. A bundler keeps the order
// that a module has, so the build puts each module of dist/ in the order that scripts/order.json has for it.
// `npm run order` (scripts/order-search.mjs) looks for a good one and writes that file.
//
// Only an order changes, and only where it cannot be seen:
//
// - The top-level declarations of a module (`reorder`). A declaration that does nothing when the module is evaluated
//   and needs nothing then (a function, `const f = () => {}`, a constant that is a number, a string or a regular
//   expression) may go anywhere before the first statement that needs it. Every other statement (a table that is
//   built, a class, an assignment) keeps its place among the other such statements.
// - The alternatives of a regular expression that is only ever asked `.test()` (`alternate`): whether `a|b` matches
//   does not depend on which of the two is tried first.
// - The methods of a class, and the members of an object that only the renderer sees: one whose every key is a
//   private field (`name_`, see mangle.mjs), and whose values are made without anything being run (`rearrange`).
//
// The file is only a wish. `arrange` first puts before each statement what has to be there when it is evaluated,
// and a regular expression, a class or an object is only given an order of what it has, so no order.json, however
// old, makes a module that fails or that does something else.
import { parse } from 'acorn'

/**
 * Calls `visit` with the name of every identifier in `node` that may be a reference to a variable. With `shallow`,
 * what is inside a function is left out: the body of a function is not run where the function is made.
 */
const references = (node, visit, shallow) => {
  if (!node || typeof node.type !== 'string') return
  if (node.type === 'Identifier') return visit(node.name)
  if (shallow && /Function/.test(node.type)) return
  for (const k in node) {
    if (k === 'type' || k === 'start' || k === 'end') continue
    // The name of a property is not a variable, unless it is computed.
    if (!node.computed && ((k === 'property' && /MemberExpression$/.test(node.type)) || (k === 'key' && /^(Property|MethodDefinition|PropertyDefinition)$/.test(node.type) && !node.shorthand)))
      continue
    const v = node[k]
    if (Array.isArray(v)) for (const c of v) references(c, visit, shallow)
    else if (v && typeof v === 'object') references(v, visit, shallow)
  }
}

/**
 * Whether evaluating `node` only makes values and reads or writes variables and properties: it calls nothing, so
 * it needs no function of the module to be there but the ones it names itself.
 */
const quiet = (node) => {
  if (!node || typeof node.type !== 'string') return true
  if (/Function/.test(node.type)) return true
  if (!/^(ExportNamedDeclaration|VariableDeclaration|VariableDeclarator|ExpressionStatement|AssignmentExpression|Identifier|Literal|ArrayExpression|ObjectExpression|Property|MemberExpression|UnaryExpression|BinaryExpression|LogicalExpression|ConditionalExpression|ExportSpecifier|ExportAllDeclaration|ImportDeclaration|ImportSpecifier|ImportNamespaceSpecifier|ImportDefaultSpecifier|ExportDefaultDeclaration)$/.test(node.type))
    return false
  if (node.type === 'UnaryExpression' && node.operator === 'delete') return false
  for (const k in node) {
    const v = node[k]
    if (Array.isArray(v) ? !v.every(quiet) : v && typeof v === 'object' && k !== 'loc' && !quiet(v)) return false
  }
  return true
}

const isFunction = (n) => n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression'
/**
 * Whether evaluating `n` does nothing and needs nothing of the module: a function, a number, a string, a regular
 * expression, a list or an object of such, an empty collection, or nothing at all (`let x`).
 */
const inert = (n) =>
  !n ||
  isFunction(n) ||
  n.type === 'Literal' ||
  (n.type === 'TemplateLiteral' && !n.expressions.length) ||
  (n.type === 'UnaryExpression' && /^([-+!]|void)$/.test(n.operator) && inert(n.argument)) ||
  (n.type === 'ArrayExpression' && n.elements.every((e) => e && e.type !== 'SpreadElement' && inert(e))) ||
  (n.type === 'ObjectExpression' && n.properties.every((q) => q.type === 'Property' && !q.computed && q.kind === 'init' && inert(q.value))) ||
  (n.type === 'NewExpression' && !n.arguments.length && n.callee.type === 'Identifier' && /^(Weak)?(Map|Set)$/.test(n.callee.name))
/** The names that a pattern declares. */
export const declared = (p, out) => {
  if (!p) return out
  if (p.type === 'Identifier') out.push(p.name)
  else if (p.type === 'ObjectPattern') for (const q of p.properties) declared(q.value || q.argument, out)
  else if (p.type === 'ArrayPattern') for (const q of p.elements) declared(q, out)
  else if (p.type === 'AssignmentPattern') declared(p.left, out)
  else if (p.type === 'RestElement') declared(p.argument, out)
  return out
}

/** Whether a test is false in a production bundle: `... && process.env.NODE_ENV !== 'production'`. */
const development = (t) =>
  t.type === 'LogicalExpression' && t.operator === '&&'
    ? development(t.left) || development(t.right)
    : t.type === 'BinaryExpression' && t.operator === '!==' && t.left.type === 'MemberExpression' && t.left.property.name === 'NODE_ENV'
/**
 * Whether a statement is none for a bundler of a production bundle, which then takes the declarations before and
 * after it for neighbours (esbuild writes neighbours as one statement, and the search has to know): an import, an
 * `export ... from`, and what only development does.
 */
const gone = (s) =>
  s.type === 'ImportDeclaration' ||
  ((s.type === 'ExportNamedDeclaration' || s.type === 'ExportAllDeclaration') && !!s.source) ||
  (s.type === 'IfStatement' && !s.alternate && development(s.test)) ||
  (s.type === 'ExpressionStatement' && development(s.expression))

/**
 * A module as its parts: `head` (up to the end of its imports), `units` (each top-level statement after them, with
 * the comment above it) and `tail`. A unit has the `names` that it declares and its `key` (the first of them),
 * `free` (whether it may move: evaluating it does nothing and needs nothing), `calls` (whether evaluating it may call
 * something), `refs` (the names that it mentions: for a statement that calls nothing, only those that evaluating it
 * reads) and `gone` (see there).
 */
export function parseUnits(code) {
  const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
  let i = 0
  while (i < ast.body.length && ast.body[i].type === 'ImportDeclaration') i++
  let pos = i ? ast.body[i - 1].end : 0
  const head = code.slice(0, pos)
  const units = []
  const keys = new Set()
  for (; i < ast.body.length; i++) {
    const s = ast.body[i]
    const d = (s.type === 'ExportNamedDeclaration' && s.declaration) || s
    const names = []
    let free = false
    if (d.type === 'FunctionDeclaration') free = !!names.push(d.id.name)
    else if (d.type === 'VariableDeclaration') {
      for (const v of d.declarations) declared(v.id, names)
      free = d.declarations.every((v) => v.id.type === 'Identifier' && inert(v.init))
    } else if (d.type === 'ClassDeclaration') names.push(d.id.name)
    else if (d.type === 'ExportDefaultDeclaration') names.push('default')
    // What it needs when it is evaluated: the names outside of functions, if it calls nothing. If it calls, a
    // function that it names anywhere may be run. Of what is free, every name counts: it is run when it is called.
    const calls = !free && !quiet(s)
    const refs = new Set()
    references(s, (n) => refs.add(n), !free && !calls)
    // A statement that declares nothing is known by how it begins.
    let key = names[0] ?? '#' + code.slice(s.start, s.end).replace(/\s+/g, '').slice(0, 24)
    for (let n = 2, k = key; keys.has(key); n++) key = k + '~' + n
    keys.add(key)
    units.push({ text: code.slice(pos, s.end), names, key, free, refs, calls, index: units.length, gone: gone(s) })
    pos = s.end
  }
  return { head, units, tail: code.slice(pos), statements: ast.body.length }
}

/**
 * The units of a module in the order that `list` (keys, in the order wished for) gives them. Free units that the
 * list does not have come first, as they are. A statement that is not free comes where the list has it, after the
 * statements that were before it in the module, and after every free unit that evaluating it may need.
 */
export function arrange(units, list = []) {
  const byKey = new Map()
  for (const u of units) byKey.set(u.key, u)
  const frees = new Map()
  for (const u of units) if (u.free) for (const n of u.names) frees.set(n, u)
  const rank = new Map(list.map((k, i) => [k, i]))
  const out = []
  const done = new Set()
  const emitFree = (u) => {
    if (!done.has(u)) done.add(u), out.push(u)
  }
  // What has to be there when `u` is evaluated: the free units that it names, and if it calls anything, all that
  // those name, and so on (any of them may then be run).
  const needs = (u) => {
    const seen = new Set()
    const walk = (x) => {
      for (const n of x.refs) {
        const f = frees.get(n)
        if (f && f !== u && !seen.has(f)) seen.add(f), u.calls && walk(f)
      }
    }
    walk(u)
    return [...seen].sort((a, b) => (rank.get(a.key) ?? -1) - (rank.get(b.key) ?? -1) || a.index - b.index)
  }
  const rest = units.filter((u) => !u.free)
  let next = 0
  const emitUpTo = (u) => {
    while (next < rest.length && !done.has(u)) {
      const e = rest[next++]
      for (const f of needs(e)) emitFree(f)
      done.add(e), out.push(e)
    }
  }
  for (const u of units) if (u.free && !rank.has(u.key)) emitFree(u)
  for (const k of list) {
    const u = byKey.get(k)
    if (!u) continue
    if (u.free) emitFree(u)
    else emitUpTo(u)
  }
  emitUpTo(null)
  return out
}

/** The module `code` with its top-level declarations in the order of `list`, or else as near as may be to the one they are in. */
export function reorder(code, list) {
  const { head, units, tail, statements } = parseUnits(code)
  const out = head + arrange(units, list ?? units.map((u) => u.key)).map((u) => u.text).join('') + tail
  // Nothing may be lost or joined: the same statements, each as it was.
  if (out !== code && (out.length !== code.length || parse(out, { ecmaVersion: 'latest', sourceType: 'module' }).body.length !== statements))
    throw Error('order: a module does not have the statements that it had')
  return out
}

/**
 * The source of a regular expression as a tree: a node is `{ alts }`, the alternatives that `|` separates, each a
 * list of strings and of groups `{ open, node, close }` (`close` with what says how often the group may repeat).
 */
const parsePattern = (src) => {
  let i = 0
  const node = () => {
    const alts = [[]]
    let text = ''
    const flush = () => text && (alts.at(-1).push(text), (text = ''))
    while (i < src.length && src[i] !== ')') {
      const c = src[i]
      if (c === '\\') (text += src.slice(i, i + 2)), (i += 2)
      else if (c === '[') {
        // A class, as it is: `|` and brackets mean nothing in it.
        let j = i + 1
        while (j < src.length && src[j] !== ']') j += src[j] === '\\' ? 2 : 1
        text += src.slice(i, j + 1)
        i = j + 1
      } else if (c === '(') {
        flush()
        const open = /^\((\?(:|=|!|<=|<!|<\w+>))?/.exec(src.slice(i))[0]
        i += open.length
        const inner = node()
        const close = /^\)([*+?]\??|\{\d+(,\d*)?\}\??)?/.exec(src.slice(i))?.[0]
        if (!close) throw Error('order: a group is not closed')
        i += close.length
        alts.at(-1).push({ open, node: inner, close })
      } else if (c === '|') flush(), alts.push([]), i++
      else (text += c), i++
    }
    flush()
    return { alts }
  }
  const tree = node()
  if (i < src.length) throw Error('order: a group is closed that is not open')
  return tree
}
const printAlt = (a, sorted) => a.map((x) => (typeof x === 'string' ? x : x.open + printPattern(x.node, sorted) + x.close)).join('')
const printPattern = (n, sorted) => {
  const alts = n.alts.map((a) => printAlt(a, sorted))
  return (sorted ? alts.sort() : alts).join('|')
}
/** A pattern as its tree (`null` if this does not read it as it is written), and a tree as a pattern. */
export const pattern = (src) => {
  try {
    const tree = parsePattern(src)
    return printPattern(tree) === src ? tree : null
  } catch {
    return null
  }
}
export const print = (tree) => printPattern(tree)
/** The same for two patterns that differ only in the order of their alternatives. */
export const canonical = (src) => {
  const tree = pattern(src)
  return tree && printPattern(tree, true)
}

/** Calls `visit` with every node in `node`, and the nodes that it is in. */
export const walk = (node, parents, visit) => {
  if (!node || typeof node.type !== 'string') return
  visit(node, parents)
  parents.push(node)
  for (const k in node) {
    const v = node[k]
    if (Array.isArray(v)) for (const c of v) walk(c, parents, visit)
    else if (v && typeof v === 'object') walk(v, parents, visit)
  }
  parents.pop()
}
/** Whether the node whose parents are `up` is what `.test()` is called on. */
const tested = (node, up) => {
  const m = up.at(-1)
  const c = up.at(-2)
  return m?.type === 'MemberExpression' && m.object === node && !m.computed && m.property.name === 'test' && c?.type === 'CallExpression' && c.callee === m
}
const resolve = (from, to) => new URL(to, 'file:///' + from).pathname.slice(1)

const parsed = new Map()
/**
 * The regular expressions of `files` (path → code) that have alternatives and are only ever asked `.test()`, each as
 * `{ path, start, end, source }` (where it is written). Such a one is written where it is tested, or it is a `const`
 * of its module, and whatever names that constant, in any of the modules, only tests it. One that keeps where it
 * matched (`g`, `y`) is left out, and so is every one whose alternatives another one has that is used otherwise.
 */
export function tables(files) {
  const asts = new Map()
  for (const [path, code] of files) {
    if (!path.endsWith('.js')) continue
    // The search asks this again and again, of modules that are mostly the same as the last time.
    if (parsed.get(path)?.code !== code) parsed.set(path, { code, ast: parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) })
    asts.set(path, parsed.get(path).ast)
  }
  // The names that are used for more than a test, by module: `*` if the module is given away whole.
  const loose = new Map([...asts.keys()].map((path) => [path, new Set()]))
  for (const [path, ast] of asts) {
    // What a name of this module is in the module that declares it.
    const origin = new Map()
    for (const s of ast.body) {
      const from = s.source && resolve(path, s.source.value)
      if (s.type === 'ImportDeclaration') for (const q of s.specifiers) q.type === 'ImportSpecifier' ? origin.set(q.local.name, [from, q.imported.name]) : loose.get(from)?.add('*')
      else if (s.type === 'ExportAllDeclaration') loose.get(from)?.add('*')
      else if (s.type === 'ExportNamedDeclaration') for (const q of s.specifiers) from ? loose.get(from)?.add(q.local.name) : q.local.name !== q.exported.name && loose.get(path).add(q.local.name)
    }
    walk(ast, [], (node, up) => {
      const p = up.at(-1)
      if (node.type !== 'Identifier' || !p || tested(node, up) || /^(Import|Export)\w*Specifier$/.test(p.type)) return
      // The name of a property, or of what is declared, is not a use.
      if (!p.computed && ((p.type === 'MemberExpression' && p.property === node) || (/^(Property|MethodDefinition|PropertyDefinition)$/.test(p.type) && p.key === node && p.value !== node))) return
      if (p.type === 'VariableDeclarator' && p.id === node) return
      const [from, name] = origin.get(node.name) ?? [path, node.name]
      loose.get(from)?.add(name)
    })
  }
  const found = []
  const bad = new Set()
  for (const [path, ast] of asts) {
    walk(ast, [], (node, up) => {
      if (!node.regex) return
      const key = canonical(node.regex.pattern)
      if (!key || !node.regex.pattern.includes('|')) return
      const p = up.at(-1)
      const d = up.at(-2)
      const top = up.length - (up.at(-3)?.type === 'ExportNamedDeclaration' ? 1 : 0) === 3
      const constant = p.type === 'VariableDeclarator' && p.init === node && p.id.type === 'Identifier' && d.kind === 'const' && top && !loose.get(path).has(p.id.name) && !loose.get(path).has('*')
      if (!/[gy]/.test(node.regex.flags) && (tested(node, up) || constant)) found.push({ path, start: node.start + 1, end: node.start + 1 + node.regex.pattern.length, source: node.regex.pattern })
      else bad.add(key)
    })
  }
  return found.filter((t) => !bad.has(canonical(t.source)))
}

/**
 * `files` with the alternatives of such regular expressions in the order that `wishes` (patterns) has for them: a
 * wish is taken for each one that has the same alternatives as it.
 */
export function alternate(files, wishes = []) {
  const wish = new Map()
  for (const w of wishes) if (typeof w === 'string' && canonical(w)) wish.set(canonical(w), w)
  const out = new Map(files)
  for (const t of tables(files).sort((a, b) => b.start - a.start)) {
    const w = wish.get(canonical(t.source))
    if (!w || w === t.source) continue
    const code = out.get(t.path)
    out.set(t.path, code.slice(0, t.start) + w + code.slice(t.end))
  }
  return out
}

/**
 * Whether making the value `n` of a member runs nothing and changes nothing: a function, a name, a number, a string,
 * what is read of a name (`process.env.NODE_ENV`), and one or the other of such.
 */
const still = (n) =>
  isFunction(n) ||
  n.type === 'Identifier' ||
  n.type === 'Literal' ||
  (n.type === 'MemberExpression' && !n.computed && still(n.object)) ||
  (n.type === 'UnaryExpression' && n.operator !== 'delete' && still(n.argument)) ||
  ((n.type === 'BinaryExpression' || n.type === 'LogicalExpression') && still(n.left) && still(n.right)) ||
  (n.type === 'ConditionalExpression' && still(n.test) && still(n.consequent) && still(n.alternate))
/**
 * The classes and objects of `code` whose members may be in another order, each as `{ start, end, sep, segs }`: the
 * text from `start` to `end` is its `segs` (`{ name, text }`, with `name` empty for a member that keeps its place)
 * with `sep` between them. Of a class, the methods may move. Of an object, every member, if `internal` is true
 * of all the keys. One that has fewer than three, or two of one name, is left out.
 */
export function memberLists(code, ast, internal) {
  const found = []
  walk(ast, [], (n) => {
    const members = n.type === 'ClassBody' ? n.body : n.type === 'ObjectExpression' ? n.properties : null
    if (!members) return
    const object = n.type === 'ObjectExpression'
    const key = (m) => (m.static ? 'static ' : '') + (m.kind === 'get' || m.kind === 'set' ? m.kind + ' ' : '') + (m.key.name ?? m.key.value)
    if (object && !members.every((m, i) => m.type === 'Property' && !m.computed && m.key.type === 'Identifier' && internal(m.key.name) && (m.kind !== 'init' || still(m.value)) && (i === members.length - 1 || code[m.end] === ','))) return
    const names = members.map((m) => (object || (m.type === 'MethodDefinition' && !m.computed && m.key.type !== 'PrivateIdentifier') ? key(m) : ''))
    const moving = names.filter(Boolean)
    if (moving.length < 3 || new Set(moving).size !== moving.length) return
    const segs = []
    let pos = n.start + 1
    for (const [i, m] of members.entries()) {
      segs.push({ name: names[i], text: code.slice(pos, m.end) })
      pos = m.end + (object && i < members.length - 1 ? 1 : 0)
    }
    found.push({ start: n.start + 1, end: pos, sep: object ? ',' : '', segs })
  })
  return found
}
/** Such segments with the ones that may move in the order of `names`. */
export const placed = (segs, names) => {
  const by = new Map(segs.map((g) => [g.name, g]))
  let i = 0
  return segs.map((g) => (g.name ? by.get(names[i++]) : g))
}
const sameSet = (names) => [...names].sort().join()

/**
 * `files` with the members of such classes and objects in the order that `wishes` (lists of names) has for them: a
 * wish is taken for each one whose members that may move are the ones of the wish. So two objects with the same
 * members have them in the same order, as they should for an engine that keeps objects by the order of their members.
 */
export function rearrange(files, wishes = []) {
  const wish = new Map()
  for (const w of wishes) if (Array.isArray(w) && w.every((n) => typeof n === 'string')) wish.set(sameSet(w), w)
  const out = new Map(files)
  if (wish.size)
    for (let [path, code] of files) {
      if (!path.endsWith('.js')) continue
      // One at a time: what is in another one has moved once that one is written.
      for (let l; (l = memberLists(code, parse(code, { ecmaVersion: 'latest', sourceType: 'module' }), (k) => k.endsWith('_')).find((l) => wish.get(sameSet(names(l)))?.some((n, i) => n !== names(l)[i]))); )
        code = code.slice(0, l.start) + placed(l.segs, wish.get(sameSet(names(l)))).map((g) => g.text).join(l.sep) + code.slice(l.end)
      out.set(path, code)
    }
  return out
}
/** The names of the members of such a list that may move, in the order they are in. */
export const names = (l) => l.segs.map((g) => g.name).filter(Boolean)
