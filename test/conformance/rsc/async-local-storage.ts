// What the server of the tests runs with (rsc.test.tsx): the `AsyncLocalStorage` that the edge
// build of react-server-dom-webpack looks for, which the runtimes of the edge have and Node does
// not have as a global. With it, a Server Component can preload after it has awaited.
export { AsyncLocalStorage } from 'node:async_hooks'
