// `browser()` of react-dom: content that is rendered in the browser only. The server leaves the
// nearest Suspense boundary to the client, tells `onBrowserBailout` instead of `onError`, and the
// client renders the content without reporting an error.
import { Suspense, use, type ReactNode } from 'react'
import { browser } from 'react-dom'
import { hydrateRoot } from 'react-dom/client'
import { renderToReadableStream, renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { act, mount } from './util'

const never = new Promise<never>(() => {})
/** What a stream sends once everything is ready, with what development builds of React add to a template left out. */
async function all(stream: Promise<ReadableStream<Uint8Array>>) {
  const s = await stream
  await (s as any).allReady
  return strip(await new Response(s).text())
}
const strip = (html: string) => html.replace(/<template( data-dgst="[^"]*")?[^>]*>/g, '<template$1>')

describe('browser()', () => {
  it('is nothing to use in the browser, and its reason is not asked for', async () => {
    const reason = vi.fn(() => 'browser only')
    const only = browser(reason)
    const Only = () => {
      use(only)
      return <b>client</b>
    }
    const { c } = await mount(
      <Suspense fallback="wait">
        <Only />
      </Suspense>,
    )
    expect(c.innerHTML).toBe('<b>client</b>')
    expect(reason).not.toHaveBeenCalled()
  })

  it('leaves the boundary to the client, which renders it without an error', async () => {
    const Only = () => {
      use(browser('browser only'))
      return <b>client</b>
    }
    const app = (
      <div>
        <Suspense fallback={<i>wait</i>}>
          <Only />
        </Suspense>
      </div>
    )
    const html = strip(renderToString(app))
    expect(html).toBe('<div><!--$!--><template data-dgst=""></template><i>wait</i><!--/$--></div>')
    expect(renderToStaticMarkup(app)).toBe('<div><i>wait</i></div>')
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = html
    const errors: unknown[] = []
    const root = await act(async () => hydrateRoot(c, app, { onRecoverableError: (e) => void errors.push(e) }))
    expect(c.innerHTML).toBe('<div><b>client</b></div>')
    expect(errors).toEqual([])
    await act(async () => root.unmount())
    c.remove()
  })

  it('tells onBrowserBailout, with the reason as the cause, and not onError', async () => {
    const error = new Error('why')
    const reason = vi.fn(() => error)
    const only = browser(reason)
    const Only = () => {
      use(only)
      return 'client'
    }
    const errors: unknown[] = []
    const bailouts: [Error, string][] = []
    const html = await all(
      renderToReadableStream(
        <>
          <Suspense fallback="a">
            <Only />
          </Suspense>
          <Suspense fallback="b">
            <Only />
          </Suspense>
        </>,
        { onError: (e) => void errors.push(e), onBrowserBailout: (e, info) => void bailouts.push([e as Error, info.componentStack ?? '']) },
      ),
    )
    expect(html).toBe('<!--$!--><template data-dgst=""></template>a<!--/$--><!--$!--><template data-dgst=""></template>b<!--/$-->')
    expect(errors).toEqual([])
    // The reason is asked for where it is used, each time.
    expect(reason).toHaveBeenCalledTimes(2)
    expect(bailouts.map(([e]) => [e.message, e.cause])).toEqual([
      ['Browser-only rendering was requested by `browser()`.', error],
      ['Browser-only rendering was requested by `browser()`.', error],
    ])
    expect(bailouts[0][0].stack).toContain('Only')
  })

  it('makes a cause of what is not a function, and of an initializer that throws', async () => {
    const causes: unknown[] = []
    const Use = ({ of }: { of: ReturnType<typeof browser> }) => (use(of), null)
    await all(
      renderToReadableStream(
        <>
          <Suspense>
            <Use of={browser()} />
          </Suspense>
          <Suspense>
            <Use of={browser('text')} />
          </Suspense>
          <Suspense>
            <Use
              of={browser(() => {
                throw Error('no')
              })}
            />
          </Suspense>
        </>,
        { onBrowserBailout: (e) => void causes.push('cause' in (e as Error) ? (e as Error).cause : 'none') },
      ),
    )
    expect(causes).toEqual(['none', 'text', 'The reason for browser-only rendering could not be determined because its initializer threw.'])
  })

  it('fails the shell outside of a Suspense boundary', async () => {
    const reason = new Error('why')
    const Only = (): ReactNode => (use(browser(() => reason)), null)
    const errors: unknown[] = []
    const bailouts: unknown[] = []
    const failed = await renderToReadableStream(
      <div>
        <Only />
      </div>,
      { onError: (e) => void errors.push(e), onBrowserBailout: (e) => void bailouts.push(e) },
    ).catch((e) => e)
    expect(failed).toBeInstanceOf(Error)
    expect(failed.message).toBe("The server render could not complete because client rendering was requested outside a Suspense boundary. See this error's cause for additional details.")
    expect(failed.cause).toBe(reason)
    expect(failed.stack.split('\n')[0]).toBe('Error: ' + failed.message)
    expect(errors).toEqual([failed])
    expect(bailouts).toEqual([])
  })

  it('is an error like any other when it is thrown instead of used', async () => {
    const reason = vi.fn(() => 'why')
    const only = browser(reason)
    const Throw = () => {
      throw only
    }
    const errors: unknown[] = []
    const bailouts: unknown[] = []
    const html = await all(
      renderToReadableStream(
        <Suspense fallback="f">
          <Throw />
        </Suspense>,
        { onError: (e) => void errors.push(e), onBrowserBailout: (e) => void bailouts.push(e) },
      ),
    )
    expect(html).toBe('<!--$!--><template></template>f<!--/$-->')
    expect(errors).toEqual([only])
    expect(bailouts).toEqual([])
    expect(reason).not.toHaveBeenCalled()
  })

  it('leaves to the client what waits when the render is aborted with it', async () => {
    const reason = { code: 'later' }
    const init = vi.fn(() => reason)
    const ctrl = new AbortController()
    const errors: unknown[] = []
    const bailouts: Error[] = []
    const Wait = (): ReactNode => use(never)
    const stream = await renderToReadableStream(
      <div>
        <Suspense fallback="a">
          <Wait />
        </Suspense>
        <Suspense fallback="b">
          <Wait />
          <Wait />
        </Suspense>
      </div>,
      { signal: ctrl.signal, onError: (e) => void errors.push(e), onBrowserBailout: (e) => void bailouts.push(e as Error) },
    )
    ctrl.abort(browser(init))
    await (stream as any).allReady
    expect(errors).toEqual([])
    expect(init).toHaveBeenCalledTimes(1)
    expect(bailouts).toHaveLength(2)
    expect(bailouts[1]).toBe(bailouts[0])
    expect(bailouts[0].message).toBe('Browser-only rendering was requested by `browser()`.')
    expect(bailouts[0].cause).toBe(reason)
  })

  it('fails the shell when the render is aborted with it before the shell is ready', async () => {
    const ctrl = new AbortController()
    const errors: unknown[] = []
    const bailouts: unknown[] = []
    const Wait = (): ReactNode => use(never)
    const shell = renderToReadableStream(
      <>
        <Suspense fallback="a">
          <Wait />
        </Suspense>
        <Wait />
        <Wait />
      </>,
      { signal: ctrl.signal, onError: (e) => void errors.push(e), onBrowserBailout: (e) => void bailouts.push(e) },
    ).catch((e) => e)
    await new Promise((r) => setTimeout(r))
    ctrl.abort(browser('server'))
    const failed = await shell
    expect(failed.message).toBe("The server render could not complete because client rendering was requested outside a Suspense boundary. See this error's cause for additional details.")
    expect(failed.cause).toBe('server')
    expect(errors).toHaveLength(2)
    expect(errors[0]).toBe(failed)
    expect((errors[1] as Error).cause).toBe('server')
    expect(bailouts).toHaveLength(1)
  })
})

describe('the digest that onError returns', () => {
  it.each([
    ['a digest', 'D1', 'D1'],
    ['an empty one', '', undefined],
  ])('is the digest of what the client reports, with %s', async (_, returned, reported) => {
    let client = false
    const Boom = () => {
      if (!client) throw Error('server')
      return <b>client</b>
    }
    const app = (
      <Suspense fallback="f">
        <Boom />
      </Suspense>
    )
    const html = await all(renderToReadableStream(app, { onError: () => returned }))
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = html
    client = true
    const errors: any[] = []
    const root = await act(async () => hydrateRoot(c, app, { onRecoverableError: (e) => void errors.push(e) }))
    expect(c.innerHTML).toBe('<b>client</b>')
    expect(errors).toHaveLength(1)
    expect(errors[0].digest).toBe(reported)
    await act(async () => root.unmount())
    c.remove()
  })
})
