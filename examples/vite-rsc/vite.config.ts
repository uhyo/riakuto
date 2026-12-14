import rsc from '@vitejs/plugin-rsc'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    rsc({
      entries: {
        rsc: './src/framework/entry.rsc.tsx',
        ssr: './src/framework/entry.ssr.tsx',
        client: './src/framework/entry.browser.tsx',
      },
    }),
  ],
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
  // Only because this example links riakuto from the repository (`file:../..`): with the link, Vite's development
  // server prebundles `react-dom/client` with a copy of riakuto in it but serves `react` from the link, and two copies
  // do not share their state. Listed here, they are prebundled together. Installed from npm, they are anyway.
  optimizeDeps: {
    include: ['riakuto/compat', 'riakuto/compat/jsx-runtime', 'riakuto/compat/dom', 'riakuto/compat/client'],
  },
  environments: {
    // The two servers bundle their dependencies, so that the aliases also apply to what those import
    // (react-server-dom-webpack and @vitejs/plugin-rsc's runtime).
    rsc: { resolve: { noExternal: true } },
    ssr: { resolve: { noExternal: true } },
  },
})
