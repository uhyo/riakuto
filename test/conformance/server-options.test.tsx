// @vitest-environment node
// Options of the streaming renderers that a page rarely needs: the nonce for scripts and for style
// rules, given apart, and `onHeaders`, which is told of resources early enough for a `Link` header.
import { use } from 'react'
import { preconnect, prefetchDNS, preload } from 'react-dom'
import { renderToPipeableStream, renderToReadableStream } from 'react-dom/server'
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

describe('onHeaders', () => {
  const Page = () => {
    prefetchDNS('https://dns.example')
    preconnect('https://pre.example', { crossOrigin: 'use-credentials' })
    preload('/font.woff2', { as: 'font' })
    preload('/hero.png', { as: 'image', fetchPriority: 'high' })
    preload('/low.png', { as: 'image' })
    return (
      <div>
        <img src="/a;b.png" referrerPolicy="no-referrer" alt="" />
        <img srcSet="/s.png 1x" alt="" />
      </div>
    )
  }

  it('is told of the connections, the fonts and the images of a high priority, which the HTML then leaves out', async () => {
    let headers: Headers | undefined
    const html = await read(renderToReadableStream(<Page />, { onHeaders: (h) => void (headers = h) }))
    expect(headers).toBeInstanceOf(Headers)
    expect(headers!.get('link')).toBe(
      '<https://dns.example>; rel=dns-prefetch, <https://pre.example>; rel=preconnect; crossorigin="use-credentials", ' +
        '</font.woff2>; rel=preload; as="font"; crossorigin="", </hero.png>; rel=preload; as="image"; fetchpriority="high", ' +
        '</a;b.png>; rel=preload; as="image"; referrerpolicy="no-referrer"',
    )
    expect(html).toBe(
      '<link rel="preload" as="image" imageSrcSet="/s.png 1x"/><link rel="preload" href="/low.png" as="image"/>' +
        '<div><img src="/a;b.png" referrerPolicy="no-referrer" alt=""/><img srcSet="/s.png 1x" alt=""/></div>',
    )
  })

  it('stops when the header would get longer than maxHeadersLength', async () => {
    let headers: Headers | undefined
    const html = await read(renderToReadableStream(<Page />, { onHeaders: (h) => void (headers = h), maxHeadersLength: 60 }))
    expect(headers!.get('link')).toBe('<https://dns.example>; rel=dns-prefetch')
    expect(html).toContain('<link rel="preconnect" href="https://pre.example" crossorigin="use-credentials"/>')
  })

  it('preloads the stylesheets in the header when the shell is not ready', async () => {
    let headers: Headers | undefined
    const never = new Promise<never>(() => {})
    const Wait = () => use(never)
    const ctrl = new AbortController()
    const stream = renderToReadableStream(
      <>
        <link rel="stylesheet" href="/s.css" precedence="p" media="print" />
        <Wait />
      </>,
      { onHeaders: (h) => void (headers = h), signal: ctrl.signal, onError: () => {} },
    )
    await new Promise((r) => setTimeout(r, 10))
    expect(headers!.get('link')).toBe('</s.css>; rel=preload; as="style"; media="print"')
    ctrl.abort()
    await stream.catch(() => {})
  })

  it('reports an error that it throws, and goes on', async () => {
    const errors: unknown[] = []
    const html = await read(
      renderToReadableStream(<Page />, {
        onHeaders: () => {
          throw Error('bad')
        },
        onError: (e) => void errors.push((e as Error).message),
      }),
    )
    expect(errors).toEqual(['bad'])
    expect(html).toContain('<div>')
  })

  it('is told with an object by renderToPipeableStream', async () => {
    const got = await new Promise((res) => {
      renderToPipeableStream(<Page />, { onHeaders: res, maxHeadersLength: 60 })
    })
    expect(got).toEqual({ Link: '<https://dns.example>; rel=dns-prefetch' })
  })
})
