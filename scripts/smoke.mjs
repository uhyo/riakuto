// Checks the built package the way an application consumes it: a small app written against
// `react` / `react-dom` is bundled with those names aliased to dist/compat, then run in jsdom,
// where it renders into an empty element and hydrates one that holds markup. One of its components
// is written as React Compiler writes it, with its memo cache from `react/compiler-runtime`.
// The same components are also rendered to a string and to a stream with `react-dom/server` aliased to
// dist/compat/server, in Node itself, where there is no DOM.
// Run `npm run build` first.
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { fileURLToPath } from 'node:url'

const dist = (p) => fileURLToPath(new URL(`../dist/${p}`, import.meta.url))
const app = `
  import React, { Component, useState } from 'react'
  import { createRoot, hydrateRoot } from 'react-dom/client'
  import { flushSync } from 'react-dom'
  import { jsx, jsxs, Fragment } from 'react/jsx-runtime'
  import { c as _c } from 'react/compiler-runtime'

  class Hello extends Component {
    render() {
      return jsx('b', { children: 'hi ' + this.props.name })
    }
  }
  let made = 0
  function Compiled(t0) {
    const $ = _c(2)
    const { n } = t0
    let t1
    if ($[0] !== n) {
      made++
      t1 = jsx('i', { children: n })
      $[0] = n
      $[1] = t1
    } else t1 = $[1]
    return t1
  }
  let set, native
  function App() {
    const [n, setN] = useState(1)
    set = setN
    return jsx('p', { onClick: (e) => (native = e.nativeEvent === e), children: jsx(Hello, { name: n }) })
  }
  const counted = document.createElement('div')
  let setOther
  function Counted() {
    const [other, setO] = useState(0)
    setOther = setO
    return jsxs(Fragment, { children: [other, jsx(Compiled, { n: 1 })] })
  }
  flushSync(() => createRoot(counted).render(jsx(Counted, {})))
  flushSync(() => setOther(1))
  const compiled = counted.innerHTML + ' made ' + made
  const el = document.createElement('div')
  document.body.append(el)
  flushSync(() => createRoot(el).render(React.createElement(App)))
  flushSync(() => set(2))
  el.querySelector('p').click()
  // Markup as the server writes it, taken over by the client.
  const served = document.createElement('div')
  served.innerHTML = '<p><b>hi 1</b></p>'
  const b = served.querySelector('b')
  flushSync(() => hydrateRoot(served, React.createElement(App)))
  flushSync(() => set(3))
  const hydrated = served.querySelector('b') === b && served.innerHTML
  globalThis.result = [el.innerHTML, native, React.version.split('.')[0], hydrated, compiled].join(' | ')
`
const server = `
  import { Component, Suspense, use, useState } from 'react'
  import { renderToPipeableStream, renderToStaticMarkup, renderToString } from 'react-dom/server'
  import { prerender } from 'react-dom/static'
  import { jsx } from 'react/jsx-runtime'

  class Hello extends Component {
    render() {
      return jsx('b', { children: 'hi ' + this.props.name })
    }
  }
  const Later = () => use(new Promise(() => {}))
  function App() {
    const [n] = useState(1)
    return jsx('p', { className: 'a', onClick() {}, children: [jsx(Hello, { name: n }), jsx(Suspense, { fallback: 'wait', children: jsx(Later, {}) })] })
  }
  globalThis.result = [renderToString(jsx(App, {})), renderToStaticMarkup(jsx(App, {})), typeof document].join(' | ')
  // As a response of Node is written: the destination is anything with write, end and on.
  globalThis.piped = new Promise((resolve) => {
    let html = ''
    const decoder = new TextDecoder()
    const destination = { write: (chunk) => ((html += decoder.decode(chunk)), true), end: () => resolve(html), on() {} }
    const stream = renderToPipeableStream(jsx(Hello, { name: 'pipe' }), { onShellReady: () => stream.pipe(destination), bootstrapModules: ['/client.js'] })
  })
  // A page that is built ahead of time, once its data is there.
  globalThis.prerendered = prerender(jsx(Suspense, { fallback: 'wait', children: jsx(Hello, { name: 'static' }) })).then(
    async ({ prelude, postponed }) => (await new Response(prelude).text()) + ' | ' + postponed,
  )
`
const bundle = async (contents, options = {}) => {
  const out = await build({
    stdin: { contents, resolveDir: dist('.'), loader: 'js' },
    bundle: true,
    write: false,
    format: 'iife',
    ...options,
    alias: {
      react: dist('compat/index.js'),
      'react-dom': dist('compat/dom.js'),
      'react-dom/client': dist('compat/client.js'),
      'react-dom/server': dist('compat/server.js'),
      'react-dom/static': dist('compat/static.js'),
      'react/jsx-runtime': dist('compat/jsx-runtime.js'),
      'react/compiler-runtime': dist('compat/compiler-runtime.js'),
    },
  })
  return out.outputFiles[0].text
}
const check = (received, expected) => {
  if (received !== expected) {
    console.error(`smoke test failed\n  expected: ${expected}\n  received: ${received}`)
    process.exit(1)
  }
}
const dom = new JSDOM('<body></body>', { runScripts: 'outside-only' })
dom.window.eval(await bundle(app))
check(dom.window.result, '<p><b>hi 2</b></p> | true | 19 | <p><b>hi 3</b></p> | 1<i>1</i> made 1')
// Separate production bundles: importing a base class in one must not mask missing
// registration in another. Application props can share names with private Fiber fields.
const render = async (component) => {
  const code = await bundle(`
    import { createRoot } from 'react-dom/client'
    import { flushSync } from 'react-dom'
    import { jsx } from 'react/jsx-runtime'
    ${component}
    const el = document.createElement('div')
    flushSync(() => createRoot(el).render(jsx(App, { state: 'ok', tag_: 'b' })))
    globalThis.result = el.innerHTML
  `, { minify: true })
  dom.window.result = null
  dom.window.eval(code)
  check(dom.window.result, '<b>ok</b>')
}
await render(`
  import 'riakuto/compat/external-classes'
  class App {
    constructor(props) { this.props = props }
    render() { return jsx(this.props.tag_, { children: this.props.state }) }
  }
  App.prototype.isReactComponent = {}
`)
await render(`
  import { PureComponent } from 'react'
  class App extends PureComponent {
    render() { return jsx(this.props.tag_, { children: this.props.state }) }
  }
`)
await render(`
  import { useState } from 'react'
  function App(props) { return jsx(props.tag_, { children: useState(props.state)[0] }) }
`)

;(0, eval)(await bundle(server))
check(globalThis.result, '<p class="a"><b>hi 1</b><!--$!--><template></template>wait<!--/$--></p> | <p class="a"><b>hi 1</b>wait</p> | undefined')
check(await globalThis.piped, '<link rel="modulepreload" fetchPriority="low" href="/client.js"/><b>hi pipe</b><script type="module" src="/client.js" async=""></script>')
check(await globalThis.prerendered, '<!--$--><b>hi static</b><!--/$--> | null')
console.log('smoke test passed: dist/compat works as an alias for react, react-dom, react-dom/server, react-dom/static and react/compiler-runtime')
