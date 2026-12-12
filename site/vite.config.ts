import { defineConfig } from 'vite'

// SITE_BASE is the path the site is served under, such as /riakuto/ on GitHub Pages.
const base = process.env.SITE_BASE ?? '/'

export default defineConfig({
  base,
  oxc: { jsx: { runtime: 'automatic', importSource: 'riakuto' } },
  build: {
    outDir: 'out',
    manifest: true,
    rollupOptions: { input: { playground: 'src/entry-playground.tsx' } },
  },
  // The preview of the playground is a sandboxed iframe, whose origin is opaque: it loads the package from here.
  preview: { cors: true },
})
