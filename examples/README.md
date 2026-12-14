# Examples

Applications that run on riakuto in place of React. Each one is a small, complete app that you can start and change.

| Example | What it shows |
| --- | --- |
| [`vite-rsc`](vite-rsc) | [Server Components](../docs/server-components.md) with [`@vitejs/plugin-rsc`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc) and Vite |

Every Server Components example shows the same page: a Server Component, a Client Component with state, a part
that streams in with `<Suspense>`, a Server Action, and `useActionState`. Both forms also work without JavaScript.

The examples use riakuto from this repository, not from npm, so build it first:

```sh
npm ci && npm run build   # at the root of the repository
cd examples/vite-rsc
npm install
npm run dev
```

CI builds each example, starts it, and tries it in Chromium with [`e2e.mjs`](e2e.mjs), with JavaScript and without:

```sh
npm run build && npm start               # in an example
node ../e2e.mjs http://localhost:4173/   # in another terminal; needs `npx playwright install chromium`
```
