// Keeps riakuto's JSX tables in step with the installed `@types/react`: same elements, and every
// prop React accepts on an element is accepted by riakuto, except the ones listed here on purpose.
// When `@types/react` gains an attribute, this file stops compiling until riakuto has it too.
import type * as React from 'react'
import type { JSX } from 'riakuto'
import type { Equal, Expect } from './helpers'

type R = React.JSX.IntrinsicElements
type K = JSX.IntrinsicElements

/** Props of React that riakuto deliberately does not have. */
type Unsupported =
  // Hydration is not implemented, and riakuto does not warn about contentEditable children.
  | 'suppressHydrationWarning'
  | 'suppressContentEditableWarning'

type MissingProps = { [T in keyof R]: T extends keyof K ? Exclude<keyof R[T], keyof K[T] | Unsupported> : never }[keyof R]
/** Props riakuto has and React lacks: `Capture` variants of the events React only delivers on the target. */
type ExtraProps = { [T in keyof K]: T extends keyof R ? Exclude<keyof K[T], keyof R[T]> : never }[keyof K]

export type Checks = [
  // Tags with a dash are custom elements declared by other files of this suite.
  Expect<Equal<keyof R, Exclude<keyof K, `${string}-${string}`>>>,
  Expect<Equal<MissingProps, never>>,
  Expect<
    Equal<
      ExtraProps,
      | 'onMouseEnterCapture'
      | 'onMouseLeaveCapture'
      | 'onPointerEnterCapture'
      | 'onPointerLeaveCapture'
      | 'onToggleCapture'
      | 'onBeforeToggleCapture'
    >
  >,
]
