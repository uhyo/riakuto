import { Component, PureComponent, Suspense, createContext, createElement, createRef, lazy, memo, startTransition, useState, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, mount, quiet } from './util'

const log: string[] = []
const take = () => log.splice(0)

class Life extends Component<{ name: string; v?: number; children?: ReactNode }, { n: number }> {
  state = { n: 0 }
  componentDidMount() {
    log.push(`${this.props.name} mount`)
  }
  componentDidUpdate(prevProps: Life['props'], prevState: Life['state']) {
    log.push(`${this.props.name} update ${prevProps.v}->${this.props.v} ${prevState.n}->${this.state.n}`)
  }
  componentWillUnmount() {
    log.push(`${this.props.name} unmount`)
  }
  render() {
    return (
      <div data-name={this.props.name} onClick={() => this.setState({ n: this.state.n + 1 })}>
        {this.props.v}/{this.state.n}
        {this.props.children}
      </div>
    )
  }
}

describe('class components', () => {
  it('runs lifecycles in order', async () => {
    take()
    const App = ({ v }: { v: number }) => (
      <Life name="parent" v={v}>
        <Life name="child" v={v} />
      </Life>
    )
    const { c, render } = await mount(<App v={1} />)
    expect(take()).toEqual(['child mount', 'parent mount'])
    await render(<App v={2} />)
    expect(take()).toEqual(['child update 1->2 0->0', 'parent update 1->2 0->0'])
    await click(c.querySelector('[data-name=child]'))
    expect(take()).toEqual(['child update 2->2 0->1', 'parent update 2->2 0->1'])
    await render(null)
    expect(take()).toEqual(['parent unmount', 'child unmount'])
  })

  it('merges setState, supports updaters with props, and runs callbacks after the update', async () => {
    const seen: string[] = []
    class C extends Component<{ step: number }, { a: number; b: string }> {
      state = { a: 0, b: 'keep' }
      go = () => {
        this.setState({ a: 1 })
        this.setState((s, p) => ({ a: s.a + p.step }))
        this.setState(
          (s) => ({ a: s.a * 2 }),
          () => seen.push('callback ' + this.state.a + ' ' + document.querySelector('#c')!.textContent),
        )
        seen.push('sync ' + this.state.a)
      }
      render() {
        return (
          <button id="c" onClick={this.go}>
            {this.state.a}
            {this.state.b}
          </button>
        )
      }
    }
    const { c } = await mount(<C step={4} />)
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('10keep')
    expect(seen).toEqual(['sync 0', 'callback 10 10keep'])
  })

  it('shouldComponentUpdate blocks rendering, forceUpdate overrides it', async () => {
    let renders = 0
    const ref = createRef<C>()
    class C extends Component<{ v: number }> {
      shouldComponentUpdate(next: { v: number }) {
        return next.v % 2 === 0
      }
      render() {
        renders++
        return <p>{this.props.v}</p>
      }
    }
    const { c, render } = await mount(<C ref={ref} v={0} />)
    await render(<C ref={ref} v={1} />)
    expect([renders, c.textContent]).toEqual([1, '0'])
    expect(ref.current!.props.v).toBe(1)
    await act(async () => ref.current!.forceUpdate())
    expect([renders, c.textContent]).toEqual([2, '1'])
    await render(<C ref={ref} v={2} />)
    expect([renders, c.textContent]).toEqual([3, '2'])
  })

  it('PureComponent re-renders only for shallow changes', async () => {
    let renders = 0
    class P extends PureComponent<{ v: number; o: object }, { n: number }> {
      state = { n: 0 }
      render() {
        renders++
        return <button onClick={() => this.setState({ n: this.props.v })}>{this.props.v}</button>
      }
    }
    const o = {}
    const { c, render } = await mount(<P v={1} o={o} />)
    await render(<P v={1} o={o} />)
    expect(renders).toBe(1)
    await render(<P v={1} o={{}} />)
    expect(renders).toBe(2)
    await click(c.querySelector('button'))
    expect(renders).toBe(3)
    await click(c.querySelector('button'))
    expect(renders).toBe(3)
  })

  it('reads context through contextType, also past a blocked update', async () => {
    const Ctx = createContext('default')
    class Reader extends Component {
      static contextType = Ctx
      declare context: string
      shouldComponentUpdate() {
        return false
      }
      render() {
        return <i>{this.context}</i>
      }
    }
    const Middle = memo(() => <Reader />)
    const App = ({ v }: { v: string }) => (
      <Ctx.Provider value={v}>
        <Middle />
      </Ctx.Provider>
    )
    const { c, render } = await mount(<App v="a" />)
    expect(c.innerHTML).toBe('<i>a</i>')
    await render(<App v="b" />)
    expect(c.innerHTML).toBe('<i>b</i>')
  })

  it('getDerivedStateFromProps runs on every render and its result persists', async () => {
    let derives = 0
    class D extends Component<{ id: number }, { id: number; clicks: number }> {
      state = { id: -1, clicks: 0 }
      static getDerivedStateFromProps(props: { id: number }, state: { id: number }) {
        derives++
        return props.id === state.id ? null : { id: props.id, clicks: 0 }
      }
      render() {
        return (
          <button onClick={() => this.setState((s) => ({ clicks: s.clicks + 1 }))}>
            {this.state.id}:{this.state.clicks}
          </button>
        )
      }
    }
    const { c, render } = await mount(<D id={1} />)
    expect(c.textContent).toBe('1:0')
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('1:2')
    await render(<D id={1} />)
    expect(c.textContent).toBe('1:2')
    await render(<D id={2} />)
    expect(c.textContent).toBe('2:0')
    expect(derives).toBeGreaterThanOrEqual(5)
  })

  it('getDerivedStateFromProps is called once per update, with the state before it', async () => {
    // react-select derives state like this: something that is set once, when a value turns on.
    const calls: string[] = []
    class D extends Component<{}, { on: boolean; picked: string | null; was: boolean }> {
      state = { on: false, picked: null as string | null, was: false }
      static getDerivedStateFromProps(_: {}, s: { on: boolean; picked: string | null; was: boolean }) {
        calls.push(`${s.on} ${s.picked}`)
        return { picked: s.on && !s.was ? 'first' : s.picked === 'first' ? null : s.picked, was: s.on }
      }
      render() {
        return <button onClick={() => this.setState({ on: true })}>{String(this.state.picked)}</button>
      }
    }
    const { c } = await mount(<D />)
    calls.length = 0
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('first')
    expect(calls).toEqual(['true null'])
  })

  it('getDerivedStateFromProps may return a fresh object every time', async () => {
    class D extends Component<{ items: number[] }, { doubled: number[] }> {
      state = { doubled: [] as number[] }
      static getDerivedStateFromProps(props: { items: number[] }) {
        return { doubled: props.items.map((x) => x * 2) }
      }
      render() {
        return <p>{this.state.doubled.join()}</p>
      }
    }
    const { c, render } = await mount(<D items={[1, 2]} />)
    expect(c.textContent).toBe('2,4')
    await render(<D items={[3]} />)
    expect(c.textContent).toBe('6')
  })

  it('gives refs the instance, applies defaultProps, and works with createElement and memo', async () => {
    class C extends Component<{ a?: string; b?: string }> {
      static defaultProps = { a: 'A', b: 'B' }
      hello() {
        return 'hi ' + this.props.a
      }
      render() {
        return (
          <p>
            {this.props.a}
            {this.props.b}
          </p>
        )
      }
    }
    const ref = createRef<C>()
    const M = memo(C)
    const { c, render } = await mount(createElement(C, { ref, b: 'x' }))
    expect(c.textContent).toBe('Ax')
    expect(ref.current).toBeInstanceOf(C)
    expect(ref.current!.hello()).toBe('hi A')
    await render(<M a="m" />)
    expect(c.textContent).toBe('mB')
    expect(ref.current).toBe(null)
  })

  it('takes part in transitions', async () => {
    let inst!: C
    class C extends Component<{}, { n: number }> {
      state = { n: 0 }
      render() {
        inst = this
        return <p>{this.state.n}</p>
      }
    }
    const { c } = await mount(<C />)
    await act(async () => {
      startTransition(() => inst.setState((s) => ({ n: s.n + 1 })))
      inst.setState((s) => ({ n: s.n * 10 + 5 }))
    })
    expect(c.textContent).toBe('15')
  })

  it('keeps instance state while siblings and parents re-render', async () => {
    function App() {
      const [n, set] = useState(0)
      return (
        <>
          <button id="outer" onClick={() => set(n + 1)}>
            {n}
          </button>
          <Life name="x" v={n} />
        </>
      )
    }
    const { c } = await mount(<App />)
    await click(c.querySelector('[data-name=x]'))
    await click(c.querySelector('#outer'))
    expect(c.querySelector('[data-name=x]')!.textContent).toBe('1/1')
  })

  it('keeps the class as the element type', () => {
    class Flagged extends Component {
      static isFlagged = true
      render() {
        return null
      }
    }
    expect((<Life name="x" />).type).toBe(Life)
    expect(createElement(Life, { name: 'x' }).type).toBe(Life)
    // Libraries mark their components with a static and look for it on the children they are given.
    expect((<Flagged />).type.isFlagged).toBe(true)
    expect((memo(Flagged) as any).type).toBe(Flagged)
  })

  it('renders a class that is loaded lazily', async () => {
    const Lazy = lazy(async () => ({ default: Life }))
    const { c } = await mount(
      <Suspense fallback="loading">
        <Lazy name="lazy" v={1} />
      </Suspense>,
    )
    await act(async () => {})
    expect(c.querySelector('[data-name=lazy]')!.textContent).toBe('1/0')
    await click(c.querySelector('[data-name=lazy]'))
    expect(c.querySelector('[data-name=lazy]')!.textContent).toBe('1/1')
  })

  it('calls getSnapshotBeforeUpdate before the DOM changes', async () => {
    const seen: unknown[] = []
    class C extends Component<{ v: number }, { n: number }> {
      state = { n: 0 }
      getSnapshotBeforeUpdate(prevProps: { v: number }, prevState: { n: number }) {
        // The instance already has what is being committed; the document still has what was.
        return `${prevProps.v}->${this.props.v} ${prevState.n}->${this.state.n} dom=${document.querySelector('#snap')!.textContent} gone=${!document.querySelector('#old')}`
      }
      componentDidUpdate(_p: unknown, _s: unknown, snapshot: unknown) {
        seen.push(snapshot, document.querySelector('#snap')!.textContent)
      }
      render() {
        return (
          <p id="snap" onClick={() => this.setState({ n: this.state.n + 1 })}>
            {this.props.v}/{this.state.n}
            {this.props.v === 1 && <i id="old" />}
          </p>
        )
      }
    }
    const { c, render } = await mount(<C v={1} />)
    expect(seen).toEqual([]) // not on mount
    await render(<C v={2} />)
    expect(seen.splice(0)).toEqual(['1->2 0->0 dom=1/0 gone=false', '2/0'])
    await click(c.querySelector('#snap'))
    expect(seen).toEqual(['2->2 0->1 dom=2/0 gone=true', '2/1'])
  })

  it('takes the snapshot of every component before any of them changes the DOM', async () => {
    const seen: string[] = []
    class Item extends Component<{ id: string; v: number }> {
      getSnapshotBeforeUpdate() {
        return document.querySelector('#list')!.textContent
      }
      componentDidUpdate(_p: unknown, _s: unknown, snapshot: string) {
        seen.push(`${this.props.id} ${snapshot}`)
      }
      shouldComponentUpdate(next: { v: number }) {
        return next.v !== 3
      }
      render() {
        return <li>{this.props.v}</li>
      }
    }
    const App = ({ v }: { v: number }) => (
      <ul id="list">
        <Item id="a" v={v} />
        <Item id="b" v={v} />
      </ul>
    )
    const { render } = await mount(<App v={1} />)
    await render(<App v={2} />)
    expect(seen.splice(0)).toEqual(['a 11', 'b 11'])
    await render(<App v={3} />) // shouldComponentUpdate said no: no snapshot, no update
    expect(seen).toEqual([])
  })
})

describe('legacy lifecycles', () => {
  it('calls UNSAFE_componentWillMount before the first render, and its setState is part of that render', async () => {
    const seen: string[] = []
    class C extends Component<{ v: number }, { a: number; b: string }> {
      state = { a: 1, b: 'keep' }
      UNSAFE_componentWillMount() {
        seen.push(`willMount ${this.props.v} ${this.state.a}`)
        this.setState({ a: 2 })
        this.setState((s, p) => ({ a: s.a + p.v }))
      }
      componentDidMount() {
        seen.push('didMount')
      }
      render() {
        seen.push(`render ${this.state.a}${this.state.b}`)
        return <p>{this.state.a}</p>
      }
    }
    const { c } = await mount(<C v={10} />)
    expect(c.textContent).toBe('12')
    expect(seen).toEqual(['willMount 10 1', 'render 12keep', 'didMount'])
  })

  it('calls UNSAFE_componentWillReceiveProps when the parent renders, not for its own state', async () => {
    const seen: string[] = []
    class C extends Component<{ v: number }, { n: number; from: number }> {
      state = { n: 0, from: -1 }
      UNSAFE_componentWillReceiveProps(next: { v: number }) {
        seen.push(`receive ${this.props.v}->${next.v} n=${this.state.n}`)
        if (next.v !== this.props.v) this.setState({ from: this.props.v })
      }
      componentDidUpdate(_p: unknown, prev: { from: number }) {
        seen.push(`didUpdate from ${prev.from}->${this.state.from}`)
      }
      render() {
        seen.push(`render ${this.props.v} ${this.state.from} ${this.state.n}`)
        return <button onClick={() => this.setState({ n: this.state.n + 1 })}>{this.state.from}</button>
      }
    }
    const App = ({ v }: { v: number }) => <C v={v} />
    const { c, render } = await mount(<App v={1} />)
    expect(seen.splice(0)).toEqual(['render 1 -1 0'])
    await render(<App v={2} />)
    expect(seen.splice(0)).toEqual(['receive 1->2 n=0', 'render 2 1 0', 'didUpdate from -1->1'])
    expect(c.textContent).toBe('1')
    await click(c.querySelector('button'))
    expect(seen.splice(0)).toEqual(['render 2 1 1', 'didUpdate from 1->1'])
    await render(<App v={2} />) // same values, but new props
    expect(seen.splice(0)).toEqual(['receive 2->2 n=1', 'render 2 1 1', 'didUpdate from 1->1'])
  })

  it('renders when a setState in UNSAFE_componentWillReceiveProps changes nothing', async () => {
    let renders = 0
    class C extends Component<{ v: number }, { n: number }> {
      state = { n: 0 }
      UNSAFE_componentWillReceiveProps() {
        this.setState(null)
        this.setState((s) => (s.n > 5 ? { n: 0 } : null))
      }
      render() {
        renders++
        return <p>{this.props.v}</p>
      }
    }
    const { c, render } = await mount(<C v={1} />)
    await render(<C v={2} />)
    expect(c.innerHTML).toBe('<p>2</p>')
    expect(renders).toBe(2)
    await act(async () => startTransition(() => void render(<C v={3} />)))
    expect(c.innerHTML).toBe('<p>3</p>')
  })

  it('calls UNSAFE_componentWillReceiveProps even when shouldComponentUpdate then says no', async () => {
    const seen: string[] = []
    class C extends Component<{ v: number }> {
      UNSAFE_componentWillReceiveProps(next: { v: number }) {
        seen.push(`receive ${this.props.v}->${next.v}`)
      }
      shouldComponentUpdate(next: { v: number }) {
        return next.v % 2 === 0
      }
      UNSAFE_componentWillUpdate(next: { v: number }) {
        seen.push(`willUpdate ${this.props.v}->${next.v}`)
      }
      render() {
        return <p>{this.props.v}</p>
      }
    }
    const { c, render } = await mount(<C v={0} />)
    await render(<C v={1} />)
    expect(seen.splice(0)).toEqual(['receive 0->1'])
    await render(<C v={2} />)
    expect(seen.splice(0)).toEqual(['receive 1->2', 'willUpdate 1->2'])
    expect(c.textContent).toBe('2')
  })

  it('calls UNSAFE_componentWillUpdate before each update with the next props and state', async () => {
    const seen: string[] = []
    const ref = createRef<C>()
    class C extends Component<{ v: number }, { n: number }> {
      state = { n: 0 }
      UNSAFE_componentWillUpdate(nextProps: { v: number }, nextState: { n: number }) {
        seen.push(`willUpdate ${this.props.v}->${nextProps.v} ${this.state.n}->${nextState.n} dom=${document.querySelector('#wu')!.textContent}`)
      }
      componentDidUpdate() {
        seen.push('didUpdate')
      }
      render() {
        seen.push('render')
        return (
          <button id="wu" onClick={() => this.setState({ n: this.state.n + 1 })}>
            {this.props.v}/{this.state.n}
          </button>
        )
      }
    }
    const { c, render } = await mount(<C ref={ref} v={1} />)
    expect(seen.splice(0)).toEqual(['render'])
    await render(<C ref={ref} v={2} />)
    expect(seen.splice(0)).toEqual(['willUpdate 1->2 0->0 dom=1/0', 'render', 'didUpdate'])
    await click(c.querySelector('button'))
    expect(seen.splice(0)).toEqual(['willUpdate 2->2 0->1 dom=2/0', 'render', 'didUpdate'])
    await act(async () => ref.current!.forceUpdate())
    expect(seen.splice(0)).toEqual(['willUpdate 2->2 1->1 dom=2/1', 'render', 'didUpdate'])
  })

  it('calls UNSAFE_componentWillReceiveProps when the context changes', async () => {
    const seen: string[] = []
    const Ctx = createContext('a')
    class C extends Component {
      static contextType = Ctx
      declare context: string
      UNSAFE_componentWillReceiveProps(_next: unknown, nextContext: string) {
        seen.push(`receive ${this.context}->${nextContext}`)
      }
      shouldComponentUpdate() {
        return true
      }
      render() {
        return <p>{this.context}</p>
      }
    }
    const child = <C />
    const { c, render } = await mount(<Ctx value="a">{child}</Ctx>)
    await render(<Ctx value="b">{child}</Ctx>)
    expect(seen).toEqual(['receive a->b'])
    expect(c.textContent).toBe('b')
  })

  it('calls the names without the prefix too, in order', async () => {
    const restore = quiet()
    try {
      const seen: string[] = []
      class C extends Component<{ v: number }> {
        componentWillMount() {
          seen.push('willMount')
        }
        UNSAFE_componentWillMount() {
          seen.push('UNSAFE willMount')
        }
        componentWillReceiveProps(next: { v: number }) {
          seen.push(`receive ${next.v}`)
        }
        UNSAFE_componentWillReceiveProps(next: { v: number }) {
          seen.push(`UNSAFE receive ${next.v}`)
        }
        componentWillUpdate(next: { v: number }) {
          seen.push(`willUpdate ${next.v}`)
        }
        UNSAFE_componentWillUpdate(next: { v: number }) {
          seen.push(`UNSAFE willUpdate ${next.v}`)
        }
        render() {
          return <p>{this.props.v}</p>
        }
      }
      const { render } = await mount(<C v={1} />)
      await render(<C v={2} />)
      expect(seen).toEqual(['willMount', 'UNSAFE willMount', 'receive 2', 'UNSAFE receive 2', 'willUpdate 2', 'UNSAFE willUpdate 2'])
    } finally {
      restore()
    }
  })

  it('calls none of them on a class with getDerivedStateFromProps or getSnapshotBeforeUpdate', async () => {
    const restore = quiet()
    try {
      const seen: string[] = []
      class Old extends Component<{ v: number }> {
        UNSAFE_componentWillMount() {
          seen.push('willMount')
        }
        UNSAFE_componentWillReceiveProps() {
          seen.push('receive')
        }
        UNSAFE_componentWillUpdate() {
          seen.push('willUpdate')
        }
        render() {
          return <p>{this.props.v}</p>
        }
      }
      class Derived extends Old {
        state = {}
        static getDerivedStateFromProps() {
          return null
        }
      }
      class Snap extends Old {
        getSnapshotBeforeUpdate() {
          return null
        }
        componentDidUpdate() {}
      }
      const App = ({ v }: { v: number }) => (
        <>
          <Derived v={v} />
          <Snap v={v} />
        </>
      )
      const { c, render } = await mount(<App v={1} />)
      await render(<App v={2} />)
      expect(c.textContent).toBe('22')
      expect(seen).toEqual([])
    } finally {
      restore()
    }
  })
})
