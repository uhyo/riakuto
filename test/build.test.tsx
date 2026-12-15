// @vitest-environment node
// What the build does to dist/ after tsc (scripts/mangle.mjs, scripts/order.mjs): it gives short names and puts what
// may be in any order in the order that scripts/order.json wishes for. That file is found by a search and is never
// read by a person, so whatever it says, a module has to do what it did.
import { describe, expect, it } from 'vitest'
// @ts-expect-error: a script of the build, which has no types
import { alternate, canonical, parseUnits, rearrange, reorder, tables } from '../scripts/order.mjs'
// @ts-expect-error: a script of the build, which has no types
import { arrows, groups, shortNames, shortenShared } from '../scripts/mangle.mjs'

const files = (o: Record<string, string>) => new Map(Object.entries(o))
/** What a module without imports exports as `out`. */
const run = (code: string) => new Function(code.replace(/^export /gm, '') + '\nreturn out')()
/** The keys in every order that `n` shuffles give. */
const shuffles = (keys: string[], n: number) => {
  let seed = 1
  const random = (k: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 8) % k)
  return Array.from({ length: n }, () => {
    const list = keys.slice()
    for (let i = list.length - 1; i > 0; i--) {
      const j = random(i + 1)
      ;[list[i], list[j]] = [list[j], list[i]]
    }
    return list
  })
}

describe('the order of declarations', () => {
  const code = `
const log = [];
const c = () => 3;
const N = 5;
const table = new Set();
const b = () => c() + N + table.size;
const a = () => b() + 1;
log.push(a());
const d = () => a;
log.push(typeof d);
export const out = log;
log.push(b());
`
  const keys: string[] = parseUnits(code).units.map((u: any) => u.key)

  it('gives a module that does the same, whatever the order that is wished for', () => {
    expect(run(code)).toEqual([9, 'function', 8])
    for (const list of shuffles(keys, 300)) expect(run(reorder(code, list))).toEqual([9, 'function', 8])
    expect(run(reorder(code, []))).toEqual([9, 'function', 8])
    expect(run(reorder(code, ['no', 'such', 'names']))).toEqual([9, 'function', 8])
  })

  it('moves what does nothing when the module is evaluated, and keeps the other statements in their order', () => {
    const out = reorder(code, [...keys].reverse())
    expect(out).not.toBe(code)
    expect(out.length).toBe(code.length)
    const at = (s: string) => out.indexOf(s)
    expect(at('log.push(a())')).toBeLessThan(at('log.push(typeof d)'))
    expect(at('log.push(typeof d)')).toBeLessThan(at('log.push(b())'))
    // `d` is only named, not called, by the statement that asks for its type: it still has to be there.
    expect(at('const d =')).toBeLessThan(at('log.push(typeof d)'))
  })

  it('leaves a module as it is when it is given the order that it has', () => {
    const ordered = reorder(code, keys)
    expect(reorder(ordered, parseUnits(ordered).units.map((u: any) => u.key))).toBe(ordered)
  })
})

describe('the order of alternatives', () => {
  const a = `export const T = /^(ab|c(d|e)?|f)$/;\nexport const g = (s) => T.test(s) && /^(x|y)$/.test(s[0]);\n`
  const b = `import { T } from './a.js';\nexport const h = (s) => T.test(s);\n`

  it('is the one that is wished for, where a regular expression is only tested', () => {
    const out = alternate(files({ 'dist/a.js': a, 'dist/b.js': b }), ['^(f|c(e|d)?|ab)$', '^(y|x)$'])
    expect(out.get('dist/a.js')).toContain('/^(f|c(e|d)?|ab)$/')
    expect(out.get('dist/a.js')).toContain('/^(y|x)$/')
    const before = run(a + 'const out = g')
    const after = run(out.get('dist/a.js') + 'const out = g')
    for (const s of ['ab', 'c', 'cd', 'ce', 'f', 'x', 'abc', 'cde', '', 'fx']) expect(after(s)).toBe(before(s))
  })

  it('is not changed by a wish for other alternatives', () => {
    const all = files({ 'dist/a.js': a, 'dist/b.js': b })
    expect(alternate(all, ['^(f|c(e|d)?|abc)$', '^(f|c(e|d)|ab)$', '(', 7]).get('dist/a.js')).toBe(a)
    expect(canonical('^(f|c(e|d)?|ab)$')).toBe(canonical('^(ab|c(d|e)?|f)$'))
    expect(canonical('^(f|c(e|d)|ab)$')).not.toBe(canonical('^(ab|c(d|e)?|f)$'))
    expect(canonical('a[|)]b|\\|c')).toBe(canonical('\\|c|a[|)]b'))
  })

  it('is not changed where the order can be seen', () => {
    // What matched is used, or the place of the match is kept, or another module does more than test.
    const seen = files({
      'dist/a.js': `export const T = /^(ab|c)/;\nexport const U = /(ab|c)/g;\nexport const V = /^(a|ab)/;\nexport const f = (s) => s.replace(/(a|ab)/, '') + U.test(s) + V.test(s);\n`,
      'dist/b.js': `import { T, V as W } from './a.js';\nexport const h = (s) => T.exec(s);\nexport const i = (s) => s.match(W);\n`,
    })
    expect(tables(seen)).toEqual([])
    expect(alternate(seen, ['^(c|ab)', '(c|ab)', '^(ab|a)', '(ab|a)'])).toEqual(seen)
  })
})

describe('the order of members', () => {
  const code = `
class C {
  x = [];
  // The first.
  one() { return 1; }
  two() { return this.one() + 1; }
  three() { return 3; }
}
const make = (a) => ({ a_: a, b_() { return 2; }, c_: 3 });
const open = { a_: 1, b_: 2, c: 3 };
const made = { a_: 1, b_: make(), c_: 3 };
export const out = [Object.keys(new C()), new C().two(), Object.keys(make(1)), Object.keys(open), Object.keys(made)];
`
  it('is the one that is wished for, of methods and of objects that have only private fields', () => {
    const out = rearrange(files({ 'dist/a.js': code }), [
      ['three', 'one', 'two'],
      ['c_', 'a_', 'b_'],
    ]).get('dist/a.js')
    expect(out.indexOf('three()')).toBeLessThan(out.indexOf('// The first.'))
    expect(out.indexOf('x = []')).toBeLessThan(out.indexOf('three()'))
    // An object with a key that is not private keeps its order, and so does one whose members are made by a call.
    expect(run(out)).toEqual([['x'], 2, ['c_', 'a_', 'b_'], ['a_', 'b_', 'c'], ['a_', 'b_', 'c_']])
  })

  it('is not changed by a wish for other members', () => {
    expect(rearrange(files({ 'dist/a.js': code }), [['three', 'one'], ['c_', 'a_', 'b_', 'd_'], 'one', [1, 2, 3]]).get('dist/a.js')).toBe(code)
  })
})

describe('functions as arrow functions', () => {
  it('are written for the functions that cannot tell', () => {
    const code = `
export function plain(a, b = 2) { return a + b; }
export async function later(a) { return (await a) + 1; }
function self() { return this; }
function rest() { return arguments.length; }
function* each() { yield 1; }
function Made() {}
function inner() { return function () { return this; }.call(7) + [1].map(function () { return arguments.length; })[0]; }
export const out = [plain(1), self.call(each) === each, rest(1, 2), [...each()], new Made() instanceof Made, inner(), plain.name, plain.length];
`
    const out = arrows(files({ 'dist/a.js': code })).get('dist/a.js')
    expect(out).toContain('export const plain = (a, b = 2) =>')
    expect(out).toContain('export const later = async (a) =>')
    expect(out).toContain('const inner = () =>')
    for (const kept of ['function self()', 'function rest()', 'function* each()', 'function Made()']) expect(out).toContain(kept)
    // An arrow function is not there before it is declared: the order puts it before the statement that calls it.
    expect(run(reorder(out))).toEqual(run(code))
    expect(run(code)).toEqual([3, true, 2, [1], true, 10, 'plain', 1])
  })

  it('are not written for a function that another module uses as more than a function', () => {
    const out = arrows(files({ 'dist/a.js': `export function A() {}\nexport function b() {}\n`, 'dist/b.js': `import { A } from './a.js';\nexport const a = new A();\n` }))
    expect(out.get('dist/a.js')).toContain('export function A()')
    expect(out.get('dist/a.js')).toContain('export const b = () =>')
  })
  it('are not written for what modules that import each other use of each other', () => {
    // Whichever of the two is evaluated first may call the other's function, but could not read its constant.
    const out = arrows(
      files({
        'dist/a.js': `import { g } from './b.js';\nexport function f() {}\nexport function own() {}\n`,
        'dist/b.js': `import { f } from './a.js';\nexport function g() {}\nexport const now = f();\n`,
        'dist/c.js': `import { g } from './b.js';\nexport function h() {}\n`,
      }),
    )
    expect(out.get('dist/a.js')).toContain('export function f()')
    expect(out.get('dist/a.js')).toContain('export const own = () =>')
    expect(out.get('dist/b.js')).toContain('export function g()')
    expect(out.get('dist/c.js')).toContain('export const h = () =>')
  })
})

describe('short names', () => {
  it('are the ones that are wished for, where a kind of object can take them', () => {
    const plain = shortNames()
    for (const { fields } of groups) for (const name in fields) expect(plain[name]).toBe(fields[name])
    const wished = shortNames({ parent_: 'Z', child_: plain.sibling_, tag_: 'Q', sibling_: '??', nothing_: 'x' })
    expect(wished.parent_).toBe('Z')
    expect(wished.child_).toBe(plain.sibling_)
    // The field whose name was taken has another one, and no two of a kind have the same.
    expect(wished.sibling_).not.toBe(plain.sibling_)
    expect(wished.tag_).toBe(plain.tag_)
    expect('nothing_' in wished).toBe(false)
    for (const { fields, rest } of groups) {
      const short = [...Object.keys(fields).map((name) => wished[name]), ...rest]
      expect(new Set(short).size).toBe(short.length)
    }
  })

  it('are given to what `S` has, in every module', () => {
    const dom = `export const S = {\n  busy: () => false,\n};\nS.on = 1;\n`
    const other = `import { S as T } from './dom.js';\nexport const f = (S) => T.on + T.busy() + S.on;\n`
    const out = shortenShared(files({ 'dist/dom.js': dom, 'dist/compat/x.js': other.replace('./dom.js', '../dom.js') }), { on: 'q' })
    expect(out.get('dist/dom.js')).toBe(`export const S = {\n  a: () => false,\n};\nS.q = 1;\n`)
    // Another `S` is not that one.
    expect(out.get('dist/compat/x.js')).toContain('T.q + T.a() + S.on')
    // Passed on as a whole, it may be asked for anything: its names stay.
    const loose = files({ 'dist/dom.js': dom, 'dist/b.js': `import { S } from './dom.js';\nexport const g = () => Object.keys(S);\n` })
    expect(shortenShared(loose, { on: 'q' })).toEqual(loose)
  })
})
