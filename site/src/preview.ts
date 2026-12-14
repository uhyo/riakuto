// What runs in the preview of the playground: the program, compiled, in an HTML document of its own.

/** The entries of `exports` that the playground offers, and the names React code uses for compat. */
export function importMap(packageUrl: string) {
  const at = (file: string) => new URL(file, packageUrl).href
  return {
    imports: {
      riakuto: at('index.js'),
      'riakuto/jsx-runtime': at('jsx-runtime.js'),
      'riakuto/jsx-dev-runtime': at('jsx-runtime.js'),
      'riakuto/compat': at('compat/index.js'),
      'riakuto/compat/jsx-runtime': at('compat/jsx-runtime.js'),
      'riakuto/compat/client': at('compat/client.js'),
      'riakuto/compat/dom': at('compat/dom.js'),
      react: at('compat/index.js'),
      'react/jsx-runtime': at('compat/jsx-runtime.js'),
      'react/jsx-dev-runtime': at('compat/jsx-runtime.js'),
      'react-dom': at('compat/dom.js'),
      'react-dom/client': at('compat/client.js'),
    },
  }
}

/** Code that imports `react` is React code: its JSX goes to compat's runtime. */
export const jsxImportSourceOf = (code: string) => (/from\s+['"]react(-dom)?(\/[\w-]+)?['"]/.test(code) ? 'react' : 'riakuto')

// Passes what the program writes to the console, and its errors, to the playground.
const bridge = `
const send = (level, args) => {
  const text = args.map((a) => {
    if (a instanceof Error) return a.stack || String(a)
    if (typeof a === 'string') return a
    try { return JSON.stringify(a) } catch { return String(a) }
  }).join(' ')
  parent.postMessage({ source: 'riakuto-playground', level, text }, '*')
}
for (const level of ['log', 'info', 'warn', 'error']) {
  const original = console[level]
  console[level] = (...args) => { send(level, args); original.apply(console, args) }
}
addEventListener('error', (e) => send('error', [e.error ?? e.message]))
addEventListener('unhandledrejection', (e) => send('error', [e.reason]))
// A module that cannot be fetched is an error on the script that imports it, which does not reach the window.
addEventListener('error', (e) => {
  if (e.target instanceof HTMLScriptElement && e.target.type === 'module') {
    send('error', ['A module that the program imports could not be loaded. Check the connection, then press Run again.'])
  }
}, true)
`

/** The document of the preview. `code` is JavaScript already, with its imports left as they are. */
export function previewDocument(code: string, packageUrl: string) {
  const script = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1')
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>body { font: 15px/1.5 system-ui, sans-serif; margin: 12px; color-scheme: light dark }</style>
<script type="importmap">${script(JSON.stringify(importMap(packageUrl)))}</script>
<script>${bridge}</script>
</head>
<body>
<div id="root"></div>
<script type="module">${script(code)}</script>
</body>
</html>`
}
