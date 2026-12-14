import { defineConfig } from 'waku/config'

export default defineConfig({
  vite: {
    resolve: {
      // React's packages, replaced with riakuto in every environment (the browser, the server of the HTML and the
      // server of Server Components). In the last one, riakuto's own `react-server` entries are picked up.
      alias: [
        { find: /^react\/jsx-(dev-)?runtime$/, replacement: 'riakuto/compat/jsx-runtime' },
        { find: /^react-dom\/client$/, replacement: 'riakuto/compat/client' },
        { find: /^react-dom\/server(\.edge|\.node|\.browser)?$/, replacement: 'riakuto/compat/server' },
        { find: /^react-dom\/static(\.edge|\.node|\.browser)?$/, replacement: 'riakuto/compat/static' },
        { find: /^react-dom$/, replacement: 'riakuto/compat/dom' },
        { find: /^react$/, replacement: 'riakuto/compat' },
      ],
    },
    environments: {
      // Waku bundles the dependencies of its servers when it builds, but not on its development server: bundle them
      // there too, so that the aliases also apply to what they import.
      rsc: { resolve: { noExternal: true } },
      ssr: { resolve: { noExternal: true } },
    },
  },
})
