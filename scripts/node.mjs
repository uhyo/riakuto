// Checks that Node loads the built package as it is, with no bundler: every entry of `exports` is
// imported by its name (`riakuto/...`, which Node resolves through package.json), and the same small
// app is rendered with the server entries, to a string, to a web stream and to a stream of Node.
// `test/types/node` checks the declarations the same way, for TypeScript with `"module": "nodenext"`.
// Run `npm run build` first.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Writable } from 'node:stream'

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
for (const entry of Object.keys(pkg.exports)) await import(entry.replace(/^\./, 'riakuto'))

const { createElement: h, useState } = await import('riakuto')
const core = await import('riakuto/server')
const { default: React } = await import('riakuto/compat')
const { jsx } = await import('riakuto/compat/jsx-runtime')
const compat = await import('riakuto/compat/server')
const { prerenderToNodeStream } = await import('riakuto/compat/static')

function Count() {
  const [n] = useState(2)
  return h('p', { className: 'n' }, 'n = ', n)
}
assert.equal(core.renderToString(h(Count)), '<p class="n">n = <!-- -->2</p>')

class Hello extends React.Component {
  render() {
    return jsx('b', { children: 'hi ' + this.props.name })
  }
}
assert.equal(compat.renderToString(jsx(Hello, { name: 'string' })), '<b>hi string</b>')
assert.equal(compat.renderToStaticMarkup(jsx(Hello, { name: 'static' })), '<b>hi static</b>')
const web = await compat.renderToReadableStream(jsx(Hello, { name: 'web' }))
assert.equal(await new Response(web).text(), '<b>hi web</b>')

const written = await new Promise((resolve, reject) => {
  let out = ''
  const sink = new Writable({
    write(chunk, _, done) {
      out += chunk
      done()
    },
  })
  sink.on('finish', () => resolve(out))
  const stream = compat.renderToPipeableStream(jsx(Hello, { name: 'pipe' }), {
    onAllReady: () => stream.pipe(sink),
    onError: reject,
  })
})
assert.equal(written, '<b>hi pipe</b>')

const { prelude } = await prerenderToNodeStream(jsx(Hello, { name: 'prerender' }))
let html = ''
for await (const chunk of prelude) html += chunk
assert.equal(html, '<b>hi prerender</b>')

console.log(`node test passed: Node loads all ${Object.keys(pkg.exports).length} entries of dist/ and renders with them`)
