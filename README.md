# riakuto

React, in a fraction of the size. riakuto runs applications and libraries written for React 19, with React's
concurrent rendering, from a package that a bundler cuts down to what the application uses.

**3.1× smaller than React** with everything included:

| min+gzip | React 19.3 | riakuto |
| --- | --- | --- |
| Everything included (every export of `react`, `react-dom` and `react-dom/client`) | 67.6 KiB | **21.5 KiB** |
| With tree shaking: minimal application (counter: only `createRoot`, `useState` and the JSX runtime) | 67.6 KiB | **11.0 KiB** |

- **Tree-shakeable.** riakuto is ES modules split by feature, so what an application doesn't use stays out of its
  bundle.
- **React's behaviour.** Transitions, Suspense, actions, `<Activity>`, `<ViewTransition>`, streaming server
  rendering, prerendering, hydration and Server Components do what they do in React. Where riakuto differs, it is on
  purpose, and listed.
- **Drop-in.** Alias `react` and `react-dom` to `riakuto/compat`, and the application and its libraries run on it.

## Documentation

The documentation is at [uhyo.github.io/riakuto](https://uhyo.github.io/riakuto/), with a playground, and in
[`docs/`](docs/):

- [Introduction and getting started](docs/README.md)
- [Bundle size and tree shaking](docs/bundle-size.md)
- [Differences from React](docs/differences.md)
- [Server rendering](docs/server-rendering.md)
- [Server Components](docs/server-components.md)
- [The core API](docs/core-api.md)
- [Development](docs/contributing.md)

## License

riakuto is released under the [MIT License](LICENSE). Copyright (c) 2026 uhyo.

### React

riakuto follows the API and behaviour of [React](https://github.com/facebook/react), by Meta Platforms, Inc. and
its contributors, under the MIT License. riakuto does not copy React's source code, apart from the types noted
below. Its code was written with AI that learned from code that includes React's source code.

### `@types/react`

The types of JSX attributes in `src/dom-types.ts` are derived from
[`@types/react`](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/react), under the following
license:

```text
MIT License

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE
```
