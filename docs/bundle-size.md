# Bundle size and tree shaking

An application pays for what it imports. React is the same 67.6 KiB min+gzip whatever an application uses of it;
riakuto starts at 11.2 KiB for a minimal application (a counter that uses only `createRoot`, `useState` and the JSX
runtime), and each feature adds its own code when the application uses it:

| A minimal application (counter), and | min+gzip |
| --- | --- |
| nothing else | 11.2 KiB |
| Suspense and `use` | 11.3 KiB |
| `createPortal` | 11.5 KiB |
| a class component | 12.8 KiB |
| `hydrateRoot` | 13.0 KiB |
| `<ViewTransition>` | 13.1 KiB |
| a `ref` on a `<Fragment>` | 13.3 KiB |
| everything in `riakuto/compat` | 21.9 KiB |
| everything in `riakuto/compat/renderers` and `riakuto/compat/its-fine`, for a library's own renderer ([React Three Fiber](README.md#libraries-that-bring-a-renderer-of-their-own)) | 23.8 KiB |

What keeps it that way:

- **What only some applications use is a module of its own**, which the bundle has when the application imports
  it: `hydrateRoot`, `<ViewTransition>`, `Fragment` (for its `ref`), what `createPortal` needs of the events, what
  `useFormStatus` needs of a form, and the code of `lazy` and `memo`.
- **Class components** are rendered by code that compat installs when `Component` or `PureComponent` is imported,
  by the application or by a library. An application whose components are all functions is without it.
- **No development code in production.** Warnings, component stacks and what `<StrictMode>` does are behind
  `process.env.NODE_ENV !== 'production'`, which the bundler replaces, so a minifier removes them. `npm run
  size:check` fails if a byte of them is in a production bundle. Where nothing replaces the expression and there is
  no `process` (a browser without a bundler), the build is a production build.
- **The package has no side effects** for a bundler to keep, except three modules of compat that set something up
  when they are loaded: the event extras, `riakuto/compat/external-classes`, and `riakuto/compat/renderers`
  (`"sideEffects"` in `package.json`).
- **What only a library's own renderer needs** (React's internals, and hooks that serve that renderer's components
  too) is in `riakuto/compat/renderers`, which only such an application aliases `react` to: `riakuto/compat` has
  none of it.
- **Each size has a budget** that CI checks, so a change that makes an application pay for what it does not use
  fails.

To keep a bundle small:

- **Write `<>...</>` for a Fragment without a `key` or a `ref`.** `Fragment` imported by name brings what a `ref` on
  it needs (2.2 KiB), since a bundler cannot tell that no `ref` is given.
- **Use named imports** like `import { useState } from 'react'`, and the automatic JSX runtime. A default import
  (`import React from 'react'`) can keep the whole namespace in the bundle.
- **A class that bypasses the alias**, for example because a dependency bundles its own React, is not seen by
  compat. First try to make it use the same alias as the application. Otherwise, install the class renderer
  explicitly, by importing this module once before rendering (including in the server's entry point, if there is
  one):

```ts
import 'riakuto/compat/external-classes'
```

This recognizes classes marked with `isReactComponent`. Classes that use the updater of another copy of React may
still fail to apply `setState` or `forceUpdate`. A class that gets neither makes a development build throw an error
that names the class and this module.
