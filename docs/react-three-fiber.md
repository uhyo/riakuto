# React Three Fiber

[React Three Fiber](https://r3f.docs.pmnd.rs/) renders its part of the page with React's react-reconciler, which it
brings with it, inside riakuto's root. That renderer uses React's internals, which `riakuto/compat` leaves out so that
other applications don't pay for them. Where a library brings such a renderer, alias `react` to
`riakuto/compat/renderers` instead: it is `riakuto/compat` with those internals, and its hooks serve the components
of that renderer too, as React's do. To carry the contexts, `<StrictMode>` and `<Activity>` above `<Canvas>` into its
tree, React Three Fiber reads React's fibers with [its-fine](https://github.com/pmndrs/its-fine): alias `its-fine`
to `riakuto/compat/its-fine`, which does the same with riakuto's.

```ts
{ find: /^react$/, replacement: 'riakuto/compat/renderers' },
{ find: /^its-fine$/, replacement: 'riakuto/compat/its-fine' },
```

The other aliases are those of every application (see [Getting started](README.md#getting-started)). With `riakuto/compat` alone,
development says so in the console as such a library is loaded. Without the `its-fine` alias the rest works, but a
context provided above `<Canvas>` is not seen below it, nor are `<StrictMode>` and `<Activity>`.

CI runs all of the tests of `riakuto/compat` on `riakuto/compat/renderers` too, runs its own tests with React Three Fiber on
both riakuto and React, checks that `riakuto/compat/its-fine` exports what its-fine does, and once a week runs the
tests of React Three Fiber against the latest versions of both.

## Bundle size

An application that uses React Three Fiber pays more than for riakuto alone, in two ways:

- **What riakuto adds for it.** Everything in `riakuto/compat/renderers` and `riakuto/compat/its-fine` is 23.8 KiB
  (min+gzip), against 21.9 KiB for everything in `riakuto/compat`: about 1.9 KiB more, for React's internals and the
  hooks that serve the other renderer's components. CI checks this size against a budget, as it does the others.
- **The renderer that React Three Fiber brings.** Its own copy of react-reconciler is in the bundle on React too, so
  riakuto does not save it: the page has riakuto for its DOM and React's reconciler for the scene. (On React, the page
  has react-dom for its DOM and the same reconciler for the scene.)

Most of such a page is three.js and React Three Fiber. A page with one `<Canvas>` and a box that changes color when
it is clicked is 312.3 KiB (min+gzip) on React and 266.4 KiB on riakuto, with React Three Fiber 9.8.2 and three.js
0.187.0 (measured with esbuild, as the other sizes are; CI does not check these two).

## Differences from React

`act` does for React Three Fiber's renderer what React's does: what that renderer schedules inside `act` (rendering
the scene, its effects, a state update of one of its components) is done when `act` returns, so a test needs no more
waiting than on React. Otherwise React Three Fiber works as on React, with these differences:

- **The fibers that `riakuto/compat/its-fine` gives** for the components of the page are riakuto's, shown with the
  fields of React's that its-fine's own functions read: `return`, `child`, `sibling`, `alternate`, `type`,
  `elementType`, `key`, `memoizedProps` and `stateNode` (the DOM node of an element, `{ containerInfo }` for a root
  or a portal). Code that reads other fields of React's fibers through `useFiber` gets `undefined` for them.
- **Warnings and errors of `act` are riakuto's.** React warns that an update "was not wrapped in act(...)" for a
  component of the page too, such as `<Canvas>` when it measures itself on a timer; riakuto does not, as with any
  component of a riakuto root. (The renderer of React Three Fiber still warns for its own components, as on React.)
  An error that nothing catches is reported, as riakuto's `act` always does, where React's `act` throws it.
