// <ViewTransition>, beyond what test/conformance/view-transition.test.tsx shows React and riakuto to
// agree on. In a test, React does not look for a name that is shared and does not wait for a
// transition that is running, so those are here, with what depends on where the elements are.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ViewTransition, act, hydrateRoot, startTransition, useId, useState, type ViewTransitionInstance } from 'riakuto'
import { renderToString } from 'riakuto/server'
import { deferred, mount } from './util'

const doc: any = document
const html = document.documentElement
const style = (el: Element | null): any => (el as HTMLElement).style
const nameOf = (el: Element | null): string => style(el).viewTransitionName ?? ''
const classOf = (el: Element | null): string => style(el).viewTransitionClass ?? ''

interface Started {
  update: () => Promise<void>
  finish: () => void
}
let started: Started[]
let animated: { keyframes: any; options: any }[]
let observe: (step: 'start' | 'updated') => void
/** Where each element is, by its id; any other is at the top left, 100 by 20. */
let rects: Record<string, [x: number, y: number, width: number, height: number]>
const getRect = Element.prototype.getBoundingClientRect

beforeEach(() => {
  started = []
  animated = []
  rects = {}
  observe = () => {}
  Element.prototype.getBoundingClientRect = function () {
    const [x, y, width, height] = rects[this.id] || [0, 0, 100, 20]
    return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} }
  }
  html.animate = ((keyframes: any, options: any) => {
    animated.push({ keyframes, options })
    return { cancel() {} }
  }) as any
  doc.startViewTransition = (options: any) => {
    const done = deferred()
    const finished = deferred()
    let called = false
    const t: Started = {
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
    Promise.resolve().then(t.update)
    return { ready: done.promise, updateCallbackDone: done.promise, finished: finished.promise, skipTransition: () => t.finish() }
  }
})
afterEach(async () => {
  for (const t of started) t.finish()
  await act(async () => {})
  delete doc.startViewTransition
  Element.prototype.getBoundingClientRect = getRect
  document.body.textContent = ''
})

const finish = () =>
  act(async () => {
    for (const t of started) t.finish()
  })
const transition = (fn: () => void) => act(async () => startTransition(fn))
const hiddenPictures = () => animated.map((a) => a.options.pseudoElement)

describe('ViewTransition', () => {
  it('shares a name between what goes and what comes', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    const events = (name: string) => ({
      onEnter: () => void log.push(`enter ${name}`),
      onExit: () => void log.push(`exit ${name}`),
      onUpdate: () => void log.push(`update ${name}`),
      onShare: (i: ViewTransitionInstance) => void log.push(`share ${name} ${i.name}`),
    })
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          {n === 0 ? (
            <ViewTransition key="thumb" name="hero" share="morph" exit="out" {...events('thumbnail')}>
              <img id="thumb" />
            </ViewTransition>
          ) : (
            <ViewTransition key="page" enter="in" {...events('page')}>
              <article>
                <ViewTransition name="hero" share="morph" enter="in" {...events('full')}>
                  <img id="full" />
                </ViewTransition>
              </article>
            </ViewTransition>
          )}
        </div>
      )
    }
    const { c } = await mount(<App />)
    const look = (id: string) => {
      const el = c.querySelector(id)
      return el ? `${nameOf(el)}/${classOf(el)}` : '-'
    }
    observe = (step) => seen.push(`${step}: ${look('#thumb')} ${look('#full')} ${look('article')}`)
    await transition(() => set(1))
    console.log(seen, log)
    expect(seen[0]).toBe('start: hero/morph - -')
    expect(seen[1]).toMatch(/^updated: - hero\/morph .+\/in$/)
    expect(log).toEqual(['share thumbnail hero', 'enter page'])
    await finish()

    // And back: the one that goes is inside, the one that comes is the outermost.
    log.length = seen.length = 0
    await transition(() => set(0))
    expect(seen[0]).toMatch(/^start: - hero\/morph .+\/$/)
    expect(seen[1]).toBe('updated: hero/morph - -')
    expect(log).toEqual(['exit page', 'share full hero'])
  })

  it('starts the next transition when the one before has finished', async () => {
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
    await transition(() => set(1))
    expect(c.textContent).toBe('1')
    await transition(() => set(2))
    expect(started.length).toBe(1)
    expect(c.textContent).toBe('1')
    await finish()
    expect(started.length).toBe(2)
    expect(c.textContent).toBe('2')
  })


  it('hydrates what is in it, and animates it from then on', async () => {
    let set!: (n: number) => void
    const ids: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      ids.push(useId())
      return (
        <main>
          <ViewTransition name="x">
            <p>{n}</p>
          </ViewTransition>
        </main>
      )
    }
    const c = document.createElement('div')
    document.body.append(c)
    c.innerHTML = renderToString(<App />)
    const p = c.querySelector('p')
    const root = hydrateRoot(c, <App />)
    await act(async () => {})
    expect(c.querySelector('p')).toBe(p)
    expect(ids).toEqual([ids[0], ids[0]])
    const seen: string[] = []
    observe = (step) => seen.push(`${step}: ${p!.textContent} ${nameOf(p)}`)
    await transition(() => set(1))
    expect(seen).toEqual(['start: 0 x', 'updated: 1 x'])
    root.unmount()
  })

  it('does not make a commit wait in which there is nothing to animate', async () => {
    let set!: (n: number) => void
    let setOther!: (n: number) => void
    function Other() {
      const [n, setN] = useState(0)
      setOther = setN
      return <i>{n}</i>
    }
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
    const other = await mount(<Other />)
    await transition(() => set(1))
    await transition(() => setOther(1))
    expect(started.length).toBe(1)
    expect(other.c.textContent).toBe('1')
  })

  it('lets the page move with one that has another size, and animates what is inside of it', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition name="outer" onUpdate={() => void log.push('outer')}>
            <section id="outer">
              <ViewTransition name="grows" onUpdate={() => void log.push('grows')}>
                <p id="grows">{n}</p>
              </ViewTransition>
              <ViewTransition name="same" onUpdate={() => void log.push('same')}>
                <p id="same">same</p>
              </ViewTransition>
            </section>
          </ViewTransition>
          <ViewTransition name="apart" onUpdate={() => void log.push('apart')}>
            <p id="apart">apart</p>
          </ViewTransition>
        </div>
      )
    }
    const { c } = await mount(<App />)
    observe = (step) => {
      seen.push(`${step}: ${['#outer', '#grows', '#same', '#apart'].map((s) => nameOf(c.querySelector(s))).join()} ${nameOf(html)}`)
      // The commit makes one of them higher, and with it the one that it is in.
      if (step === 'start') rects = { grows: [0, 0, 100, 40], outer: [0, 0, 100, 60] }
    }
    await transition(() => set(1))
    // What is in an animated one keeps its name, and so its own picture. The page is not hidden.
    expect(seen).toEqual(['start: outer,grows,same,apart ', 'updated: outer,grows,same,apart '])
    expect(log).toEqual(['grows', 'outer'])
    expect(hiddenPictures()).toEqual([])
  })

  it('does not animate what cannot be seen', async () => {
    let set!: (n: number) => void
    const log: string[] = []
    const seen: string[] = []
    rects = { far: [0, 5000, 100, 20], gone: [0, 5000, 100, 20], come: [0, 5000, 100, 20] }
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <div>
          <ViewTransition name="near" onUpdate={() => void log.push('near')}>
            <p id="near">{n}</p>
          </ViewTransition>
          <ViewTransition name="far" onUpdate={() => void log.push('far')}>
            <p id="far">{n}</p>
          </ViewTransition>
          {n === 0 ? (
            <ViewTransition key="gone" name="gone" onExit={() => void log.push('exit')}>
              <p id="gone" />
            </ViewTransition>
          ) : (
            <ViewTransition key="come" name="come" onEnter={() => void log.push('enter')}>
              <p id="come" />
            </ViewTransition>
          )}
        </div>
      )
    }
    const { c } = await mount(<App />)
    observe = (step) => seen.push(`${step}: ${[...c.querySelectorAll('p')].map((p) => p.id + '=' + nameOf(p)).join()}`)
    await transition(() => set(1))
    expect(seen).toEqual(['start: near=near,far=,gone=', 'updated: near=near,far=,come='])
    expect(log).toEqual(['near'])
  })

  it('gives the events what animates the pictures', async () => {
    let set!: (n: number) => void
    let instance!: ViewTransitionInstance
    function App() {
      const [n, setN] = useState(0)
      set = setN
      return (
        <ViewTransition name="x" onUpdate={(i) => void (instance = i)}>
          <p>{n}</p>
        </ViewTransition>
      )
    }
    await mount(<App />)
    await transition(() => set(1))
    animated.length = 0
    instance.old.animate({ opacity: [1, 0] }, 200)
    instance.new.animate({ opacity: [0, 1] }, { duration: 300, easing: 'ease-in' })
    instance.group.animate(null)
    instance.imagePair.animate(null)
    expect(animated).toEqual([
      { keyframes: { opacity: [1, 0] }, options: { duration: 200, pseudoElement: '::view-transition-old(x)' } },
      { keyframes: { opacity: [0, 1] }, options: { duration: 300, easing: 'ease-in', pseudoElement: '::view-transition-new(x)' } },
      { keyframes: null, options: { pseudoElement: '::view-transition-group(x)' } },
      { keyframes: null, options: { pseudoElement: '::view-transition-image-pair(x)' } },
    ])
  })
})
