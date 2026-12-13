// @vitest-environment node
// Options of the streaming renderers that a page rarely needs: the nonce for scripts and for style
// rules, given apart, and `onHeaders`, which is told of resources early enough for a `Link` header.
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const read = async (stream: Promise<ReadableStream>) => {
  const s = await stream
  await (s as any).allReady
  return (await new Response(s).text()).replace(' id="_R_"', '')
}

describe('nonce', () => {
  const page = (
    <html>
      <head />
      <body>
        <style href="a" precedence="p" nonce="S">
          {'.a{}'}
        </style>
        <style href="b" precedence="p" nonce="X">
          {'.b{}'}
        </style>
        x
      </body>
    </html>
  )

  it('gives the script nonce to the import map and the scripts, and the style nonce to the style rules', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const html = await read(
        renderToReadableStream(page, { nonce: { script: 'N', style: 'S' }, importMap: { imports: { a: '/a.js' } }, bootstrapModules: ['/m.js'] }),
      )
      expect(html).toBe(
        '<!DOCTYPE html><html><head><style nonce="S" data-precedence="p" data-href="a">.a{}</style>' +
          '<script type="importmap" nonce="N">{"imports":{"a":"/a.js"}}</script><link rel="modulepreload" fetchPriority="low" nonce="N" href="/m.js"/>' +
          '</head><body>x<script type="module" src="/m.js" nonce="N" async=""></script></body></html>',
      )
      // The rules of `b` are left out: their nonce is not the one of the render.
      expect(error.mock.calls.map((c) => c[0])).toEqual([expect.stringContaining('it will only include rules if the nonce matches the style nonce')])
    } finally {
      error.mockRestore()
    }
  })

  it('gives the style rules no nonce when only a nonce for scripts is given', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const html = await read(renderToReadableStream(page, { nonce: 'N' }))
      expect(html).toBe('<!DOCTYPE html><html><head><style data-precedence="p" data-href="a b">.a{}.b{}</style></head><body>x</body></html>')
      // Once for each of the two style elements.
      expect(error.mock.calls.map((c) => c[0])).toEqual(Array(2).fill(expect.stringContaining('if you also provide the same style nonce value as a render option')))
    } finally {
      error.mockRestore()
    }
  })
})
