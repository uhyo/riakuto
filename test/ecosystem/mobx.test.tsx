// MobX: components that re-render when a reaction says so (an external store with its own
// scheduling), observer on function components and on classes, and reactions disposed on unmount.
import { action, computed, getObserverTree, makeAutoObservable, makeObservable, observable, runInAction } from 'mobx'
import { observer } from 'mobx-react'
import { Observer, observer as liteObserver, useLocalObservable } from 'mobx-react-lite'
import { Component, createRef, forwardRef, memo, useEffect, useImperativeHandle, useState, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { act, click, mount } from '../conformance/util'

class Todos {
  items: { title: string; done: boolean }[] = []
  filter = ''
  constructor() {
    makeAutoObservable(this)
  }
  get left() {
    return this.items.filter((t) => !t.done).length
  }
  add(title: string) {
    this.items.push({ title, done: false })
  }
}

describe('mobx', () => {
  it('observer: re-renders exactly the components that read what changed', async () => {
    const store = new Todos()
    store.add('a')
    store.add('b')
    const renders = { list: 0, item: 0, count: 0, filter: 0 }
    const Item = liteObserver(({ todo }: { todo: Todos['items'][number] }) => {
      renders.item++
      return (
        <li onClick={() => runInAction(() => void (todo.done = !todo.done))}>
          {todo.title}
          {todo.done ? ' ✓' : ''}
        </li>
      )
    })
    const List = liteObserver(() => {
      renders.list++
      return (
        <ul>
          {store.items.map((t) => (
            <Item key={t.title} todo={t} />
          ))}
        </ul>
      )
    })
    const Count = liteObserver(() => (renders.count++, (<b>{store.left} left</b>)))
    const Filter = liteObserver(() => (renders.filter++, (<i>{store.filter}</i>)))
    const { c } = await mount(
      <>
        <List />
        <Count />
        <Filter />
      </>,
    )
    expect(c.textContent).toBe('ab2 left')
    expect(renders).toEqual({ list: 1, item: 2, count: 1, filter: 1 })

    await click(c.querySelector('li'))
    expect(c.textContent).toBe('a ✓b1 left')
    expect(renders).toEqual({ list: 1, item: 3, count: 2, filter: 1 })

    await act(async () => store.add('c'))
    expect(c.textContent).toBe('a ✓bc2 left')
    expect(renders).toEqual({ list: 2, item: 4, count: 3, filter: 1 })

    // One action, many changes, one render; a computed value that stays the same, none.
    await act(async () =>
      runInAction(() => {
        store.items[1].done = true
        store.items[2].done = true
        store.add('d')
        store.filter = 'x'
      }),
    )
    expect(c.textContent).toBe('a ✓b ✓c ✓d1 leftx')
    expect(renders).toEqual({ list: 3, item: 7, count: 4, filter: 2 })
    await act(async () => runInAction(() => store.items[3].title.length))
    expect(renders.count).toBe(4)
  })

  it('useLocalObservable, Observer regions and props read in effects', async () => {
    const effects: number[] = []
    let outerRenders = 0
    const Counter = liteObserver(({ step }: { step: number }) => {
      const state = useLocalObservable(() => ({
        n: 0,
        get double() {
          return this.n * 2
        },
        inc(by: number) {
          this.n += by
        },
      }))
      useEffect(() => void effects.push(state.n), [state.n])
      return <button onClick={() => state.inc(step)}>{state.double}</button>
    })
    const box = observable.box(1)
    function Outer() {
      outerRenders++
      const [step, setStep] = useState(1)
      return (
        <>
          <Counter step={step} />
          <a onClick={() => setStep(step + 1)} />
          <Observer>{() => <i>{box.get()}</i>}</Observer>
        </>
      )
    }
    const { c } = await mount(<Outer />)
    await click(c.querySelector('button'))
    expect(c.querySelector('button')!.textContent).toBe('2')
    await click(c.querySelector('a'))
    await click(c.querySelector('button'))
    expect(c.querySelector('button')!.textContent).toBe('6')
    expect(effects).toEqual([0, 1, 3])
    expect(outerRenders).toBe(2)
    // Only the Observer region follows the box.
    await act(async () => box.set(5))
    expect(c.querySelector('i')!.textContent).toBe('5')
    expect(outerRenders).toBe(2)
  })

  it('stops observing when the component unmounts', async () => {
    const box = observable.box('x')
    const View = liteObserver(() => <p>{box.get()}</p>)
    const { c, render } = await mount(<View />)
    expect(getObserverTree(box).observers).toHaveLength(1)
    await act(async () => box.set('y'))
    expect(c.textContent).toBe('y')
    await render(null)
    expect(getObserverTree(box).observers).toBeUndefined()
  })

  it('observer composes with forwardRef and memo', async () => {
    const box = observable.box(1)
    const Input = liteObserver(
      forwardRef<{ value(): number }, { label: string }>(({ label }, ref) => {
        useImperativeHandle(ref, () => ({ value: () => box.get() }), [])
        return (
          <span>
            {label} {box.get()}
          </span>
        )
      }),
    )
    let renders = 0
    const Plain = memo(liteObserver(() => (renders++, (<u>{box.get()}</u>))))
    const ref = createRef<{ value(): number }>()
    const tree = (label: string) => (
      <>
        <Input ref={ref} label={label} />
        <Plain />
      </>
    )
    const { c, render } = await mount(tree('a'))
    await render(tree('b'))
    expect(c.textContent).toBe('b 11')
    expect(renders).toBe(1)
    await act(async () => box.set(2))
    expect(c.textContent).toBe('b 22')
    expect(ref.current!.value()).toBe(2)
    expect(renders).toBe(2)
  })

  it('observer on a class component: observable state and props, lifecycles, shouldComponentUpdate', async () => {
    const log: string[] = []
    const store = observable({ user: 'ann', other: 0 })
    const Profile = observer(
      class Profile extends Component<{ greeting: string; children?: ReactNode }> {
        clicks = 0
        constructor(props: { greeting: string }) {
          super(props)
          makeObservable(this, { clicks: observable, doubled: computed })
        }
        get doubled() {
          return this.clicks * 2
        }
        get label() {
          return `${this.props.greeting} ${store.user} ${this.doubled}`
        }
        press = action(() => void this.clicks++)
        componentDidMount() {
          log.push('mount')
        }
        componentDidUpdate() {
          log.push('update ' + this.label)
        }
        componentWillUnmount() {
          log.push('unmount')
        }
        render() {
          log.push('render')
          return <button onClick={this.press}>{this.label}</button>
        }
      },
    )
    const { c, render } = await mount(<Profile greeting="hi" />)
    expect(c.textContent).toBe('hi ann 0')
    await click(c.querySelector('button'))
    expect(c.textContent).toBe('hi ann 2')
    await act(async () => runInAction(() => void (store.user = 'bob')))
    expect(c.textContent).toBe('hi bob 2')
    // Not read by render: no update.
    await act(async () => runInAction(() => void store.other++))
    // observer adds a shallow shouldComponentUpdate.
    await render(<Profile greeting="hi" />)
    await render(<Profile greeting="yo" />)
    expect(c.textContent).toBe('yo bob 2')
    await render(null)
    expect(log).toEqual(['render', 'mount', 'render', 'update hi ann 2', 'render', 'update hi bob 2', 'render', 'update yo bob 2', 'unmount'])
    expect(getObserverTree(store, 'user').observers).toBeUndefined()
  })
})
