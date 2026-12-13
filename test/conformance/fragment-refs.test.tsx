// A `ref` on a <Fragment>: the FragmentInstance, which acts on the elements of the Fragment.
import { Activity, Fragment, createRef, useState, type FragmentInstance } from 'react'
import { createPortal } from 'react-dom'
import { describe, expect, it } from 'vitest'
import { act, mount } from './util'

// @types/react 19.3 leaves compareDocumentPosition out of FragmentInstance, though React has it.
const pos_ = (i: FragmentInstance, n: Node): number =>
  (i as FragmentInstance & { compareDocumentPosition(n: Node): number }).compareDocumentPosition(n)

const clickOn = (el: Element | null) => el!.dispatchEvent(new MouseEvent('click', { bubbles: true }))

describe('Fragment refs', () => {
  it('attaches the instance before the refs of what is in it, and detaches it the same way', async () => {
    const log: string[] = []
    const App = ({ n }: { n: number }) => (
      <Fragment
        ref={(i) => {
          log.push(`fragment ${n} ${i ? 'instance' : 'null'}`)
          return () => void log.push(`fragment cleanup ${n}`)
        }}>
        <div
          ref={() => {
            log.push(`div ${n}`)
            return () => void log.push(`div cleanup ${n}`)
          }}
        />
      </Fragment>
    )
    const { render } = await mount(<App n={0} />)
    await render(<App n={1} />)
    await render(null)
    expect(log).toEqual(['fragment 0 instance', 'div 0', 'fragment cleanup 0', 'div cleanup 0', 'fragment 1 instance', 'div 1', 'fragment cleanup 1', 'div cleanup 1'])
  })

  it('adds listeners to its elements, also those that come later or are in a portal, and not to hidden ones', async () => {
    const ref = createRef<FragmentInstance>()
    const other = document.createElement('div')
    document.body.append(other)
    const App = ({ b, hide }: { b?: boolean; hide?: boolean }) => (
      <Fragment ref={ref}>
        <div id="a">
          <span id="inner" />
        </div>
        {b && <div id="b" />}
        {createPortal(<p id="p" />, other)}
        <Activity mode={hide ? 'hidden' : 'visible'}>
          <div id="h" />
        </Activity>
      </Fragment>
    )
    const { c, render } = await mount(<App />)
    const seen: string[] = []
    const listener = (e: Event) => seen.push((e.currentTarget as Element).id)
    ref.current!.addEventListener('click', listener)
    await render(<App b />)
    for (const id of ['a', 'inner', 'b', 'h']) clickOn(c.querySelector('#' + id))
    clickOn(other.querySelector('#p'))
    expect(seen).toEqual(['a', 'a', 'b', 'h', 'p'])

    seen.length = 0
    await render(<App b hide />)
    clickOn(c.querySelector('#h'))
    await render(<App b />)
    clickOn(c.querySelector('#h'))
    expect(seen).toEqual(['h'])

    seen.length = 0
    ref.current!.removeEventListener('click', listener)
    clickOn(c.querySelector('#a'))
    expect(seen).toEqual([])
    other.remove()
  })

  it('calls a once listener once, and takes a listener away when its signal aborts', async () => {
    const ref = createRef<FragmentInstance>()
    const { c } = await mount(
      <Fragment ref={ref}>
        <div id="a" />
        <div id="b" />
      </Fragment>,
    )
    let once = 0
    let signalled = 0
    const controller = new AbortController()
    ref.current!.addEventListener('click', () => once++, { once: true })
    ref.current!.addEventListener('click', () => signalled++, { signal: controller.signal })
    clickOn(c.querySelector('#a'))
    clickOn(c.querySelector('#b'))
    controller.abort()
    clickOn(c.querySelector('#a'))
    expect([once, signalled]).toEqual([1, 2])
  })

  it('dispatches an event as if it came from where the Fragment is', async () => {
    const ref = createRef<FragmentInstance>()
    const seen: unknown[] = []
    await mount(
      <div id="parent" onClick={(e) => seen.push(['parent', (e.target as Element).id])}>
        <Fragment ref={ref} />
      </div>,
    )
    ref.current!.addEventListener('click', (e) => seen.push(['fragment', (e.target as Node).nodeType]))
    ref.current!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    ref.current!.dispatchEvent(new MouseEvent('click', { bubbles: false }))
    expect(seen).toEqual([
      ['fragment', 3],
      ['parent', 'parent'],
      ['fragment', 3],
    ])
  })

  it('focuses the first or the last element that takes focus, and blurs what is focused in it', async () => {
    const ref = createRef<FragmentInstance>()
    const { c } = await mount(
      <>
        <button id="outside" />
        <Fragment ref={ref}>
          <div>
            text
            <button id="first" />
          </div>
          <span />
          <button id="last" />
        </Fragment>
      </>,
    )
    await act(async () => ref.current!.focus())
    expect(document.activeElement!.id).toBe('first')
    await act(async () => ref.current!.focusLast())
    expect(document.activeElement!.id).toBe('last')
    await act(async () => ref.current!.blur())
    expect(document.activeElement).toBe(document.body)
    ;(c.querySelector('#outside') as HTMLElement).focus()
    await act(async () => ref.current!.blur())
    expect(document.activeElement!.id).toBe('outside')
  })

  it('observes its elements with an observer, also those that come later, and gives each element its fragments', async () => {
    const ref = createRef<FragmentInstance>()
    const outer = createRef<FragmentInstance>()
    const observed = new Set<Element>()
    const observer = {
      observe: (el: Element) => observed.add(el),
      unobserve: (el: Element) => observed.delete(el),
      disconnect() {},
    } as unknown as ResizeObserver
    const App = ({ b }: { b?: boolean }) => (
      <Fragment ref={outer}>
        <Fragment ref={ref}>
          <div id="a" />
          {b && <div id="b" />}
        </Fragment>
        <div id="c" />
      </Fragment>
    )
    const { c, render } = await mount(<App />)
    ref.current!.observeUsing(observer)
    await render(<App b />)
    const ids = () => [...observed].map((el) => el.id).sort()
    expect(ids()).toEqual(['a', 'b'])
    await render(<App />)
    expect(ids()).toEqual(['a'])
    ref.current!.unobserveUsing(observer)
    expect(ids()).toEqual([])

    const handles = (id: string) => (c.querySelector('#' + id) as any).reactFragments as Set<FragmentInstance>
    expect([...handles('a')]).toEqual([outer.current, ref.current])
    expect(handles('c').has(ref.current!)).toBe(false)
  })

  it('compares its place in the document with other nodes', async () => {
    const ref = createRef<FragmentInstance>()
    const { c } = await mount(
      <div id="parent">
        <p id="before" />
        <Fragment ref={ref}>
          <div id="a">
            <span id="in" />
          </div>
          <div id="b" />
        </Fragment>
        <p id="after" />
      </div>,
    )
    const pos = (id: string) => pos_(ref.current!, c.querySelector('#' + id)!)
    expect(pos('before')).toBe(Node.DOCUMENT_POSITION_PRECEDING)
    expect(pos('after')).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(pos('in')).toBe(Node.DOCUMENT_POSITION_CONTAINED_BY)
    expect(pos('a')).toBe(Node.DOCUMENT_POSITION_CONTAINED_BY)
    expect(pos('parent')).toBe(Node.DOCUMENT_POSITION_CONTAINS | Node.DOCUMENT_POSITION_PRECEDING)
  })

  it('is of no document once it is unmounted', async () => {
    const ref = createRef<FragmentInstance>()
    let set!: (b: boolean) => void
    const App = () => {
      const [on, setOn] = useState(true)
      set = setOn
      return (
        <div>
          {on && (
            <div>
              <Fragment ref={ref}>
                <span id="gone" />
              </Fragment>
            </div>
          )}
        </div>
      )
    }
    await mount(<App />)
    const i = ref.current!
    expect(i.getRootNode()).toBe(document)
    expect(i.getClientRects()).toHaveLength(document.getElementById('gone')!.getClientRects().length)
    await act(async () => set(false))
    expect(ref.current).toBe(null)
    expect(i.getRootNode()).toBe(i)
    expect(pos_(i, document.body)).toBe(Node.DOCUMENT_POSITION_DISCONNECTED)
  })
})
