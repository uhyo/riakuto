// Custom elements are declared by augmenting `JSX.IntrinsicElements`.
import type { HTMLAttributes, RefAttributes } from 'riakuto'

declare module 'riakuto' {
  namespace JSX {
    interface IntrinsicElements {
      'my-counter': HTMLAttributes<HTMLElement> & RefAttributes<HTMLElement> & { step?: number }
    }
  }
}

export const custom = (
  <>
    <my-counter step={2} className="c" ref={(el) => void el?.focus()} />
    {/* @ts-expect-error step is a number */}
    <my-counter step="2" />
    {/* @ts-expect-error not declared */}
    <my-other />
  </>
)
