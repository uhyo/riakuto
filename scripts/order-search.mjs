// Looks for what makes the bundles with a budget (scripts/bundles.mjs) smallest after gzip, among what the build may
// choose freely, and writes it to scripts/order.json, which the build applies (scripts/mangle.mjs):
//
// - the short name of each private field and of what `S` has (mangle.mjs says which names they may have),
// - the order of the top-level declarations of each module of dist/, of the alternatives of its regular
//   expressions, and of the members of its classes and objects (order.mjs says what an order may change).
//
// Run it with `npm run order`, after a change that moved the sizes. `-- --minutes 30` gives it longer than the 6
// minutes it takes by default, `-- --rounds 5` more rounds in that time, and `-- --seed 7` another walk. It starts
// from the order.json that is there, so running it again goes on from where it was.
//
// It is a walk: one change at a time, kept when the sum of the sizes is not larger. For a name, the bundles are built
// again each time. For an order they are not: a bundler names a function the same wherever it is declared, so each
// bundle is built once and cut into its top-level declarations, which are then put together in the order that is
// tried. (The names of two functions that are used equally often are given in the order they are declared, so the real
// bundle of an order differs a little from the one that is put together. That is why there are rounds: each starts
// from the bundles as they are really built.) The walk over the orders also takes a step up now and then, fewer as
// its time runs out, which finds about twice as much as only going down: `-- --heat 0` turns that off, and
// `-- --names 0.5` gives the names half of the time in place of 0.3 of it.
import { parse } from 'acorn'
import { execSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { budgeted, bundle } from './bundles.mjs'
import { FIXED, arrows, groups, ordered, readDist, readOrder, shared, sharedNames, shortNames, shorten, shortenShared } from './mangle.mjs'
import { arrange, canonical, declared, memberLists, names as namesOf, parseUnits, pattern, placed as placedIn, print, tables } from './order.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i < 0 ? fallback : +process.argv[i + 1]
}
const minutes = arg('minutes', 6)
const rounds = arg('rounds', 3)
let seed = arg('seed', 1)
const random = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 8) % n)
const HEAT = arg('heat', 1)
const SHARE = arg('names', 0.3)
const gzip = (s) => gzipSync(s).length

// dist/ as tsc writes it, which every try starts from.
execSync('npx tsc -p tsconfig.build.json', { cwd: root, stdio: 'inherit' })
const plain = await readDist(root)
const order = await readOrder()
const disk = new Map(plain)
// Every name has a letter from the start: the ones that order.json has, or else the ones that the build gives.
order.shared = sharedNames(shared(plain), order.shared)
order.fields = shortNames(order.fields)
let ordering = null
/** Puts dist/ as the build would with `order`, and gives its files: as they are, and as they are before the names. */
async function apply() {
  // The orders take longer than the names, and a try of a name does not change them.
  if (ordering?.alternatives !== order.alternatives || ordering.members !== order.members || ordering.declarations !== order.declarations || ordering.stamp !== stamp)
    ordering = { alternatives: order.alternatives, members: order.members, declarations: order.declarations, stamp, files: ordered(arrows(plain), order) }
  const files = shortenShared(await shorten(ordering.files, order.fields), order.shared)
  for (const [path, text] of files) if (disk.get(path) !== text) await writeFile(root + path, text), disk.set(path, text)
  return ordering.files
}
// Changed when an order changes in place.
let stamp = 0

const programs = []
{
  await apply()
  let names = []
  for (const [name, , program] of budgeted) {
    programs.push([name, typeof program === 'function' ? program(names) : program])
    if (name === 'riakuto') names = (await bundle(program)).output.exports
  }
}
/** The sizes of the bundles as they are built from dist/. */
async function sizes() {
  const all = await Promise.all(programs.map(([, program]) => bundle(program, { logLevel: 'silent' })))
  return { total: all.reduce((a, b) => a + b.gzip, 0), text: all.map((b, i) => `${programs[i][0]}: ${b.gzip}`).join(', ') }
}

/** The walk over the short names: of the fields, and of what `S` has. */
async function names(deadline) {
  // Each kind of object has its names, which all differ: `which` says where they are kept.
  const kinds = [...groups.map((g) => ({ which: 'fields', names: Object.keys(g.fields).filter((f) => f !== FIXED), all: Object.keys(g.fields), rest: g.rest })), { which: 'shared', names: Object.keys(order.shared), all: Object.keys(order.shared), rest: [] }]
  await apply()
  let { total } = await sizes()
  const start = total
  let tries = 0
  let kept = 0
  while (Date.now() < deadline) {
    const kind = kinds[random(kinds.length)]
    const now = order[kind.which]
    const a = kind.names[random(kind.names.length)]
    const next = { ...now }
    if (random(2)) {
      // Two names of a kind take each other's letter,
      const b = kind.names[random(kind.names.length)]
      next[a] = now[b]
      next[b] = now[a]
    } else {
      // or one takes a letter that its kind has no use for.
      const letter = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ$_'[random(54)]
      if (kind.rest.includes(letter) || kind.all.some((f) => now[f] === letter)) continue
      next[a] = letter
    }
    if (next[a] === now[a]) continue
    tries++
    order[kind.which] = next
    await apply()
    const s = await sizes()
    if (s.total <= total) {
      if (s.total < total) kept++
      total = s.total
    } else order[kind.which] = now
  }
  console.log(`  names: ${tries} tried, ${kept} kept: ${start} → ${total} bytes in all`)
}

/** The top-level declarations of a bundle: each statement, and each variable of a `var` statement. */
function cut(code, withModules) {
  const marks = []
  const onComment = (block, text, start) => !block && /^ (dist\/|scripts\/|<stdin>|node_modules\/)/.test(text) && marks.push([start, text.trim()])
  const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', onComment })
  const region = (pos) => {
    let r = -1
    while (r + 1 < marks.length && marks[r + 1][0] < pos) r++
    return r
  }
  const units = []
  for (const s of ast.body) {
    const r = withModules ? region(s.start) : 0
    const at = { region: r, module: withModules && r >= 0 ? marks[r][1] : '' }
    if (s.type === 'VariableDeclaration') for (const d of s.declarations) units.push({ kind: s.kind, text: code.slice(d.start, d.end), name: declared(d.id, [])[0], ...at })
    else units.push({ kind: '', text: code.slice(s.start, s.end), name: s.id?.name, ...at })
  }
  return units
}

/**
 * A bundle as text. esbuild writes as one statement the variables of declarations that follow each other in their
 * module (`at` is the place there), also where nothing of what is between them is in the bundle.
 */
function join(units) {
  let out = ''
  let open = null
  for (const u of units) {
    if (open && !(u.kind && open.region === u.region && u.at - open.at <= 1)) (out += ';'), (open = null)
    if (u.kind) out += (open ? ',' : u.kind + ' ') + u.text
    else out += u.text
    open = u.kind ? u : null
  }
  return out + (open ? ';' : '')
}

/**
 * A bundle, cut: built once without new names (which tells the module and the declaration of each part) and once as
 * it is measured. Each part is given the unit of dist/ that it comes from, where there is one.
 */
async function model(name, program, mods) {
  const options = { absWorkingDir: root, logLevel: 'silent' }
  const [named, real] = (await Promise.all([bundle(program, { ...options, minify: false, minifySyntax: true }), bundle(program, options)])).map((b) => b.text)
  const before = cut(named, true)
  const units = cut(real)
  if (before.length !== units.length) throw Error(`order: ${name} is not cut the same with and without new names`)
  const used = new Set()
  let last = -1
  units.forEach((u, i) => {
    const p = before[i]
    if (p.region !== before[i - 1]?.region) last = -1
    if ((p.kind !== u.kind) | (!p.name !== !u.name)) throw Error(`order: ${name} is not cut the same with and without new names`)
    u.region = p.region
    u.module = p.module
    const mod = mods.get(p.module)
    if (!mod) return
    // esbuild adds a number to a name that two modules have, and names a default export after its module.
    let unit = p.name && mod.units.find((x) => x.names.includes(p.name) || x.names.includes(p.name.replace(/\d+$/, '')) || (x.key === 'default' && /_default\d*$/.test(p.name)))
    if (!p.name && !/^__\w+\(/.test(p.text)) {
      // A statement that declares nothing, and is not esbuild's own (`__export(...)`): the one of the module that
      // begins the most like it, or else the next one after what came before it in the bundle.
      const sig = p.text.replace(/\s+/g, '').replaceAll("'", '"')
      const free = mod.units.filter((x) => x.key[0] === '#' && !x.gone && !used.has(x))
      let best = 5
      for (const x of free) {
        const k = x.key.slice(1).replaceAll("'", '"')
        let n = 0
        while (n < k.length && k[n] === sig[n]) n++
        if (n > best) (best = n), (unit = x)
      }
      unit ||= free.find((x) => x.index > last)
      if (unit) used.add(unit)
    }
    if (unit) last = unit.index
    u.unit = unit
  })
  return { name, units, real, modules: new Set(units.map((u) => u.module)) }
}

/** The bundle with every module in the order of `orders` (module → units in order). */
function render(m, orders) {
  const regions = new Map()
  for (const u of m.units) {
    if (!regions.has(u.region)) regions.set(u.region, { module: u.module, before: [], after: [], of: new Map() })
    const r = regions.get(u.region)
    // What esbuild adds (the object of a namespace, the exports of the bundle) stays before or after the module.
    if (!u.unit) (r.of.size ? r.after : r.before).push(u)
    else if (r.of.has(u.unit)) r.of.get(u.unit).push(u)
    else r.of.set(u.unit, [u])
  }
  const out = []
  for (const r of regions.values()) {
    for (const u of r.before) (u.at = NaN), out.push(u)
    let at = 0
    if (r.of.size)
      for (const unit of orders.get(r.module)) {
        // esbuild makes one statement of declarations that have nothing but imports between them.
        if (!unit.gone) at++
        if (r.of.has(unit)) for (const u of r.of.get(unit)) (u.at = at), out.push(u)
      }
    for (const u of r.after) (u.at = NaN), out.push(u)
  }
  return join(out) + '\n'
}

/** The walk over the orders. */
async function orders(deadline) {
  let files = await apply()
  const module = { ecmaVersion: 'latest', sourceType: 'module' }
  // An order is kept as the list that gives it, so that a move is one of a place in the module. (A module is
  // taken as it is before its names are shortened, which leaves its statements where they are.)
  const lists = () => {
    const mods = new Map()
    const kinds = new Map()
    let settled = true
    for (const [path, code] of files) {
      if (!path.endsWith('.js')) continue
      const { units } = parseUnits(code)
      const list = arrange(units, units.map((u) => u.key)).map((u) => u.key)
      if (list.some((k, i) => k !== units[i].key)) (order.declarations[path] = list), (settled = false), stamp++
      mods.set(path, { units, list })
      // The classes and objects whose members may move: those with the same members are one kind, with one order.
      for (const l of memberLists(code, parse(code, module), (k) => k.endsWith('_'))) {
        const now = namesOf(l)
        const key = [...now].sort().join()
        if (!kinds.has(key)) kinds.set(key, { now, places: [] })
        else if (kinds.get(key).now.some((n, i) => n !== now[i])) (order.members = [...order.members.filter((w) => [...w].sort().join() !== key), kinds.get(key).now]), (settled = false), stamp++
      }
    }
    return settled && { mods, kinds }
  }
  const settled = lists() || ((files = await apply()), lists())
  if (!settled) throw Error('order: the order of a module does not settle')
  const { mods, kinds } = settled
  const models = await Promise.all(programs.map(([name, program]) => model(name, program, mods)))

  // What is written in another order than tsc wrote it is a wish: the rest is left out of order.json.
  const written = new Set(tables(plain).map((t) => t.source))
  for (const [path, code] of plain) if (path.endsWith('.js')) for (const l of memberLists(code, parse(code, module), (k) => k.endsWith('_'))) written.add(namesOf(l).join())
  // The regular expressions whose alternatives may be in any order.
  const exps = new Map()
  for (const t of tables(files)) if (!exps.has(canonical(t.source))) exps.set(canonical(t.source), { tree: pattern(t.source), now: t.source, places: [] })
  for (const exp of exps.values()) {
    exp.groups = []
    const walk = (n) => {
      if (n.alts.length > 1) exp.groups.push(n)
      for (const a of n.alts) for (const x of a) if (typeof x !== 'string') walk(x.node)
    }
    walk(exp.tree)
  }
  // A part of a bundle is text, with the places where it has what may be in another order: a regular expression
  // (`now`), or the members of a class or an object (`segs`, each of them such text again).
  const text = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.segs ? placedIn(p.segs, p.kind.now).map((g) => text(g.parts)).join(p.sep) : `/${p.now}/`)).join('')
  // In a bundle the fields have their short names.
  const short = (name) => name.replace(/[\w$]+$/, (k) => (Object.hasOwn(order.fields, k) ? order.fields[k] : k))
  const byShort = new Map([...kinds.values()].map((kind) => [kind.now.map(short).join(), kind]))
  for (const m of models)
    for (const u of m.units) {
      const place = [m, u]
      u.parts = [u.text]
      // A declaration alone is no program: `var` makes it one.
      const pre = u.kind ? 'var ' : ''
      let found = []
      try {
        if (kinds.size && u.text.length > 99) found = memberLists(pre + u.text, parse(pre + u.text, module), () => true)
      } catch {}
      let end = 0
      for (const l of found.sort((a, b) => a.start - b.start)) {
        const kind = byShort.get(namesOf(l).join())
        // One that is inside another one stays as it is.
        if (!kind || l.start - pre.length < end) continue
        let i = 0
        for (const g of l.segs) (g.parts = [g.text]), g.name && (g.name = kind.now[i++])
        u.parts.splice(-1, 1, u.text.slice(end, l.start - pre.length), { kind, segs: l.segs, sep: l.sep }, u.text.slice((end = l.end - pre.length)))
        kind.places.push(place)
      }
      const cut = (parts) =>
        parts.flatMap((p) => {
          if (typeof p !== 'string') {
            for (const g of p.segs) g.parts = cut(g.parts)
            return [p]
          }
          let out = [p]
          for (const exp of exps.values()) {
            const n = out.length
            out = out.flatMap((q) => (typeof q === 'string' ? q.split(`/${exp.now}/`).flatMap((s, i) => (i ? [exp, s] : [s])) : [q]))
            if (out.length > n && !exp.places.includes(place)) exp.places.push(place)
          }
          return out
        })
      u.parts = cut(u.parts)
    }
  const moving = [...exps.values()].filter((exp) => exp.places.length)
  const membered = [...kinds.values()].filter((kind) => kind.places.length)
  /** After a change of one of those: the text of the parts that have it, and the bundles to measure. */
  const changed = (places) => {
    for (const [, u] of places) u.text = text(u.parts)
    return new Set(places.map(([m]) => m))
  }

  const placed = new Map([...mods].map(([path, mod]) => [path, arrange(mod.units, mod.list)]))
  for (const m of models) {
    const whole = render(m, placed)
    // What is put together has to be the bundle itself, or the sizes that the search sees are not the real ones.
    m.size = gzip(whole)
    if (whole !== m.real) {
      console.log(`  (${m.name}: put together it is ${m.size} bytes, built it is ${gzip(m.real)})`)
      if (process.env.ORDER_DEBUG) {
        let i = 0
        while (whole[i] === m.real[i]) i++
        console.log('    put together: ' + whole.slice(i - 60, i + 80) + '\n    built:        ' + m.real.slice(i - 60, i + 80))
      }
    }
  }
  // The units that are in a bundle: moving another changes nothing.
  const movable = []
  for (const [path, mod] of mods) {
    const present = new Set(models.flatMap((m) => m.units.filter((u) => u.module === path && u.unit).map((u) => u.unit.key)))
    if (present.size > 1 && mod.units.some((u) => u.free && present.has(u.key))) for (const key of present) movable.push([path, key])
  }
  let total = models.reduce((a, m) => a + m.size, 0)
  const start = total
  let tries = 0
  let kept = 0
  // The walk may go up a little, less and less as its time ends, so that it does not stay in the first hollow that
  // it finds: `heat` is how many bytes larger a try may easily be. What is saved is the smallest that it saw.
  const began = Date.now()
  const heat = () => HEAT * Math.max(0, 1 - (Date.now() - began) / ((deadline - began) * 0.8))
  let least = total
  let best = null
  const keep = () => ({ lists: new Map([...mods].map(([path, mod]) => [path, mod.list])), exps: new Map([...exps.values()].map((exp) => [exp, exp.now])), kinds: new Map([...kinds.values()].map((kind) => [kind, kind.now])) })
  /**
   * Measures the bundles in `changed` again; `undo` if they are too much larger in all. `was` puts into what is
   * remembered what the try has changed already.
   */
  const settle = (changed, undo, was) => {
    tries++
    let next = total
    const now = []
    for (const m of changed) {
      const size = gzip(render(m, placed))
      now.push([m, size])
      next += size - m.size
    }
    if (next > total && !(HEAT && Math.exp((total - next) / heat()) > random(1e6) / 1e6)) return undo()
    // Going up, the smallest is left behind: remember it.
    if (next > total && total === least && !best) (best = keep()), was?.(best)
    if (next < total) kept++
    total = next
    for (const [m, size] of now) m.size = size
    if (total < least) (least = total), (best = null)
    return true
  }
  while (Date.now() < deadline) {
    const which = random(10)
    if (which < 2 && moving.length) {
      // An alternative of a regular expression goes to another place among the ones it is with.
      const exp = moving[random(moving.length)]
      const { alts } = exp.groups[random(exp.groups.length)]
      const from = random(alts.length)
      const to = random(alts.length)
      if (from === to) continue
      const before = alts.slice()
      const now = exp.now
      alts.splice(to, 0, alts.splice(from, 1)[0])
      exp.now = print(exp.tree)
      settle(
        changed(exp.places),
        () => (alts.splice(0, alts.length, ...before), (exp.now = now), changed(exp.places)),
        (best) => best.exps.set(exp, now),
      )
    } else if (which < 3 && membered.length) {
      // A member of a class or an object goes to another place in it.
      const kind = membered[random(membered.length)]
      const before = kind.now
      const from = random(before.length)
      const to = random(before.length)
      if (from === to) continue
      kind.now = before.slice()
      kind.now.splice(to, 0, kind.now.splice(from, 1)[0])
      settle(
        changed(kind.places),
        () => ((kind.now = before), changed(kind.places)),
        (best) => best.kinds.set(kind, before),
      )
    } else {
      // A declaration goes to another place in its module: mostly anywhere, sometimes nearby.
      const [path, key] = movable[random(movable.length)]
      const mod = mods.get(path)
      const list = mod.list.slice()
      const from = list.indexOf(key)
      // Sometimes with the ones that follow it.
      const run = list.splice(from, random(3) ? 1 : 2 + random(4))
      const to = random(4) ? random(list.length + 1) : Math.max(0, Math.min(list.length, from + random(9) - 4))
      list.splice(to, 0, ...run)
      const next = arrange(mod.units, list)
      const before = placed.get(path)
      if (next.every((u, i) => u === before[i])) continue
      placed.set(path, next)
      if (settle(models.filter((m) => m.modules.has(path)), () => void placed.set(path, before))) mod.list = next.map((u) => u.key)
    }
  }
  if (best) {
    for (const [path, list] of best.lists) mods.get(path).list = list
    for (const [exp, now] of best.exps) exp.now = now
    for (const [kind, now] of best.kinds) kind.now = now
  }
  console.log(`  orders: ${tries} tried, ${kept} kept: ${start} → ${least} bytes in all (as put together)`)
  order.declarations = { ...order.declarations }
  for (const [path, mod] of mods) if (mod.units.length > 1 && mod.units.some((u) => u.free)) order.declarations[path] = mod.list
  order.alternatives = [...exps.values()].map((exp) => exp.now).filter((now) => !written.has(now))
  order.members = [...kinds.values()].map((kind) => kind.now).filter((now) => !written.has(now.join()))
}

/** scripts/order.json, with a line for each module and each regular expression. */
const save = () =>
  writeFile(
    root + 'scripts/order.json',
    `{\n "fields": ${JSON.stringify(order.fields)},\n "shared": ${JSON.stringify(order.shared)},\n "alternatives": [\n${order.alternatives.map((a) => '  ' + JSON.stringify(a)).join(',\n')}\n ],\n "members": [\n${order.members.map((a) => '  ' + JSON.stringify(a)).join(',\n')}\n ],\n "declarations": {\n${Object.keys(order.declarations)
      .sort()
      .map((path) => `  ${JSON.stringify(path)}: ${JSON.stringify(order.declarations[path])}`)
      .join(',\n')}\n }\n}\n`,
  )

const before = await sizes()
console.log(`before: ${before.total} bytes in all (${before.text})`)
const began = Date.now()
for (let round = 1; round <= rounds; round++) {
  console.log(`round ${round} of ${rounds}`)
  const end = began + (minutes * 60000 * round) / rounds
  // A name costs a build to try, an order does not: the orders get most of the time.
  await names(Date.now() + (end - Date.now()) * SHARE)
  await orders(end)
  await save()
  await apply()
  const now = await sizes()
  console.log(`  built: ${now.total} bytes in all (${now.text})`)
}
