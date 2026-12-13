// riakuto/compat under the module names that React's tests require (the riakuto run aliases them in
// vitest.react-suite.config.ts). Imported again, after a reset, for each test.
// What React's tests read from React's internals (`__CLIENT_INTERNALS_…`, `__DOM_INTERNALS_…`):
// riakuto has none, so a test fails at the first use with a message that the comparison leaves out.
const internals = (path: string): any =>
  new Proxy(function () {}, {
    get: (_, key) => (typeof key === 'string' ? internals(`${path}.${key}`) : undefined),
    apply: () => {
      throw new Error(`react-suite: uses React internals (${path})`)
    },
    set: () => true,
  })

const withInternals = (m: Record<string, any>) =>
  new Proxy(m, {
    get: (t, key) => (typeof key === 'string' && key.includes('INTERNALS') && !(key in t) ? internals(key) : t[key as any]),
  })

export async function load(): Promise<Record<string, any>> {
  const modules = await loadModules()
  for (const k in modules) modules[k] = withInternals(modules[k])
  return modules
}

async function loadModules(): Promise<Record<string, any>> {
  const [react, jsx, compiler, dom, client, server, stat, testUtils, ses] = await Promise.all([
    import('react'),
    import('react/jsx-runtime'),
    import('react/compiler-runtime'),
    import('react-dom'),
    import('react-dom/client'),
    import('react-dom/server'),
    import('react-dom/static'),
    import('react-dom/test-utils'),
    import('use-sync-external-store/shim'),
  ])
  return {
    react,
    'react/jsx-runtime': jsx,
    'react/jsx-dev-runtime': jsx,
    'react/compiler-runtime': compiler,
    'react-dom': dom,
    'react-dom/client': client,
    'react-dom/server': server,
    'react-dom/server.browser': server,
    'react-dom/server.node': server,
    'react-dom/server.edge': server,
    'react-dom/static': stat,
    'react-dom/static.browser': stat,
    'react-dom/static.node': stat,
    'react-dom/static.edge': stat,
    'react-dom/test-utils': testUtils,
    'use-sync-external-store/shim': ses,
    'use-sync-external-store/shim/with-selector': ses,
    'use-sync-external-store/with-selector': ses,
  }
}
