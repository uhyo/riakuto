// react-server-dom-webpack has no types of its own: what the tests of React Server Components use of it.
declare module 'react-server-dom-webpack/server.edge' {
  export function renderToReadableStream(model: unknown, webpackMap?: unknown, options?: object): ReadableStream<Uint8Array>
  export function registerClientReference<T>(proxy: T, id: string, name: string): T
  export function registerServerReference<T>(fn: T, id: string, name: string | null): T
  export function decodeAction(body: FormData, serverManifest?: unknown): Promise<() => unknown> | null
  export function decodeFormState(result: unknown, body: FormData, serverManifest?: unknown): Promise<[unknown, string, string, number] | null>
  export function decodeReply(body: string | FormData, serverManifest?: unknown): Promise<unknown[]>
}
declare module 'react-server-dom-webpack/client.edge' {
  export function createFromReadableStream<T = unknown>(stream: ReadableStream, options?: object): Promise<T>
}
declare module 'react-server-dom-webpack/client.browser' {
  export function createFromReadableStream<T = unknown>(stream: ReadableStream, options?: object): Promise<T>
  export function encodeReply(value: unknown): Promise<string | FormData>
}
