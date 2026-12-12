// <ViewTransition>: a commit that is not urgent is animated with a view transition of the browser.
// jsdom has no view transitions, so `document.startViewTransition` is a stand-in here that says
// what it was called with and what the elements were named at each step.
import { Activity, Component, Suspense, ViewTransition, addTransitionType, startTransition, use, useState, type ReactNode, type ViewTransitionInstance } from 'react'
import { flushSync } from 'react-dom'
import { renderToString } from 'react-dom/server'
import { format } from './format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, deferred, mount, quiet } from './util'

const doc: any = document
const html = document.documentElement
const style = (el: Element | null): any => (el as HTMLElement).style
const nameOf = (el: Element | null): string => style(el).viewTransitionName ?? ''
const classOf = (el: Element | null): string => style(el).viewTransitionClass ?? ''

interface Started {
  types: string[] | null
  /** Makes the commit, as the browser does when it has its picture of the page. */
  update: () => Promise<void>
  /** The animations end. */
  finish: () => void
  skipped: boolean
}
let started: Started[]
/** The pictures that were hidden, by the name of their pseudo-element. */
let hiddenPictures: string[]
/** The transitions call their update themselves, right away; otherwise the test does. */
let auto: boolean
/** Called when a transition starts and when its update is done. */
let observe: (step: 'start' | 'updated') => void
let restoreConsole: (() => void) | undefined

beforeEach(() => {
  started = []
  hiddenPictures = []
  auto = true
  observe = () => {}
  ;(globalThis as any).CSS ??= { escape: (s: string) => s }
  doc.fonts ??= { status: 'loaded', ready: Promise.resolve() }
  html.animate = ((_keyframes: any, options: any) => {
    hiddenPictures.push(options.pseudoElement)
    return { cancel() {} }
  }) as any
  html.getAnimations = (() => []) as any
  doc.startViewTransition = (options: any) => {
    const done = deferred()
    const finished = deferred()
    let called = false
    const t: Started = {
      types: options.types ?? null,
      skipped: false,
      update: async () => {
        if (!called) {
          called = true
          await options.update()
          observe('updated')
          done.resolve()
        }
        await act(async () => {})
      },
      finish: () => finished.resolve(),
    }
    started.push(t)
    observe('start')
    if (auto) Promise.resolve().then(t.update)
    return {
      ready: done.promise,
      updateCallbackDone: done.promise,
      finished: finished.promise,
      skipTransition() {
        t.skipped = true
        Promise.resolve().then(t.update).then(t.finish)
      },
    }
  }
})
afterEach(async () => {
  for (const t of started) {
    await t.update()
    t.finish()
  }
  await act(async () => {})
  delete doc.startViewTransition
  if (restoreConsole) restoreConsole()
  restoreConsole = undefined
})

/** Ends the animations of every transition so far. */
const finish = () =>
  act(async () => {
    for (const t of started) t.finish()
  })
const transition = (fn: () => void) => act(async () => startTransition(fn))

describe('ViewTransition', () => {
  it('renders its children', async () => {
    const { c } = await mount(
      <div>
        <ViewTransition>
          <p>a</p>
          <ViewTransition name="inner">b</ViewTransition>
        </ViewTransition>
      </div>,
    )
    expect(c.innerHTML).toBe('<div><p>a</p>b</div>')
    expect(started).toEqual([])
    expect(nameOf(c.querySelector('p'))).toBe('')
  })

  it('is its children on the server', () => {
    expect(
      renderToString(
        <div>
          <ViewTransition name="n" default="d">
            <p>a</p>
          </ViewTransition>
        </div>,
      ),
    ).toBe('<div><p>a</p></div>')
  })

  it('warns about two with the same name', async () => {
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: any[]) => void errors.push(format(...args)))
    const App = ({ second }: { second: string }) => (
      <div>
        <ViewTransition name="warned-first">
          <p />
        </ViewTransition>
        <ViewTransition name={second}>
          <p />
        </ViewTransition>
        <ViewTransition>
          <p />
        </ViewTransition>
        <ViewTransition>
          <p />
        </ViewTransition>
      </div>
    )
    const { render } = await mount(<App second="warned-second" />)
    expect(errors).toEqual([])
    await render(<App second="warned-first" />)
    spy.mockRestore()
    expect(errors.filter((e) => e.startsWith('There are two <ViewTransition name="warned-first"> components with the same name mounted at the same time.')).length).toBe(1)
  })

  it('has a line in a component stack', async () => {
    restoreConsole = quiet()
    let stack = ''
    class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
      state = { failed: false }
      static getDerivedStateFromError() {
        return { failed: true }
      }
      componentDidCatch(_error: unknown, info: { componentStack?: string | null }) {
        stack = info.componentStack || ''
      }
      render() {
        return this.state.failed ? 'failed' : this.props.children
      }
    }
    function Throw(): ReactNode {
      throw Error('no')
    }
    const { c } = await mount(
      <Boundary>
        <ViewTransition>
          <Throw />
        </ViewTransition>
      </Boundary>,
    )
    expect(c.textContent).toBe('failed')
    expect(stack.split('\n').map((line) => line.trim().split(' ')[1])).toEqual([undefined, 'Throw', 'ViewTransition', 'Boundary'])
  })

  it('does nothing for an urgent update', async () => {
    let set!: (n: number) => void
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <ViewTransition>
          <p>{n}</p>
        </ViewTransition>
      )
    }
    const { c } = await mount(<App />)
    await act(async () => set(1))
    expect(c.textContent).toBe('1')
    expect(started).toEqual([])
    expect(nameOf(c.querySelector('p'))).toBe('')
  })

  it('starts a view transition for a transition, which makes the commit', async () => {
    let set!: (n: number) => void
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <ViewTransition name="count">
          <p>{n}</p>
        </ViewTransition>
      )
    }
    const { c } = await mount(<App />)
    const p = c.querySelector('p')
    observe = (step) => seen.push(`${step}: ${c.textContent} ${nameOf(p)}`)
    await transition(() => set(1))
    // The element has its name when the picture of the old content is taken, and when that of the new is.
    expect(seen).toEqual(['start: 0 count', 'updated: 1 count'])
    expect(started.length).toBe(1)
    expect(started[0].types).toBe(null)
    expect(nameOf(p)).toBe('count')
    await finish()
    expect(nameOf(p)).toBe('')
    expect(c.querySelector('p')).toBe(p)
  })

  it('names the elements of one without a name after itself, and numbers them', async () => {
    let set!: (n: number) => void
    let instance: ViewTransitionInstance | null = null
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition ref={(i) => void (instance = i)}>
            <p id="a">{n}</p>
            <section>
              <p id="in">inside</p>
            </section>
            <>
              <p id="b">b</p>
            </>
          </ViewTransition>
          <ViewTransition>
            <p id="other">{n}</p>
          </ViewTransition>
        </div>
      )
    }
    const { c } = await mount(<App />)
    const names: string[][] = []
    observe = () => names.push(['#a', 'section', '#in', '#b', '#other'].map((s) => nameOf(c.querySelector(s))))
    await transition(() => set(1))
    const name = instance!.name
    expect(name).not.toBe('')
    expect(names[0]).toEqual([name, name + '_1', '', name + '_2', names[0][4]])
    expect(names[0][4]).not.toBe(name)
    expect(names[0][4]).not.toBe('')
    expect(names[1]).toEqual(names[0])
    await finish()
    // The name stays the same from one transition to the next.
    await transition(() => set(2))
    expect(names[2]).toEqual(names[0])
  })

  it('gives the ref what the events are given, and takes it back', async () => {
    const refs: (ViewTransitionInstance | null)[] = []
    const ref = (i: ViewTransitionInstance | null) => void refs.push(i)
    const { c, render } = await mount(
      <ViewTransition name="x" ref={ref}>
        <p>a</p>
      </ViewTransition>,
    )
    expect(refs.length).toBe(1)
    expect(refs[0]!.name).toBe('x')
    await render(null)
    expect(refs).toEqual([refs[0], null])
    expect(c.innerHTML).toBe('')
  })

  it('calls onUpdate when something changed inside, with the types of the transition', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <ViewTransition
          name="x"
          default="plain"
          update={{ default: 'fade', slide: 'slide', fast: 'fast' }}
          onUpdate={(instance, types) => {
            log.push(`update ${instance.name} ${types.join()} ${c.textContent}`)
            return () => void log.push('cleanup')
          }}
          onEnter={() => void log.push('enter')}
          onExit={() => void log.push('exit')}
          onShare={() => void log.push('share')}
        >
          <p>{n}</p>
        </ViewTransition>
      )
    }
    const { c } = await mount(<App />)
    const p = c.querySelector('p')
    observe = (step) => seen.push(`${step}: ${classOf(p)} ${log.length}`)
    await transition(() => set(1))
    expect(seen).toEqual(['start: fade 0', 'updated: fade 0'])
    expect(log).toEqual(['update x  1'])
    await finish()
    expect(log).toEqual(['update x  1', 'cleanup'])
    expect(classOf(p)).toBe('')

    log.length = seen.length = 0
    await transition(() => {
      addTransitionType('slide')
      addTransitionType('fast')
      addTransitionType('slide')
      set(2)
    })
    expect(started[1].types).toEqual(['slide', 'fast'])
    expect(seen).toEqual(['start: slide fast 0', 'updated: slide fast 0'])
    expect(log).toEqual(['update x slide,fast 2'])
    await finish()

    // The types were those of that transition.
    await transition(() => set(3))
    expect(started[2].types).toBe(null)
    expect(log).toEqual(['update x slide,fast 2', 'cleanup', 'update x  3'])
  })

  it('leaves one alone in which nothing changed, and the rest of the page', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition name="changed" onUpdate={() => void log.push('changed')}>
            <p id="a">{n}</p>
          </ViewTransition>
          <ViewTransition name="same" onUpdate={() => void log.push('same')}>
            <p id="b" style={{ color: 'red' }} onClick={() => {}}>
              same
            </p>
          </ViewTransition>
          <i>{n}</i>
        </div>
      )
    }
    const { c } = await mount(<App />)
    observe = (step) => seen.push(`${step}: ${nameOf(c.querySelector('#a'))} ${nameOf(c.querySelector('#b'))} ${nameOf(html)}`)
    await transition(() => set(1))
    expect(seen).toEqual(['start: changed same ', 'updated: changed  none'])
    expect(hiddenPictures).toEqual(['::view-transition-group(same)', '::view-transition-group(root)', '::view-transition'])
    expect(log).toEqual(['changed'])
    await finish()
    expect(nameOf(html)).toBe('')
    expect(nameOf(c.querySelector('#a'))).toBe('')
    expect(c.querySelector<HTMLElement>('#b')!.style.color).toBe('red')
  })

  it('does not animate with the class none', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition name="off" update="none" onUpdate={() => void log.push('off')}>
            <p id="a">{n}</p>
          </ViewTransition>
          <ViewTransition name="typed" update={{ default: 'auto', quiet: 'none' }} onUpdate={() => void log.push('typed')}>
            <p id="b">{n}</p>
          </ViewTransition>
        </div>
      )
    }
    const { c } = await mount(<App />)
    observe = (step) => seen.push(`${step}: ${nameOf(c.querySelector('#a'))} ${nameOf(c.querySelector('#b'))}/${classOf(c.querySelector('#b'))}`)
    await transition(() => set(1))
    expect(seen).toEqual(['start:  typed/', 'updated:  typed/'])
    expect(log).toEqual(['typed'])
    await finish()
    log.length = seen.length = 0
    await transition(() => {
      addTransitionType('quiet')
      set(2)
    })
    expect(c.textContent).toBe('22')
    expect(seen.every((s) => s.endsWith(':  /'))).toBe(true)
    expect(log).toEqual([])
  })

  it('enters and exits: the outermost one in what is added or removed', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    const events = (name: string) => ({
      onEnter: (i: ViewTransitionInstance, types: string[]) => {
        log.push(`enter ${name} ${i.name} ${types.join()}`)
        return () => void log.push(`enter cleanup ${name}`)
      },
      onExit: (i: ViewTransitionInstance) => void log.push(`exit ${name} ${i.name}`),
      onUpdate: () => void log.push(`update ${name}`),
      onShare: () => void log.push(`share ${name}`),
    })
    function Item() {
      return (
        <ViewTransition name="item" enter="in" exit={{ default: 'out', back: 'out-back' }} default="base" {...events('item')}>
          <p id="item">item</p>
          <ViewTransition name="nested" {...events('nested')}>
            <b id="nested">nested</b>
          </ViewTransition>
        </ViewTransition>
      )
    }
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          {n === 1 && <Item />}
          {n === 1 && (
            <section>
              <ViewTransition name="wrapped" {...events('wrapped')}>
                <p id="wrapped">wrapped</p>
              </ViewTransition>
            </section>
          )}
        </div>
      )
    }
    const { c } = await mount(<App />)
    const look = (step: string) =>
      seen.push(
        `${step}: ` +
          ['#item', '#nested', '#wrapped']
            .map((s) => c.querySelector(s))
            .map((el) => (el ? `${nameOf(el)}/${classOf(el)}` : '-'))
            .join(' '),
      )
    observe = look
    await transition(() => set(1))
    // What is new has no name for the picture of the old content. One inside is part of the outermost.
    expect(seen).toEqual(['start: - - -', 'updated: item/in item_1/in /'])
    expect(log).toEqual(['enter item item '])
    await finish()
    expect(log).toEqual(['enter item item ', 'enter cleanup item'])
    look('finished')
    expect(seen[2]).toBe('finished: / / /')

    log.length = seen.length = 0
    await transition(() => {
      addTransitionType('back')
      set(2)
    })
    expect(seen).toEqual(['start: item/out-back item_1/out-back /', 'updated: - - -'])
    expect(log).toEqual(['exit item item'])
    expect(c.innerHTML).toBe('<div></div>')
  })

  it('does not enter or exit with the class none', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition name="always">
            <i>{n}</i>
          </ViewTransition>
          {n === 1 && (
            <ViewTransition name="x" enter="none" exit="none" default="base" onEnter={() => void log.push('enter')} onExit={() => void log.push('exit')}>
              <p>x</p>
            </ViewTransition>
          )}
        </div>
      )
    }
    const { c } = await mount(<App />)
    observe = (step) => seen.push(`${step}: ${c.querySelector('p') ? nameOf(c.querySelector('p')) : '-'}`)
    await transition(() => set(1))
    await finish()
    await transition(() => set(2))
    expect(seen).toEqual(['start: -', 'updated: ', 'start: ', 'updated: -'])
    expect(log).toEqual([])
  })

  it('animates what a Suspense boundary shows when its content is ready', async () => {
    const d = deferred<string>()
    const log: string[] = []
    const seen: string[] = []
    function Text() {
      return <p id="content">{use(d.promise)}</p>
    }
    const { c } = await mount(
      <div>
        <Suspense
          fallback={
            <ViewTransition name="fallback" exit="out" onExit={() => void log.push('exit')}>
              <i id="fallback">loading</i>
            </ViewTransition>
          }
        >
          <ViewTransition name="content" enter="in" onEnter={() => void log.push('enter')}>
            <Text />
          </ViewTransition>
        </Suspense>
      </div>,
    )
    expect(c.textContent).toBe('loading')
    const look = (id: string) => {
      const el = c.querySelector<HTMLElement>(id)
      return el && el.style.display !== 'none' ? `${nameOf(el)}/${classOf(el)}` : '-'
    }
    observe = (step) => seen.push(`${step}: ${look('#fallback')} ${look('#content')}`)
    await act(async () => d.resolve('ready'))
    expect(c.textContent).toBe('ready')
    expect(seen).toEqual(['start: fallback/out -', 'updated: - content/in'])
    expect(log).toEqual(['exit', 'enter'])
  })

  it('animates what an Activity shows and hides', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <Activity mode={n === 1 ? 'visible' : 'hidden'}>
            <ViewTransition name="panel" enter="in" exit="out" onEnter={() => void log.push('enter')} onExit={() => void log.push('exit')}>
              <p>panel</p>
            </ViewTransition>
          </Activity>
        </div>
      )
    }
    const { c } = await mount(<App />)
    const p = c.querySelector('p')!
    observe = (step) => seen.push(`${step}: ${p.style.display} ${nameOf(p)}/${classOf(p)}`)
    await transition(() => set(1))
    expect(seen).toEqual(['start: none /', 'updated:  panel/in'])
    expect(log).toEqual(['enter'])
    await finish()
    seen.length = 0
    await transition(() => set(2))
    expect(seen).toEqual(['start:  panel/out', 'updated: none panel/out'])
    expect(log).toEqual(['enter', 'exit'])
    await finish()
    expect(nameOf(p)).toBe('')
    expect(p.style.display).toBe('none')
  })

  it('animates what moved, and not what stayed where it was', async () => {
    // Where an element is: one row for each element before it in its parent.
    const rect = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      let y = 0
      for (let el = this.previousElementSibling; el; el = el.previousElementSibling) y += 20
      return { x: 0, y, width: 100, height: 20, top: y, left: 0, bottom: y + 20, right: 100, toJSON() {} }
    }
    try {
      let set!: (order: string[]) => void
      const log: string[] = []
      const seen: string[] = []
      function Row({ id }: { id: string }) {
        return (
          <ViewTransition name={id} onUpdate={() => void log.push(id)}>
            <li id={id}>{id}</li>
          </ViewTransition>
        )
      }
      function App() {
        const [order, setOrder] = useState(['a', 'b', 'c'])
        set = setOrder
        return (
          <ul>
            {order.map((id) => (
              <Row key={id} id={id} />
            ))}
          </ul>
        )
      }
      const { c } = await mount(<App />)
      observe = (step) => seen.push(`${step}: ${[...c.querySelectorAll('li')].map((li) => li.id + '=' + nameOf(li)).join(' ')}`)
      await transition(() => set(['b', 'a', 'c']))
      expect(seen).toEqual(['start: a=a b=b c=c', 'updated: b=b a=a c='])
      expect(log.sort()).toEqual(['a', 'b'])
      expect(hiddenPictures).toContain('::view-transition-group(c)')
      expect(hiddenPictures).not.toContain('::view-transition-group(a)')
    } finally {
      Element.prototype.getBoundingClientRect = rect
    }
  })

  it('makes the commit right away for an urgent update, and skips the transition', async () => {
    restoreConsole = quiet()
    let set!: (n: number) => void
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <ViewTransition name="x">
          <p>{n}</p>
        </ViewTransition>
      )
    }
    const { c } = await mount(<App />)
    auto = false
    await transition(() => set(1))
    // The browser has not called back yet: the old content is still there.
    expect(started.length).toBe(1)
    expect(c.textContent).toBe('0')
    expect(started[0].skipped).toBe(false)
    flushSync(() => set(2))
    expect(c.textContent).toBe('2')
    expect(started[0].skipped).toBe(true)
    expect(started.length).toBe(1)
  })

  it('waits for the commit until the browser calls back', async () => {
    let set!: (n: number) => void
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <ViewTransition name="x">
          <p>{n}</p>
        </ViewTransition>
      )
    }
    const { c } = await mount(<App />)
    auto = false
    await transition(() => set(1))
    expect(c.textContent).toBe('0')
    await started[0].update()
    expect(c.textContent).toBe('1')
  })

  it('commits a transition as always where there are no view transitions', async () => {
    // Hidden rather than deleted: a browser that has view transitions has them on the prototype.
    doc.startViewTransition = undefined
    let set!: (n: number) => void
    const log: ReactNode[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition name="x" onUpdate={() => void log.push('update')}>
            <p>{n}</p>
          </ViewTransition>
          {n === 1 && (
            <ViewTransition onEnter={() => void log.push('enter')}>
              <b>new</b>
            </ViewTransition>
          )}
        </div>
      )
    }
    const { c } = await mount(<App />)
    await transition(() => set(1))
    expect(c.textContent).toBe('1new')
    expect(nameOf(c.querySelector('p'))).toBe('')
    expect(log).toEqual([])
  })
})
