// Public types of the core API. Names follow `@types/react`, so code written against React's
// types compiles against riakuto after changing the import. What is missing is what riakuto does
// not have: class components and everything that only exists for them.
import type { IntrinsicElements as DOMIntrinsicElements } from './dom-types.js'

// ---------------------------------------------------------------------------------------------
// Elements and nodes
// ---------------------------------------------------------------------------------------------

export type Key = string | number | bigint

/** Anything usable as a component: a function, or one of the objects made by `memo`, `lazy`, `createContext`. */
export type JSXElementConstructor<P> = (props: P) => ReactNode | Promise<ReactNode>

export interface ReactElement<
  P = unknown,
  T extends string | JSXElementConstructor<any> = string | JSXElementConstructor<any>,
> {
  type: T
  props: P
  key: string | null
}

export interface ReactPortal {
  key: string | null
  children: ReactNode
}

type AwaitedReactNode = ReactElement | string | number | bigint | Iterable<ReactNode> | ReactPortal | boolean | null | undefined
/** Everything that can be rendered. A promise suspends until it resolves to a node. */
export type ReactNode = AwaitedReactNode | Promise<AwaitedReactNode>

export interface Attributes {
  key?: Key | null | undefined
}
export interface RefAttributes<T> extends Attributes {
  ref?: Ref<T> | undefined
}

// ---------------------------------------------------------------------------------------------
// Refs
// ---------------------------------------------------------------------------------------------

export interface RefObject<T> {
  current: T
}
/** @deprecated Use {@link RefObject}. */
export type MutableRefObject<T> = RefObject<T>
/** May return a cleanup function; when it does, it is not called with `null` on detach. */
export type RefCallback<T> = { bivarianceHack(instance: T | null): void | (() => void) }['bivarianceHack']
export type Ref<T> = RefCallback<T> | RefObject<T | null> | null
export type ForwardedRef<T> = RefCallback<T> | RefObject<T | null> | null

// ---------------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------------

export interface FunctionComponent<P = {}> {
  (props: P): ReactNode | Promise<ReactNode>
  displayName?: string | undefined
}
export type FC<P = {}> = FunctionComponent<P>
/** riakuto has no class components, so this is the same as {@link FunctionComponent}. */
export type ComponentType<P = {}> = FunctionComponent<P>

/** A component that is not a function at runtime (`memo`, `lazy`, contexts, `Fragment`, ...). */
export interface ExoticComponent<P = {}> {
  (props: P): ReactNode
  readonly $$typeof: symbol
}
export interface NamedExoticComponent<P = {}> extends ExoticComponent<P> {
  displayName?: string | undefined
}

export type ElementType<P = any, Tag extends keyof JSX.IntrinsicElements = keyof JSX.IntrinsicElements> =
  | { [K in Tag]: P extends JSX.IntrinsicElements[K] ? K : never }[Tag]
  | ComponentType<P>

export type PropsWithChildren<P = unknown> = P & { children?: ReactNode | undefined }
export type PropsWithoutRef<P> = P extends any ? ('ref' extends keyof P ? Omit<P, 'ref'> : P) : P
export type PropsWithRef<P> = P

export type ComponentProps<T extends keyof JSX.IntrinsicElements | JSXElementConstructor<any>> =
  T extends JSXElementConstructor<infer P> ? P : T extends keyof JSX.IntrinsicElements ? JSX.IntrinsicElements[T] : {}
/** `ref` is a regular prop, so this is the same as {@link ComponentProps}. */
export type ComponentPropsWithRef<T extends keyof JSX.IntrinsicElements | JSXElementConstructor<any>> = ComponentProps<T>
export type ComponentPropsWithoutRef<T extends keyof JSX.IntrinsicElements | JSXElementConstructor<any>> = PropsWithoutRef<
  ComponentProps<T>
>
/** The type a `ref` to `T` receives. */
export type ComponentRef<T extends keyof JSX.IntrinsicElements | JSXElementConstructor<any>> =
  ComponentProps<T> extends RefAttributes<infer R> ? R : never
/** @deprecated Use {@link ComponentRef}. */
export type ElementRef<T extends keyof JSX.IntrinsicElements | JSXElementConstructor<any>> = ComponentRef<T>

export type MemoExoticComponent<T extends JSXElementConstructor<any>> = NamedExoticComponent<ComponentProps<T>> & {
  readonly type: T
}
export type LazyExoticComponent<T extends JSXElementConstructor<any>> = ExoticComponent<ComponentProps<T>>

export interface ForwardRefRenderFunction<T, P = {}> {
  (props: P, ref: ForwardedRef<T>): ReactNode
  displayName?: string | undefined
}
/** What `forwardRef` returns. In riakuto this is a plain function component that reads `props.ref`. */
export interface ForwardRefExoticComponent<P> {
  (props: P): ReactNode
  displayName?: string | undefined
}

export interface SuspenseProps {
  children?: ReactNode | undefined
  /** Shown while the content is waiting for data. */
  fallback?: ReactNode
  name?: string | undefined
}
export interface ActivityProps {
  children?: ReactNode | undefined
  /**
   * `'hidden'`: the content is not shown and its effects are cleaned up, but it keeps its state,
   * and it is rendered when there is nothing else to do. Default: `'visible'`.
   */
  mode?: 'hidden' | 'visible' | undefined
  name?: string | undefined
}
/** A part of a view transition, as the browser draws it: `::view-transition-old(name)` and the like. */
export interface ViewTransitionPseudoElement {
  animate(keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions): Animation
  getAnimations(): Animation[]
  getComputedStyle(): CSSStyleDeclaration
}
/** What the `ref` of a `<Fragment>` is given: it does to the elements in the Fragment what an element does to itself. */
export interface FragmentInstance {
  blur(): void
  focus(focusOptions?: FocusOptions | undefined): void
  focusLast(focusOptions?: FocusOptions | undefined): void
  observeUsing(observer: IntersectionObserver | ResizeObserver): void
  unobserveUsing(observer: IntersectionObserver | ResizeObserver): void
  getClientRects(): Array<DOMRect>
  getRootNode(getRootNodeOptions?: GetRootNodeOptions | undefined): Node | FragmentInstance
  compareDocumentPosition(otherNode: Node): number
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, optionsOrUseCapture?: boolean | AddEventListenerOptions): void
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, optionsOrUseCapture?: boolean | EventListenerOptions): void
  dispatchEvent(event: Event): boolean
  scrollIntoView(alignToTop?: boolean): void
}
export interface FragmentProps {
  children?: ReactNode | undefined
  ref?: Ref<FragmentInstance> | undefined
}
/** What the `ref` and the events of a `<ViewTransition>` are given. */
export interface ViewTransitionInstance {
  /** The `view-transition-name` of its first element: the `name` it was given, or one of its own. */
  name: string
  group: ViewTransitionPseudoElement
  imagePair: ViewTransitionPseudoElement
  old: ViewTransitionPseudoElement
  new: ViewTransitionPseudoElement
}
/** A `view-transition-class`, or one for each type of transition (`addTransitionType`), and a `default`. */
export type ViewTransitionClassPerType = Record<'default' | (string & {}), 'none' | 'auto' | (string & {})>
export type ViewTransitionClass = ViewTransitionClassPerType | ViewTransitionClassPerType[string]
type ViewTransitionEvent = (instance: ViewTransitionInstance, types: Array<string>) => void | (() => void)
export interface ViewTransitionProps {
  children?: ReactNode | undefined
  /**
   * The `view-transition-name` of the element in it. More than one element get `name`, `name_1`,
   * `name_2`, and so on. Default: `'auto'`, a name of its own. With a name, it is shared with a
   * `<ViewTransition>` of that name that is removed in the same commit.
   */
  name?: 'auto' | (string & {}) | undefined
  /** The `view-transition-class` of its elements. `'none'` in any of the four below: no animation of that kind. */
  default?: ViewTransitionClass | undefined
  /** The class when it is new: the outermost in content that is added, with no element around it. */
  enter?: ViewTransitionClass | undefined
  /** The class when it goes: the outermost in content that is removed, with no element around it. */
  exit?: ViewTransitionClass | undefined
  /** The class when something inside of it changes, or it moves or has another size. */
  update?: ViewTransitionClass | undefined
  /** The class when it takes the place of one with the same `name`, or is the one that is replaced. */
  share?: ViewTransitionClass | undefined
  /** Called when the animation is about to start. What it returns is called when it has finished. */
  onEnter?: ViewTransitionEvent
  onExit?: ViewTransitionEvent
  onUpdate?: ViewTransitionEvent
  /** Called on the one that is replaced. */
  onShare?: ViewTransitionEvent
  ref?: Ref<ViewTransitionInstance> | undefined
}
export interface ErrorBoundaryProps {
  children?: ReactNode | undefined
  /**
   * Shown instead of the content after an error. A function receives the error, a `reset` that
   * retries the content, and where the error was thrown.
   */
  fallback?: ReactNode | ((error: unknown, reset: () => void, info: ErrorInfo) => ReactNode)
  onError?: ((error: unknown, info: ErrorInfo) => void) | undefined
}
export type ProfilerOnRenderCallback = (
  id: string,
  phase: 'mount' | 'update' | 'nested-update',
  actualDuration: number,
  baseDuration: number,
  startTime: number,
  commitTime: number,
) => void
/** Accepted for compatibility: riakuto does not measure renders, so `onRender` is never called. */
export interface ProfilerProps {
  children?: ReactNode | undefined
  id: string
  onRender: ProfilerOnRenderCallback
}
export interface ErrorInfo {
  /**
   * Where the error was thrown: a line `    at Name` for each component, host element and Suspense
   * boundary, from the inside out. An empty string in a production build.
   */
  componentStack?: string | null
}

// ---------------------------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------------------------

export interface ProviderProps<T> {
  value: T
  children?: ReactNode | undefined
}
export interface ConsumerProps<T> {
  children: (value: T) => ReactNode
}
export type Provider<T> = ExoticComponent<ProviderProps<T>>
export type Consumer<T> = ExoticComponent<ConsumerProps<T>>
/** A context is its own provider: `<Ctx value={...}>`. */
export interface Context<T> extends Provider<T> {
  Provider: Provider<T>
  Consumer: Consumer<T>
  displayName?: string | undefined
}
export type ContextType<C extends Context<any>> = C extends Context<infer T> ? T : never

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

export type SetStateAction<S> = S | ((prevState: S) => S)
export type Dispatch<A> = (value: A) => void
export type DispatchWithoutAction = () => void
export type AnyActionArg = [] | [any]
export type ActionDispatch<ActionArg extends AnyActionArg> = (...args: ActionArg) => void
export type Reducer<S, A> = (prevState: S, action: A) => S
export type DependencyList = readonly unknown[]
export type EffectCallback = () => void | (() => void)

export type Usable<T> = PromiseLike<T> | Context<T>
declare const browserUsable: unique symbol
/** What `browser()` returns: `use` of it renders the component in the browser only. */
export interface BrowserUsable {
  readonly [browserUsable]: never
}

export type TransitionFunction = () => void | Promise<void>
export type TransitionStartFunction = (callback: TransitionFunction) => void

// ---------------------------------------------------------------------------------------------
// Roots
// ---------------------------------------------------------------------------------------------

export interface Root {
  render(children: ReactNode): void
  unmount(): void
}
/** Anything `createRoot` can render into. */
export type Container = Element | DocumentFragment

export interface RootOptions {
  /** Starts the ids of `useId`, which have to be unique in the document: for a page with more than one root. */
  identifierPrefix?: string
  /** An error that no `<ErrorBoundary>` caught, in place of reporting it as the browser reports an uncaught error. */
  onUncaughtError?: ((error: unknown, errorInfo: ErrorInfo) => void) | undefined
  /** An error that an `<ErrorBoundary>` caught, in place of writing it with `console.error`. */
  onCaughtError?: ((error: unknown, errorInfo: ErrorInfo) => void) | undefined
  /** Something went wrong that the render got over: with `hydrateRoot`, markup of the server that is not what the client renders. */
  onRecoverableError?: ((error: unknown, errorInfo: ErrorInfo) => void) | undefined
}

export interface HydrateRootOptions extends RootOptions {
  /** What `identifierPrefix` was on the server, so that `useId` gives the same ids. */
  identifierPrefix?: string
  /** The `formState` that the server rendered with, for `useActionState`. */
  formState?: ReactFormState | null
}

/**
 * What a Server Action that the browser sent by itself gave back, as the server of React Server
 * Components decodes it (`decodeFormState`): the state, and what says which `useActionState` it is for.
 */
export type ReactFormState = [state: unknown, key: string, referenceId: string, boundArgsLength: number]

// ---------------------------------------------------------------------------------------------
// JSX
// ---------------------------------------------------------------------------------------------

export namespace JSX {
  export type ElementType = string | JSXElementConstructor<any>
  export interface Element extends ReactElement<any, any> {}
  export interface ElementChildrenAttribute {
    children: {}
  }
  export interface IntrinsicAttributes extends Attributes {}
  export interface IntrinsicElements extends DOMIntrinsicElements {}
}
