/**
 * Whether this is a development build. What only such a build does (StrictMode, warnings) is behind
 * `DEV && process.env.NODE_ENV !== 'production'`, or behind `strict`, which is only set there, in
 * place of `DEV`. Both halves are needed. A bundler replaces `process.env.NODE_ENV`, so that in a
 * production build a minifier removes the code: that only happens where the expression itself is
 * written, not behind a constant (esbuild keeps what such a constant guards). And where nothing
 * replaces it, as in Node, `DEV` comes first because reading the environment there is slow.
 */
export let DEV = false
try {
  DEV = process.env.NODE_ENV !== 'production'
} catch {
  // Nothing replaced it and there is no `process`, as in a browser without a bundler.
}

// Taken when the module loads, as React's scheduler does, so that the fake timers that a test
// installs later do not get what is scheduled: they would drop it when the test goes back to real
// timers, and nothing would be rendered after that.
const g = globalThis
export const queueTask = g.queueMicrotask
export const setImmediateNative = g.setImmediate
export const setTimeoutNative = g.setTimeout
