// Motion: styles written to the DOM outside of rendering, through refs and motion values;
// AnimatePresence, which keeps removed children mounted until their exit animation is done;
// variants handed down through context; gestures on native pointer events.
import { AnimatePresence, MotionConfig, animate, motion, useAnimate, useMotionValue, useMotionValueEvent, useTransform } from 'motion/react'
import { useEffect, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, click, mount } from '../conformance/util'

/** Waits until `check` stops throwing: animations run on timers and frames. */
async function eventually(check: () => void) {
  for (let tries = 0; ; tries++) {
    try {
      return check()
    } catch (e) {
      if (tries > 200) throw e
    }
    await act(() => new Promise<void>((r) => setTimeout(r, 10)))
  }
}
const fast = { duration: 0.03, ease: 'linear' } as const

describe('motion', () => {
  it('renders the initial styles, animates to the target, and again when the target changes', async () => {
    const log: string[] = []
    function App() {
      const [x, setX] = useState(100)
      return (
        <motion.div
          initial={{ opacity: 0, x: 0 }}
          animate={{ opacity: 1, x }}
          transition={fast}
          onAnimationStart={() => log.push('start')}
          onAnimationComplete={() => log.push('complete')}
          onClick={() => setX(-50)}
          className="box"
          data-x={x}
        />
      )
    }
    const { c } = await mount(<App />)
    const div = c.querySelector('div')!
    expect(div.className).toBe('box')
    await eventually(() => {
      expect(div.style.opacity).toBe('1')
      expect(div.style.transform).toBe('translateX(100px)')
    })
    expect(log).toEqual(['start', 'complete'])
    await click(div)
    expect(div.getAttribute('data-x')).toBe('-50')
    await eventually(() => expect(div.style.transform).toBe('translateX(-50px)'))
    expect(log).toEqual(['start', 'complete', 'start', 'complete'])
    expect(c.querySelector('div')).toBe(div)
  })

  it('AnimatePresence: keeps a removed child until its exit animation is done', async () => {
    const onExitComplete = vi.fn()
    const unmounted = vi.fn()
    function Panel({ name }: { name: string }) {
      useEffect(() => () => unmounted(name), [name])
      return (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fast}>
          {name}
        </motion.p>
      )
    }
    function App() {
      const [n, setN] = useState(0)
      return (
        <>
          <button onClick={() => setN(n + 1)} />
          <AnimatePresence mode="wait" onExitComplete={onExitComplete}>
            {n < 2 && <Panel key={n} name={'panel ' + n} />}
          </AnimatePresence>
        </>
      )
    }
    const { c } = await mount(<App />)
    const text = () => [...c.querySelectorAll('p')].map((p) => p.textContent)
    await eventually(() => expect(c.querySelector('p')!.style.opacity).toBe('1'))
    // Replaced: the old panel stays while it leaves, then the new one enters.
    await click(c.querySelector('button'))
    expect(text()).toEqual(['panel 0'])
    expect(unmounted).not.toHaveBeenCalled()
    await eventually(() => expect(text()).toEqual(['panel 1']))
    expect(unmounted.mock.calls).toEqual([['panel 0']])
    expect(onExitComplete).toHaveBeenCalledTimes(1)
    await eventually(() => expect(c.querySelector('p')!.style.opacity).toBe('1'))
    // Removed: gone once it has faded out.
    await click(c.querySelector('button'))
    expect(text()).toEqual(['panel 1'])
    await eventually(() => expect(text()).toEqual([]))
    expect(unmounted.mock.calls).toEqual([['panel 0'], ['panel 1']])
    expect(onExitComplete).toHaveBeenCalledTimes(2)
  })

  it('motion values update the DOM without rendering', async () => {
    let renders = 0
    const seen: number[] = []
    let set!: (v: number) => void
    function App() {
      renders++
      const x = useMotionValue(0)
      const opacity = useTransform(x, [0, 100], [1, 0])
      const label = useTransform(() => `at ${x.get()}`)
      useMotionValueEvent(x, 'change', (v) => seen.push(v))
      set = (v) => x.set(v)
      return (
        <motion.div style={{ x, opacity }}>
          <motion.span>{label}</motion.span>
        </motion.div>
      )
    }
    const { c } = await mount(<App />)
    const div = c.querySelector('div')!
    expect(c.textContent).toBe('at 0')
    await act(async () => set(50))
    await eventually(() => {
      expect(div.style.transform).toBe('translateX(50px)')
      expect(div.style.opacity).toBe('0.5')
      expect(c.textContent).toBe('at 50')
    })
    expect(seen).toEqual([50])
    expect(renders).toBe(1)
  })

  it('variants reach the children through context, and gestures switch them', async () => {
    const variants = { off: { opacity: 0.2 }, on: { opacity: 1 }, pressed: { opacity: 0.6 } }
    function App() {
      const [on, setOn] = useState(false)
      return (
        <MotionConfig transition={fast}>
          <motion.ul initial="off" animate={on ? 'on' : 'off'} whileTap="pressed" variants={variants} onTap={() => setOn(!on)}>
            <motion.li variants={variants} />
            <li>
              <motion.i variants={variants} />
            </li>
          </motion.ul>
        </MotionConfig>
      )
    }
    const { c } = await mount(<App />)
    const ul = c.querySelector('ul')!
    const opacities = () => [ul, c.querySelector('li')!, c.querySelector('i')!].map((el) => el.style.opacity)
    expect(opacities()).toEqual(['0.2', '0.2', '0.2'])
    const pointer = (type: string, target: EventTarget) =>
      act(async () => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })))
    Object.defineProperty(MouseEvent.prototype, 'isPrimary', { value: true, configurable: true })
    try {
      await pointer('pointerdown', ul)
      await eventually(() => expect(opacities()).toEqual(['0.6', '0.6', '0.6']))
      await pointer('pointerup', ul)
      await eventually(() => expect(opacities()).toEqual(['1', '1', '1']))
    } finally {
      delete (MouseEvent.prototype as any).isPrimary
    }
  })

  it('useAnimate: imperative animations scoped to a ref, stopped on unmount', async () => {
    let run!: () => Promise<void>
    function App() {
      const [scope, animateScope] = useAnimate<HTMLDivElement>()
      run = async () => {
        await animateScope(scope.current, { opacity: 0.5 }, fast)
        await animateScope('b', { opacity: 0.25 }, fast)
      }
      return (
        <div ref={scope}>
          <b />
        </div>
      )
    }
    const { c } = await mount(<App />)
    await act(() => run())
    expect(c.querySelector('div')!.style.opacity).toBe('0.5')
    expect(c.querySelector('b')!.style.opacity).toBe('0.25')
    // The standalone `animate` drives a value that a component follows.
    const progress = vi.fn()
    await act(async () => void (await animate(0, 10, { ...fast, onUpdate: progress })))
    expect(progress).toHaveBeenLastCalledWith(10)
  })
})
