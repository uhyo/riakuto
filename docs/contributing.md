# Development

```sh
npm install
npm test            # all three test projects (see below)
npm run typecheck   # also runs the type tests (see below)
npm run build       # emits dist/
npm run size:check  # builds dist/ and checks gzip budgets
npm run smoke       # bundles an app against dist/ with react aliased to riakuto/compat
npm run test:dist   # builds dist/, loads it in Node and runs the compat suites on it
npm run test:browser  # real clicks, typing and a streamed page in Chromium (once: npx playwright install chromium)
```

## Documentation site

`site/` is the documentation site and its playground, built with riakuto itself. Its pages are the files of
`docs/`, one file to a page (`site/scripts/pages.mjs` lists them, in the order of the sidebar, and the build fails
on a file that no page lists), rendered to HTML by riakuto's `renderToString` at build time. A heading of a file is
one level lower on the site, under the page's own title, and a link to another file of `docs/` goes to its page. The playground's
editor is a riakuto app that hydrates the page; it compiles the program in the browser with
[Sucrase](https://github.com/alangpierce/sucrase) and runs it in a sandboxed iframe that loads `dist/` as it is,
through an import map (`react` and `react-dom` go to `riakuto/compat`). The chart of sizes on the first page,
which takes the place of the table at the top of `docs/README.md`, and the picture that a link to the site is shown
with (`og.png`, drawn by [resvg](https://github.com/thx/resvg-js)) are measured when the site is built, with the
programs of `scripts/bundles.mjs` that `npm run size` measures too.

```sh
cd site
npm ci
npm run build     # builds dist/, then the site into site/out (SITE_BASE=/riakuto/ for a project page)
npm run preview   # serves site/out
npm test          # checks the links, then the playground in Chromium (SKIP_BROWSER=1 for the links only)
```

`.github/workflows/pages.yml` builds it with `SITE_BASE=/riakuto/` on every push to `master` and publishes it to
GitHub Pages, at <https://uhyo.github.io/riakuto/>.

## Bundle size

`npm run size` builds the package and measures production ESM bundles with esbuild. Alongside the full
entry points it measures a counter using named imports, both through the core API and through compat.
The server counter has a looser budget to catch accidental inclusion of the client renderer.
Last, with no budget, it measures React itself and what each feature adds to the compat counter: these are
the numbers that [Bundle size and tree shaking](bundle-size.md#bundle-size-and-tree-shaking), the top of `docs/README.md` and the README of the repository quote,
so update them there when they move.

An application pays for what it imports. What only some applications use is kept out of the modules that
every application loads, and the counter has a budget so that it stays there:

- `hydrateRoot` and `<ViewTransition>` are modules of their own (`src/hydrate.ts`, `src/transition.ts`).
- What a portal needs of the events (`src/portal.ts`) comes with `createPortal`, and what keeps the status of a
  form (`src/form.ts`) with `useFormStatus`. Each tells the reconciler and the DOM host that it is there when it
  is first called, through `S` in `src/dom.ts`.
- `lazy` and `memo` put the code that reads a lazy component, and that compares the props of a memo component,
  on what they return (`src/element.ts`). The reconciler calls it there and has none of its own.

Development code is behind `DEV && process.env.NODE_ENV !== 'production'`, with `DEV` a copy of the flag that
each module makes for itself (`const DEV = DEV_`, see `src/env.ts`): a bundler removes all of such a guard only
when the flag is a variable of the module that has the guard.

After tsc, the package build runs `scripts/mangle.mjs`, which does to `dist/` what a bundler cannot do for an
application that imports it. All of it is for the size of a bundle after gzip:

- It shortens the private fields marked with a trailing underscore: those of a fiber, of a root, and of the
  `Hydration` interface. Each kind of object has its own short names, which are checked not to collide within the
  kind. Keep the mapping consistent across all modules that read them. Public properties and application code are
  outside this transformation.
- It gives a letter to each name of what `S` (`src/dom.ts`) has, which no module outside of the package can name.
- It writes the functions that a module declares as arrow functions (`const f = () => {}`), unless the function could
  tell: one with `this` or `arguments`, a generator, or one that is used with `new`.
- It puts in another order what may be in any order (`scripts/order.mjs`): the top-level declarations of a module that
  do nothing when the module is evaluated, the alternatives of a regular expression that is only ever tested, the
  methods of a class, and the members of an object that only has private fields. gzip writes what it has seen before
  as a reference to it, and a near reference costs less than a far one, so the same code is smaller in one order than
  in another.

Which letter a field has and which order a module has is in `scripts/order.json`. Nobody writes that file:
`npm run order` (`scripts/order-search.mjs`) looks for the letters and the orders that make the bundles with a budget
smallest, and writes it. The file is a wish, not a description. A field that it does not have gets a letter that is
free, a declaration that it does not have stays near its place, an order is only given to what still has the same
parts, and a statement is never put before something that it needs. So a change to `src/` needs no change to it, and
`test/build.test.tsx` checks that no wish, whatever it says, changes what a module does. But the best order for a
module moves when its code does: after a change that leaves a budget a few bytes short, run `npm run order` and commit
the file with the change. It goes on from the file as it is, for 6 minutes (`-- --minutes 30` gives it longer).

`npm run test:dist` runs the compat suites on the built package, so a field that the mapping misses or makes collide,
or an order that should not have been possible, shows up there.

`dist/` is plain ES modules that Node loads as they are, with no bundler. For that, relative imports in `src/`
name the file they import with a `.js` extension (`from './core.js'`), which TypeScript and Vite resolve to the
`.ts` file and leave as written in `dist/`. `npm run test:dist` first checks this: `scripts/node.mjs` imports every
entry of `exports` in Node and renders with the server entries, and `test/types/node` is checked with
`"module": "nodenext"`, as an application that Node resolves sees the declarations.

## Benchmarks

`bench/keyed/riakuto` is an entry for [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
in that project's layout: the keyed table app, written against riakuto's own API, and the same program as its
`react-hooks` entry. `npm run bench` builds it three times, on riakuto, on riakuto/compat and on React, and runs
the benchmark's operations on each in Chromium (creating, replacing, updating, selecting, swapping, removing,
appending and clearing rows), with the benchmark's warm-up clicks before each one. An operation is timed from
the click until the DOM shows its result and the page has been laid out; painting is left out, so the times are
lower than the benchmark's own. The median of `BENCH_RUNS` runs (10 by default) is printed for each, with
riakuto's time divided by React's. CI runs it and puts the table in the run's summary.

`npm run bench:check`, which CI runs, also fails when riakuto's time for an operation is more than React's times
1.3 times the ratio in `bench/baseline.json`, plus 1 ms for operations that take only a few. Comparing with React
measured in the same run keeps the check from depending on how fast the machine is. The baseline comes from CI;
change it in the same change that moves it.

## Tests

`npm test` runs four Vitest projects:

- **unit** (`test/*.test.tsx`): tests of riakuto's own API.
- **react** and **compat** (`test/conformance`, `test/ecosystem`): the same files, written against the React API,
  run once on real React and once with `react` aliased to `riakuto/compat`. The React run proves that a test
  describes React's actual behaviour; the compat run proves riakuto matches it. `npm run test:compat` and
  `npm run test:react` run one side only.
- **compat-renderers** (the same files, and `test/renderers`): with `react` aliased to `riakuto/compat/renderers`,
  for libraries that bring a renderer of their own. `test/renderers` runs on React too.
  `test/conformance/compiler.test.tsx` is compiled by React Compiler before it runs, so that its components
  memoize as compiled code does.

`npm run test:browser` runs `test/browser/app.tsx` in Chromium, again on both React and riakuto/compat, for what
jsdom cannot show: a browser runs microtasks between the listeners of one event (which is what update batching has
to get right), it moves the caret when a value is written, and it has view transitions, which a `<ViewTransition>`
has to start and to leave no trace of. It then streams `test/fixtures/stream-page.tsx` to
Chromium over HTTP, one Suspense boundary at a time, and checks the document in between and at the end, where it
must be the one that the browser builds from the same page sent complete. Last, the page gets a script that
hydrates it, while it is streaming and after it has loaded: the client has to take over every node, and build none.

`npm run test:fuzz` runs the differential fuzzer of `test/fuzz`, outside `npm test`. It loads React and
riakuto/compat side by side, generates random trees of elements with [fast-check](https://fast-check.dev/) (keyed
lists that move, insert and remove items, components that change type, props and styles that change, effects,
lifecycles, context, `memo`, form controls, state and class state, transitions and deferred values, an external
store, Suspense with `use`, error boundaries, portals and `<Activity>`) and renders each one step after step on
both: on its own, in transitions, in a `<StrictMode>`, and hydrated from the server's HTML. The DOM after each step
(and after what suspended has its data), with the identity of every node, the order of effects, refs and
lifecycles, the click, change and focus handlers that run, and for server rendering the HTML and what hydration
does with it must be the same. A difference is shrunk to a small program, printed as JSX. Differences that are
already known are listed in `test/fuzz/known.ts`, and are not generated or compared unless `FUZZ_KNOWN=1`;
`FUZZ_RUNS`, `FUZZ_SEED`, `FUZZ_STEPS` and `FUZZ_DEPTH` tune a run, and `FUZZ_DIST=1` fuzzes the package as built in
`dist/` (run `npm run build` first).

`npm run test:react-suite` runs React's own tests on riakuto/compat, outside `npm test` and CI. It fetches the
`__tests__` folders of `react`, `react-dom`, `react-reconciler` and `use-sync-external-store` at the tag of the
installed React into `.react-tests/` (git-ignored: React's code is not copied into this repository), runs them once
on React and once with `react` and `react-dom` aliased to riakuto/compat, and compares only the tests that pass on
React. `test/react-suite` stands in for React's Jest setup: `internal-test-utils` is built on `act`, the mock
Scheduler only keeps a log, and `gate()` reads React's feature flags as a stable build. Differences in the order or
the number of renders and in console warnings are counted apart, since React does not promise them. Tests that
never finish on riakuto are listed in `test/react-suite/hangs.ts`. The report goes to
`.react-tests-results/report.md`; `-- <filter>` runs only the files that match, and `--compare` compares the last
run again.

Types are tested by `npm run typecheck`, in `test/types`:

- `api.tsx`, `jsx.tsx`, `custom-elements.tsx`: assertions about riakuto's own types, with `@ts-expect-error` for
  what must not compile.
- `react-parity.ts`: riakuto's JSX tables against the installed `@types/react`. Same elements, and every prop React
  accepts is accepted by riakuto unless the file lists it as deliberately unsupported.
- `portable/app.tsx`: an application written against `@types/react`, checked once as is and once with `react`
  resolved to riakuto. Like the conformance suite, the first run proves the file is valid React and the second that
  riakuto accepts it unchanged.

When riakuto knowingly differs, write the test with `knownGap(...)` from `test/conformance/util.tsx`: it must pass
on React and fail on riakuto, so closing the gap turns the suite red until the marker is removed.

Source layout: `src/core.ts` (reconciler, scheduler, hooks), `src/dom.ts` (DOM props and events),
`src/element.ts` (elements and component wrappers), `src/portal.ts` (`createPortal`, and the events of a portal), `src/form.ts` (`useFormStatus`; the action of a form is run by the reconciler), `src/resource.ts` (`preload` and the like; what goes into the head is in `src/dom.ts`), `src/server.ts` (`renderToString`, `renderToStaticMarkup`, `renderToReadableStream`), `src/hydrate.ts` (`hydrateRoot`: the reconciler
asks it for the nodes of the server's markup, through the `Hydration` interface in `src/core.ts`), `src/transition.ts`
(`<ViewTransition>`: it is given the commits that are not urgent, and makes them in a view transition), `src/types.ts` (public types of the
core API), `src/dom-types.ts` (JSX elements, attributes and events), `src/compat/` (the React aliases
and the class component shim).

## Releasing

`.github/workflows/release.yml` publishes to npm when a tag `v<version>` is pushed. It checks that the tag,
`package.json` and `CHANGELOG.md` agree (`scripts/release-check.mjs`), runs the checks that CI runs, publishes (a
version like `0.1.0-beta.1` goes to npm's `next` tag) and makes a GitHub release with the version's changelog
section. It publishes by npm's trusted publishing, with provenance, so no npm token is kept. If npm already has the
version, it skips publishing and still makes the GitHub release.

To release a version:

1. Rename the `## Unreleased` section of `CHANGELOG.md` to the version and its date (`## 0.2.0 - 2027-02-01`)
   and commit it.
2. Run `npm version 0.2.0`, which commits the version and tags it `v0.2.0`, then push the commit and the tag
   (`git push --follow-tags`).

The first version is published by hand, because npm can only set up trusted publishing for a package that it
already has:

1. Rename `## Unreleased` and commit it as above, and run `npm version 0.1.0`, but don't push yet.
2. Run `node scripts/release-check.mjs v0.1.0` and the checks (`npm run typecheck && npm test && npm run size:check
   && npm run test:dist`), then `npm publish` (signed in to npm; `prepack` builds `dist/`). A version published from
   a computer has no provenance.
3. Push the commit and the tag (`git push --follow-tags`). The workflow runs the checks, sees that npm has the
   version and makes the GitHub release.

Then set up trusted publishing for the next version. On npmjs.com, under the package's Settings, Trusted
publishing, add GitHub Actions with the user `uhyo`, the repository `riakuto`, the workflow `release.yml` and the
environment `npm`, and allow `npm publish`; a new setting allows only `npm stage publish` unless that is chosen. A
new setting expires if it hasn't published within 2 days, so add it when the next version is ready to tag. Once
the workflow has published, "Require two-factor authentication and disallow tokens" under Settings, Publishing
access turns off publishing with tokens; trusted publishing keeps working.
