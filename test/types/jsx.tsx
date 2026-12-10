// Intrinsic elements: attributes, events, styles.
import { useState } from 'riakuto'
import type {
  CSSProperties,
  ChangeEvent,
  ComponentProps,
  FormEvent,
  HTMLAttributes,
  InputHTMLAttributes,
  KeyboardEvent,
  MouseEvent,
  MouseEventHandler,
  ReactNode,
  SVGProps,
} from 'riakuto'
import { accepts, is } from './helpers'
import type { Equal, Expect } from './helpers'

// --- attributes -------------------------------------------------------------------------------
const attributes = (
  <div id="a" className="b" hidden tabIndex={-1} role="dialog" aria-modal="true" aria-hidden data-anything={1} key={1}>
    <a href="/" target="_blank" rel="noreferrer" download>
      link
    </a>
    <img src="a.png" alt="" loading="lazy" width={10} height="10" />
    <label htmlFor="i">name</label>
    <input id="i" type="email" value="v" readOnly maxLength={3} autoFocus defaultChecked />
    <select multiple value={['a', 'b']}>
      <option value="a">a</option>
    </select>
    <textarea rows={3} defaultValue="x" />
    <button type="submit" disabled popoverTarget="p" />
    <table>
      <tbody>
        <tr>
          <td colSpan={2} />
        </tr>
      </tbody>
    </table>
    <p dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} />
    <span>
      {1} {1n} {'s'} {null} {undefined} {false} {[1, <i key="a" />]}
    </span>
  </div>
)
const errors = (
  <>
    {/* @ts-expect-error unknown element */}
    <nope />
    {/* @ts-expect-error unknown attribute */}
    <div nope="1" />
    {/* @ts-expect-error React's name is className */}
    <div class="a" />
    {/* @ts-expect-error href belongs to anchors */}
    <div href="/" />
    {/* @ts-expect-error tabIndex is a number */}
    <div tabIndex="0" />
    {/* @ts-expect-error not a button type */}
    <button type="link" />
    {/* @ts-expect-error not a role value for aria-modal */}
    <div aria-modal="yes" />
    {/* @ts-expect-error hydration corrects a text that differs without a warning, so there is none to suppress */}
    <div suppressHydrationWarning />
  </>
)

// --- events -----------------------------------------------------------------------------------
// Handlers get the native event, with `currentTarget` typed as the element.
const events = (
  <>
    <button
      onClick={(e) => {
        accepts<HTMLButtonElement>()(e.currentTarget)
        is<number>()(e.clientX)
        e.preventDefault()
        // The native event is a real MouseEvent, so it can go wherever the DOM expects one.
        const native: globalThis.MouseEvent = e
        void native
        // @ts-expect-error there is no synthetic event wrapper
        e.nativeEvent
      }}
      onClickCapture={(e) => is<boolean>()(e.shiftKey)}
      onPointerDown={(e) => is<number>()(e.pointerId)}
      onGotPointerCaptureCapture={(e) => is<number>()(e.pointerId)}
      onMouseEnter={(e) => is<EventTarget | null>()(e.relatedTarget)}
    />
    <input
      onChange={(e) => {
        is<string>()(e.target.value)
        is<boolean>()(e.currentTarget.checked)
      }}
      onInput={(e) => is<string | null>()(e.data)}
      onKeyDown={(e) => is<string>()(e.key)}
      onFocus={(e) => is<string>()(e.target.value)}
      onBlur={(e) => accepts<Element | null>()(e.relatedTarget)}
      onPaste={(e) => is<DataTransfer | null>()(e.clipboardData)}
    />
    <select onChange={(e) => is<string>()(e.target.value)} />
    <textarea onChange={(e) => is<number>()(e.target.selectionStart)} />
    <form
      onSubmit={(e) => {
        accepts<HTMLFormElement>()(e.currentTarget)
        is<HTMLElement | null>()(e.submitter)
      }}
      onReset={(e) => e.currentTarget.reset()}
    />
    <div
      onScroll={(e) => is<number>()(e.currentTarget.scrollTop)}
      onWheel={(e) => is<number>()(e.deltaY)}
      onTouchStart={(e) => is<TouchList>()(e.touches)}
      onDrop={(e) => is<DataTransfer | null>()(e.dataTransfer)}
      onAnimationEnd={(e) => is<string>()(e.animationName)}
      onTransitionEnd={(e) => is<string>()(e.propertyName)}
      onToggle={(e) => is<string>()(e.newState)}
    />
    <video onTimeUpdate={(e) => is<number>()(e.currentTarget.currentTime)} onEnded={() => {}} />
    {/* @ts-expect-error a handler is a function */}
    <button onClick="alert(1)" />
    {/* @ts-expect-error not an event */}
    <button onNope={() => {}} />
    {/* @ts-expect-error a keyboard handler does not fit a mouse event */}
    <button onClick={(e: KeyboardEvent) => e.key} />
  </>
)

// The named event types can be used for handlers declared on their own.
const onClick: MouseEventHandler<HTMLButtonElement> = (e) => accepts<HTMLButtonElement>()(e.currentTarget)
const onChange = (e: ChangeEvent<HTMLInputElement>) => e.target.value
const onSubmit = (e: FormEvent<HTMLFormElement>) => e.preventDefault()
const onMove = (e: MouseEvent<HTMLDivElement>) => e.clientX + e.currentTarget.offsetLeft
const named = (
  <form onSubmit={onSubmit}>
    <button onClick={onClick} />
    <input onChange={onChange} />
    <div onMouseMove={onMove} />
    {/* @ts-expect-error the handler expects an input */}
    <select onChange={onChange} />
  </form>
)

// --- form actions -----------------------------------------------------------------------------
const actions = (
  <form action={async (data) => void is<FormData>()(data)}>
    <button formAction={(data) => void data.get('a')} />
    <input type="submit" formAction="/url" />
    {/* @ts-expect-error an action receives FormData */}
    <button formAction={(n: number) => void n} />
  </form>
)
const plainAction = <form action="/search" method="get" />

// --- styles -----------------------------------------------------------------------------------
const style: CSSProperties = {
  color: 'red',
  fontSize: 12,
  flexGrow: 1,
  WebkitLineClamp: 2,
  '--accent': '#f00',
  '--size': 4,
  display: undefined,
}
const styles = (
  <>
    <div style={style} />
    <div style={{ marginTop: 4, backgroundColor: 'blue' }} />
    {/* @ts-expect-error not a CSS property */}
    <div style={{ colour: 'red' }} />
    {/* @ts-expect-error not a CSS value */}
    <div style={{ color: true }} />
    {/* @ts-expect-error cssText is not a style property */}
    <div style={{ cssText: 'color: red' }} />
  </>
)

// --- SVG and MathML ---------------------------------------------------------------------------
const Icon = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg" {...props}>
    <circle cx={5} cy="5" r={4} strokeWidth={2} fill="none" onClick={(e) => accepts<SVGCircleElement>()(e.currentTarget)} />
    <path d="M0 0" strokeLinecap="round" />
    {/* @ts-expect-error not a linecap */}
    <path strokeLinecap="pointy" />
  </svg>
)

// --- composing props --------------------------------------------------------------------------
interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: ReactNode
}
function Field({ label, ...rest }: FieldProps) {
  return (
    <label>
      {label}
      <input {...rest} />
    </label>
  )
}
function Box(props: ComponentProps<'div'> & { pad?: number }) {
  const { pad, ...rest } = props
  return <div {...rest} style={{ padding: pad }} />
}
function Toggle(props: HTMLAttributes<HTMLElement>) {
  const [on, setOn] = useState(false)
  return <span {...props} aria-pressed={on} onClick={() => setOn(!on)} />
}
const composed = (
  <>
    <Field label="x" type="number" min={0} onChange={(e) => e.target.valueAsNumber} />
    <Box pad={2} id="b" ref={(el) => is<HTMLDivElement | null>()(el)} />
    <Toggle title="t" />
    <Icon width={10} />
    {/* @ts-expect-error label is required */}
    <Field />
  </>
)

type _Checks = [
  Expect<Equal<ComponentProps<'input'>['onChange'], InputHTMLAttributes<HTMLInputElement>['onChange']>>,
  Expect<Equal<ComponentProps<'svg'>, SVGProps<SVGSVGElement>>>,
]

export { attributes, errors, events, named, actions, plainAction, styles, composed }
