# Examples

Applications that run on riakuto in place of React. Each one is a small, complete app that you can start and change.

| Example | What it shows |
| --- | --- |
| [`vite-rsc`](vite-rsc) | [Server Components](../docs/server-components.md) with [`@vitejs/plugin-rsc`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc) and Vite |
| [`waku`](waku) | Server Components with [Waku](https://waku.gg/) |
| [`react-router`](react-router) | Server Components with [React Router](https://reactrouter.com/)'s RSC Framework Mode |

Every Server Components example shows the same page: a Server Component, a Client Component with state, a part
that streams in with `<Suspense>`, a Server Action, and `useActionState`. Both forms also work without JavaScript.

Each example uses riakuto from npm and runs on its own:

```sh
cd examples/vite-rsc
npm install
npm run dev
```

To try a change to riakuto in an example, pack the repository and install the package in its place:

```sh
npm ci && npm pack --pack-destination examples   # at the root of the repository
cd examples/vite-rsc
npm install --no-save ../riakuto-*.tgz
```

CI builds each example, starts it, and tries it in Chromium with [`e2e.mjs`](e2e.mjs), with JavaScript and without:

```sh
npm run build && npm start               # in an example
node ../e2e.mjs http://localhost:4173/   # in another terminal, with the address that it serves
                                         # (vite-rsc 4173, waku 8080, react-router 3000);
                                         # needs `npx playwright install chromium`
```
