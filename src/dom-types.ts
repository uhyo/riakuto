// Types of DOM elements in JSX: events, attributes and the intrinsic element table.
//
// riakuto has no synthetic event system, so handlers receive the browser's own event. The event
// types below carry React's names (`MouseEvent<T>`, `ChangeEvent<T>`, ...) so code written against
// `@types/react` keeps compiling, but each one is the native event with `currentTarget` narrowed.
//
// The attribute tables (from `AriaAttributes` down) are derived from `@types/react`:
//   MIT License. Copyright (c) Microsoft Corporation.
//   https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/react
// test/types/react-parity.ts checks them against the installed `@types/react`.
import type { ReactNode, RefAttributes } from './types.js'

type NativeEvent = globalThis.Event
type NativeAnimationEvent = globalThis.AnimationEvent
type NativeClipboardEvent = globalThis.ClipboardEvent
type NativeCompositionEvent = globalThis.CompositionEvent
type NativeDragEvent = globalThis.DragEvent
type NativeFocusEvent = globalThis.FocusEvent
type NativeInputEvent = globalThis.InputEvent
type NativeKeyboardEvent = globalThis.KeyboardEvent
type NativeMouseEvent = globalThis.MouseEvent
type NativePointerEvent = globalThis.PointerEvent
type NativeSubmitEvent = globalThis.SubmitEvent
type NativeToggleEvent = globalThis.ToggleEvent
type NativeTouchEvent = globalThis.TouchEvent
type NativeTransitionEvent = globalThis.TransitionEvent
type NativeUIEvent = globalThis.UIEvent
type NativeWheelEvent = globalThis.WheelEvent

type Booleanish = boolean | 'true' | 'false'
type CrossOrigin = 'anonymous' | 'use-credentials' | '' | undefined

// ---------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------

/** The native event `E`, as seen by a handler attached to an element of type `T`. */
export type SyntheticEvent<T = Element, E = NativeEvent> = E & { readonly currentTarget: EventTarget & T }

export type ClipboardEvent<T = Element> = SyntheticEvent<T, NativeClipboardEvent>
export type CompositionEvent<T = Element> = SyntheticEvent<T, NativeCompositionEvent>
export type DragEvent<T = Element> = SyntheticEvent<T, NativeDragEvent>
export type PointerEvent<T = Element> = SyntheticEvent<T, NativePointerEvent>
export type FocusEvent<Target = Element, RelatedTarget = Element> = SyntheticEvent<Target, NativeFocusEvent> & {
  readonly relatedTarget: (EventTarget & RelatedTarget) | null
  readonly target: EventTarget & Target
}
export type FormEvent<T = Element> = SyntheticEvent<T>
export type InvalidEvent<T = Element> = SyntheticEvent<T>
/** `onChange` fires on the element that was edited, so `target` is typed like `currentTarget`. */
export type ChangeEvent<CurrentTarget = Element, _Target = Element> = SyntheticEvent<CurrentTarget> & {
  readonly target: EventTarget & CurrentTarget
}
export type InputEvent<T = Element> = SyntheticEvent<T, NativeInputEvent>
export type KeyboardEvent<T = Element> = SyntheticEvent<T, NativeKeyboardEvent>
export type MouseEvent<T = Element, E = NativeMouseEvent> = SyntheticEvent<T, E>
export type SubmitEvent<T = Element> = SyntheticEvent<T, NativeSubmitEvent>
export type TouchEvent<T = Element> = SyntheticEvent<T, NativeTouchEvent>
export type UIEvent<T = Element, E = NativeUIEvent> = SyntheticEvent<T, E>
export type WheelEvent<T = Element> = SyntheticEvent<T, NativeWheelEvent>
export type AnimationEvent<T = Element> = SyntheticEvent<T, NativeAnimationEvent>
export type ToggleEvent<T = Element> = SyntheticEvent<T, NativeToggleEvent>
export type TransitionEvent<T = Element> = SyntheticEvent<T, NativeTransitionEvent>

// Declared as a method so that handlers are compared bivariantly, as in `@types/react`.
export type EventHandler<E> = { bivarianceHack(event: E): void }['bivarianceHack']
export type ReactEventHandler<T = Element> = EventHandler<SyntheticEvent<T>>
export type ClipboardEventHandler<T = Element> = EventHandler<ClipboardEvent<T>>
export type CompositionEventHandler<T = Element> = EventHandler<CompositionEvent<T>>
export type DragEventHandler<T = Element> = EventHandler<DragEvent<T>>
export type FocusEventHandler<T = Element> = EventHandler<FocusEvent<T>>
export type FormEventHandler<T = Element> = EventHandler<FormEvent<T>>
export type ChangeEventHandler<CurrentTarget = Element, Target = Element> = EventHandler<ChangeEvent<CurrentTarget, Target>>
export type InputEventHandler<T = Element> = EventHandler<InputEvent<T>>
export type KeyboardEventHandler<T = Element> = EventHandler<KeyboardEvent<T>>
export type MouseEventHandler<T = Element> = EventHandler<MouseEvent<T>>
export type SubmitEventHandler<T = Element> = EventHandler<SubmitEvent<T>>
export type TouchEventHandler<T = Element> = EventHandler<TouchEvent<T>>
export type PointerEventHandler<T = Element> = EventHandler<PointerEvent<T>>
export type UIEventHandler<T = Element> = EventHandler<UIEvent<T>>
export type WheelEventHandler<T = Element> = EventHandler<WheelEvent<T>>
export type AnimationEventHandler<T = Element> = EventHandler<AnimationEvent<T>>
export type ToggleEventHandler<T = Element> = EventHandler<ToggleEvent<T>>
export type TransitionEventHandler<T = Element> = EventHandler<TransitionEvent<T>>

/** Handler prop name to the event it receives. Every entry also exists as `<name>Capture`. */
interface EventMap<T> {
  onCopy: ClipboardEvent<T>
  onCut: ClipboardEvent<T>
  onPaste: ClipboardEvent<T>
  onCompositionEnd: CompositionEvent<T>
  onCompositionStart: CompositionEvent<T>
  onCompositionUpdate: CompositionEvent<T>
  onFocus: FocusEvent<T>
  onBlur: FocusEvent<T>
  onChange: ChangeEvent<T>
  onBeforeInput: InputEvent<T>
  onInput: InputEvent<T>
  onReset: SyntheticEvent<T>
  onSubmit: SubmitEvent<T>
  onInvalid: SyntheticEvent<T>
  onLoad: SyntheticEvent<T>
  onError: SyntheticEvent<T>
  onKeyDown: KeyboardEvent<T>
  onKeyPress: KeyboardEvent<T>
  onKeyUp: KeyboardEvent<T>
  onAbort: SyntheticEvent<T>
  onCanPlay: SyntheticEvent<T>
  onCanPlayThrough: SyntheticEvent<T>
  onDurationChange: SyntheticEvent<T>
  onEmptied: SyntheticEvent<T>
  onEncrypted: SyntheticEvent<T>
  onEnded: SyntheticEvent<T>
  onLoadedData: SyntheticEvent<T>
  onLoadedMetadata: SyntheticEvent<T>
  onLoadStart: SyntheticEvent<T>
  onPause: SyntheticEvent<T>
  onPlay: SyntheticEvent<T>
  onPlaying: SyntheticEvent<T>
  onProgress: SyntheticEvent<T>
  onRateChange: SyntheticEvent<T>
  onSeeked: SyntheticEvent<T>
  onSeeking: SyntheticEvent<T>
  onStalled: SyntheticEvent<T>
  onSuspend: SyntheticEvent<T>
  onTimeUpdate: SyntheticEvent<T>
  onVolumeChange: SyntheticEvent<T>
  onWaiting: SyntheticEvent<T>
  onAuxClick: MouseEvent<T>
  onClick: MouseEvent<T>
  onContextMenu: MouseEvent<T>
  onDoubleClick: MouseEvent<T>
  onDrag: DragEvent<T>
  onDragEnd: DragEvent<T>
  onDragEnter: DragEvent<T>
  onDragExit: DragEvent<T>
  onDragLeave: DragEvent<T>
  onDragOver: DragEvent<T>
  onDragStart: DragEvent<T>
  onDrop: DragEvent<T>
  onMouseDown: MouseEvent<T>
  onMouseEnter: MouseEvent<T>
  onMouseLeave: MouseEvent<T>
  onMouseMove: MouseEvent<T>
  onMouseOut: MouseEvent<T>
  onMouseOver: MouseEvent<T>
  onMouseUp: MouseEvent<T>
  onSelect: SyntheticEvent<T>
  onTouchCancel: TouchEvent<T>
  onTouchEnd: TouchEvent<T>
  onTouchMove: TouchEvent<T>
  onTouchStart: TouchEvent<T>
  onPointerDown: PointerEvent<T>
  onPointerMove: PointerEvent<T>
  onPointerUp: PointerEvent<T>
  onPointerCancel: PointerEvent<T>
  onPointerEnter: PointerEvent<T>
  onPointerLeave: PointerEvent<T>
  onPointerOver: PointerEvent<T>
  onPointerOut: PointerEvent<T>
  onGotPointerCapture: PointerEvent<T>
  onLostPointerCapture: PointerEvent<T>
  onScroll: UIEvent<T>
  onScrollEnd: UIEvent<T>
  onWheel: WheelEvent<T>
  onAnimationStart: AnimationEvent<T>
  onAnimationEnd: AnimationEvent<T>
  onAnimationIteration: AnimationEvent<T>
  onToggle: ToggleEvent<T>
  onBeforeToggle: ToggleEvent<T>
  onTransitionCancel: TransitionEvent<T>
  onTransitionEnd: TransitionEvent<T>
  onTransitionRun: TransitionEvent<T>
  onTransitionStart: TransitionEvent<T>
}
type EventHandlers<T> = { [K in keyof EventMap<T>]?: EventHandler<EventMap<T>[K]> | undefined } & {
  [K in keyof EventMap<T> as `${K}Capture`]?: EventHandler<EventMap<T>[K]> | undefined
}

export interface DOMAttributes<T> extends EventHandlers<T> {
  children?: ReactNode | undefined
  dangerouslySetInnerHTML?: { __html: string } | undefined
  /** No warning in a development build when the server rendered other attributes or another text for this element; the text of the server stays. */
  suppressHydrationWarning?: boolean | undefined
}

// ---------------------------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------------------------

type Style = HTMLElement['style']
type StyleValue = string | number | null | undefined
type StyleName = { [K in keyof Style]: K extends string ? (Style[K] extends string ? K : never) : never }[keyof Style]
type StyleProperties = {
  [K in Exclude<StyleName, 'cssText'> as K | (K extends `webkit${infer R}` ? `Webkit${R}` : never)]?: StyleValue
}
/**
 * A `style` object. Property names come from the DOM's own style declaration, so they follow the
 * installed TypeScript `lib.dom`. Numbers get a `px` suffix where the property takes a length.
 */
export interface CSSProperties extends StyleProperties {
  /** Custom properties. */
  [name: `--${string}`]: StyleValue
}

/** Props shared by `<form action>` and `formAction`: a URL, or a function to run as an action. */
type FormAction = string | ((formData: FormData) => void | Promise<void>) | undefined

// ---------------------------------------------------------------------------------------------
// Props of intrinsic elements
// ---------------------------------------------------------------------------------------------

/** `key` and `ref`. The name is React's; riakuto has no classes. */
export interface ClassAttributes<T> extends RefAttributes<T> {}
export interface HTMLProps<T> extends AllHTMLAttributes<T>, ClassAttributes<T> {}
export type DetailedHTMLProps<E extends HTMLAttributes<T>, T> = ClassAttributes<T> & E
export interface SVGProps<T> extends SVGAttributes<T>, ClassAttributes<T> {}
export interface SVGLineElementAttributes<T> extends SVGProps<T> {}
export interface SVGTextElementAttributes<T> extends SVGProps<T> {}

export interface AriaAttributes {
  'aria-activedescendant'?: string | undefined
  'aria-atomic'?: Booleanish | undefined
  'aria-autocomplete'?: 'none' | 'inline' | 'list' | 'both' | undefined
  'aria-braillelabel'?: string | undefined
  'aria-brailleroledescription'?: string | undefined
  'aria-busy'?: Booleanish | undefined
  'aria-checked'?: boolean | 'false' | 'mixed' | 'true' | undefined
  'aria-colcount'?: number | undefined
  'aria-colindex'?: number | undefined
  'aria-colindextext'?: string | undefined
  'aria-colspan'?: number | undefined
  'aria-controls'?: string | undefined
  'aria-current'?: boolean | 'false' | 'true' | 'page' | 'step' | 'location' | 'date' | 'time' | undefined
  'aria-describedby'?: string | undefined
  'aria-description'?: string | undefined
  'aria-details'?: string | undefined
  'aria-disabled'?: Booleanish | undefined
  'aria-dropeffect'?: 'none' | 'copy' | 'execute' | 'link' | 'move' | 'popup' | undefined
  'aria-errormessage'?: string | undefined
  'aria-expanded'?: Booleanish | undefined
  'aria-flowto'?: string | undefined
  'aria-grabbed'?: Booleanish | undefined
  'aria-haspopup'?: boolean | 'false' | 'true' | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | undefined
  'aria-hidden'?: Booleanish | undefined
  'aria-invalid'?: boolean | 'false' | 'true' | 'grammar' | 'spelling' | undefined
  'aria-keyshortcuts'?: string | undefined
  'aria-label'?: string | undefined
  'aria-labelledby'?: string | undefined
  'aria-level'?: number | undefined
  'aria-live'?: 'off' | 'assertive' | 'polite' | undefined
  'aria-modal'?: Booleanish | undefined
  'aria-multiline'?: Booleanish | undefined
  'aria-multiselectable'?: Booleanish | undefined
  'aria-orientation'?: 'horizontal' | 'vertical' | undefined
  'aria-owns'?: string | undefined
  'aria-placeholder'?: string | undefined
  'aria-posinset'?: number | undefined
  'aria-pressed'?: boolean | 'false' | 'mixed' | 'true' | undefined
  'aria-readonly'?: Booleanish | undefined
  'aria-relevant'?:
    | 'additions'
    | 'additions removals'
    | 'additions text'
    | 'all'
    | 'removals'
    | 'removals additions'
    | 'removals text'
    | 'text'
    | 'text additions'
    | 'text removals'
    | undefined
  'aria-required'?: Booleanish | undefined
  'aria-roledescription'?: string | undefined
  'aria-rowcount'?: number | undefined
  'aria-rowindex'?: number | undefined
  'aria-rowindextext'?: string | undefined
  'aria-rowspan'?: number | undefined
  'aria-selected'?: Booleanish | undefined
  'aria-setsize'?: number | undefined
  'aria-sort'?: 'none' | 'ascending' | 'descending' | 'other' | undefined
  'aria-valuemax'?: number | undefined
  'aria-valuemin'?: number | undefined
  'aria-valuenow'?: number | undefined
  'aria-valuetext'?: string | undefined
}
export type AriaRole =
  | 'alert'
  | 'alertdialog'
  | 'application'
  | 'article'
  | 'banner'
  | 'button'
  | 'cell'
  | 'checkbox'
  | 'columnheader'
  | 'combobox'
  | 'complementary'
  | 'contentinfo'
  | 'definition'
  | 'dialog'
  | 'directory'
  | 'document'
  | 'feed'
  | 'figure'
  | 'form'
  | 'grid'
  | 'gridcell'
  | 'group'
  | 'heading'
  | 'img'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'log'
  | 'main'
  | 'marquee'
  | 'math'
  | 'menu'
  | 'menubar'
  | 'menuitem'
  | 'menuitemcheckbox'
  | 'menuitemradio'
  | 'navigation'
  | 'none'
  | 'note'
  | 'option'
  | 'presentation'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'rowgroup'
  | 'rowheader'
  | 'scrollbar'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'switch'
  | 'tab'
  | 'table'
  | 'tablist'
  | 'tabpanel'
  | 'term'
  | 'textbox'
  | 'timer'
  | 'toolbar'
  | 'tooltip'
  | 'tree'
  | 'treegrid'
  | 'treeitem'
  | (string & {})
export interface HTMLAttributes<T> extends AriaAttributes, DOMAttributes<T> {
  defaultChecked?: boolean | undefined
  defaultValue?: string | number | readonly string[] | undefined
  accessKey?: string | undefined
  autoCapitalize?: 'off' | 'none' | 'on' | 'sentences' | 'words' | 'characters' | undefined | (string & {})
  autoFocus?: boolean | undefined
  className?: string | undefined
  contentEditable?: Booleanish | 'inherit' | 'plaintext-only' | undefined
  /** No warning in a development build about children in an element that is `contentEditable`. */
  suppressContentEditableWarning?: boolean | undefined
  contextMenu?: string | undefined
  dir?: string | undefined
  draggable?: Booleanish | undefined
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send' | undefined
  hidden?: boolean | undefined
  id?: string | undefined
  lang?: string | undefined
  nonce?: string | undefined
  slot?: string | undefined
  spellCheck?: Booleanish | undefined
  style?: CSSProperties | undefined
  tabIndex?: number | undefined
  title?: string | undefined
  translate?: 'yes' | 'no' | undefined
  radioGroup?: string | undefined // <command>, <menuitem>
  role?: AriaRole | undefined
  about?: string | undefined
  content?: string | undefined
  datatype?: string | undefined
  inlist?: any
  prefix?: string | undefined
  property?: string | undefined
  rel?: string | undefined
  resource?: string | undefined
  rev?: string | undefined
  typeof?: string | undefined
  vocab?: string | undefined
  autoCorrect?: string | undefined
  autoSave?: string | undefined
  color?: string | undefined
  itemProp?: string | undefined
  itemScope?: boolean | undefined
  itemType?: string | undefined
  itemID?: string | undefined
  itemRef?: string | undefined
  results?: number | undefined
  security?: string | undefined
  unselectable?: 'on' | 'off' | undefined
  popover?: '' | 'auto' | 'manual' | 'hint' | undefined
  popoverTargetAction?: 'toggle' | 'show' | 'hide' | undefined
  popoverTarget?: string | undefined
  inert?: boolean | undefined
  inputMode?: 'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search' | undefined
  is?: string | undefined
  exportparts?: string | undefined
  part?: string | undefined
}
export interface AllHTMLAttributes<T> extends HTMLAttributes<T> {
  accept?: string | undefined
  acceptCharset?: string | undefined
  action?: FormAction
  allowFullScreen?: boolean | undefined
  allowTransparency?: boolean | undefined
  alt?: string | undefined
  as?: string | undefined
  async?: boolean | undefined
  autoComplete?: string | undefined
  autoPlay?: boolean | undefined
  capture?: boolean | 'user' | 'environment' | undefined
  cellPadding?: number | string | undefined
  cellSpacing?: number | string | undefined
  charSet?: string | undefined
  challenge?: string | undefined
  checked?: boolean | undefined
  cite?: string | undefined
  classID?: string | undefined
  cols?: number | undefined
  colSpan?: number | undefined
  controls?: boolean | undefined
  coords?: string | undefined
  crossOrigin?: CrossOrigin
  data?: string | undefined
  dateTime?: string | undefined
  default?: boolean | undefined
  defer?: boolean | undefined
  disabled?: boolean | undefined
  download?: any
  encType?: string | undefined
  form?: string | undefined
  formAction?: FormAction
  formEncType?: string | undefined
  formMethod?: string | undefined
  formNoValidate?: boolean | undefined
  formTarget?: string | undefined
  frameBorder?: number | string | undefined
  headers?: string | undefined
  height?: number | string | undefined
  high?: number | undefined
  href?: string | undefined
  hrefLang?: string | undefined
  htmlFor?: string | undefined
  httpEquiv?: string | undefined
  integrity?: string | undefined
  keyParams?: string | undefined
  keyType?: string | undefined
  kind?: string | undefined
  label?: string | undefined
  list?: string | undefined
  loop?: boolean | undefined
  low?: number | undefined
  manifest?: string | undefined
  marginHeight?: number | undefined
  marginWidth?: number | undefined
  max?: number | string | undefined
  maxLength?: number | undefined
  media?: string | undefined
  mediaGroup?: string | undefined
  method?: string | undefined
  min?: number | string | undefined
  minLength?: number | undefined
  multiple?: boolean | undefined
  muted?: boolean | undefined
  name?: string | undefined
  noValidate?: boolean | undefined
  open?: boolean | undefined
  optimum?: number | undefined
  pattern?: string | undefined
  placeholder?: string | undefined
  playsInline?: boolean | undefined
  poster?: string | undefined
  preload?: string | undefined
  readOnly?: boolean | undefined
  required?: boolean | undefined
  reversed?: boolean | undefined
  rows?: number | undefined
  rowSpan?: number | undefined
  sandbox?: string | undefined
  scope?: string | undefined
  scoped?: boolean | undefined
  scrolling?: string | undefined
  seamless?: boolean | undefined
  selected?: boolean | undefined
  shape?: string | undefined
  size?: number | undefined
  sizes?: string | undefined
  span?: number | undefined
  src?: string | undefined
  srcDoc?: string | undefined
  srcLang?: string | undefined
  srcSet?: string | undefined
  start?: number | undefined
  step?: number | string | undefined
  summary?: string | undefined
  target?: string | undefined
  type?: string | undefined
  useMap?: string | undefined
  value?: string | readonly string[] | number | undefined
  width?: number | string | undefined
  wmode?: string | undefined
  wrap?: string | undefined
}
export type HTMLAttributeReferrerPolicy =
  | ''
  | 'no-referrer'
  | 'no-referrer-when-downgrade'
  | 'origin'
  | 'origin-when-cross-origin'
  | 'same-origin'
  | 'strict-origin'
  | 'strict-origin-when-cross-origin'
  | 'unsafe-url'
export type HTMLAttributeAnchorTarget =
  | '_self'
  | '_blank'
  | '_parent'
  | '_top'
  | (string & {})
export interface AnchorHTMLAttributes<T> extends HTMLAttributes<T> {
  download?: any
  href?: string | undefined
  hrefLang?: string | undefined
  media?: string | undefined
  ping?: string | undefined
  target?: HTMLAttributeAnchorTarget | undefined
  type?: string | undefined
  referrerPolicy?: HTMLAttributeReferrerPolicy | undefined
}
export interface AudioHTMLAttributes<T> extends MediaHTMLAttributes<T> {}
export interface AreaHTMLAttributes<T> extends HTMLAttributes<T> {
  alt?: string | undefined
  coords?: string | undefined
  download?: any
  href?: string | undefined
  hrefLang?: string | undefined
  media?: string | undefined
  referrerPolicy?: HTMLAttributeReferrerPolicy | undefined
  shape?: string | undefined
  target?: string | undefined
}
export interface BaseHTMLAttributes<T> extends HTMLAttributes<T> {
  href?: string | undefined
  target?: string | undefined
}
export interface BlockquoteHTMLAttributes<T> extends HTMLAttributes<T> {
  cite?: string | undefined
}
export interface ButtonHTMLAttributes<T> extends HTMLAttributes<T> {
  disabled?: boolean | undefined
  form?: string | undefined
  formAction?: FormAction
  formEncType?: string | undefined
  formMethod?: string | undefined
  formNoValidate?: boolean | undefined
  formTarget?: string | undefined
  name?: string | undefined
  type?: 'submit' | 'reset' | 'button' | undefined
  value?: string | readonly string[] | number | undefined
}
export interface CanvasHTMLAttributes<T> extends HTMLAttributes<T> {
  height?: number | string | undefined
  width?: number | string | undefined
}
export interface ColHTMLAttributes<T> extends HTMLAttributes<T> {
  span?: number | undefined
  width?: number | string | undefined
}
export interface ColgroupHTMLAttributes<T> extends HTMLAttributes<T> {
  span?: number | undefined
}
export interface DataHTMLAttributes<T> extends HTMLAttributes<T> {
  value?: string | readonly string[] | number | undefined
}
export interface DetailsHTMLAttributes<T> extends HTMLAttributes<T> {
  open?: boolean | undefined
  name?: string | undefined
}
export interface DelHTMLAttributes<T> extends HTMLAttributes<T> {
  cite?: string | undefined
  dateTime?: string | undefined
}
export interface DialogHTMLAttributes<T> extends HTMLAttributes<T> {
  closedby?: 'any' | 'closerequest' | 'none' | undefined
  onCancel?: ReactEventHandler<T> | undefined
  onClose?: ReactEventHandler<T> | undefined
  open?: boolean | undefined
}
export interface EmbedHTMLAttributes<T> extends HTMLAttributes<T> {
  height?: number | string | undefined
  src?: string | undefined
  type?: string | undefined
  width?: number | string | undefined
}
export interface FieldsetHTMLAttributes<T> extends HTMLAttributes<T> {
  disabled?: boolean | undefined
  form?: string | undefined
  name?: string | undefined
}
export interface FormHTMLAttributes<T> extends HTMLAttributes<T> {
  acceptCharset?: string | undefined
  action?: FormAction
  autoComplete?: string | undefined
  encType?: string | undefined
  method?: string | undefined
  name?: string | undefined
  noValidate?: boolean | undefined
  target?: string | undefined
}
export interface HtmlHTMLAttributes<T> extends HTMLAttributes<T> {
  manifest?: string | undefined
}
export interface IframeHTMLAttributes<T> extends HTMLAttributes<T> {
  allow?: string | undefined
  allowFullScreen?: boolean | undefined
  allowTransparency?: boolean | undefined
  frameBorder?: number | string | undefined
  height?: number | string | undefined
  loading?: 'eager' | 'lazy' | undefined
  marginHeight?: number | undefined
  marginWidth?: number | undefined
  name?: string | undefined
  referrerPolicy?: HTMLAttributeReferrerPolicy | undefined
  sandbox?: string | undefined
  scrolling?: string | undefined
  seamless?: boolean | undefined
  src?: string | undefined
  srcDoc?: string | undefined
  width?: number | string | undefined
}
export interface ImgHTMLAttributes<T> extends HTMLAttributes<T> {
  alt?: string | undefined
  crossOrigin?: CrossOrigin
  decoding?: 'async' | 'auto' | 'sync' | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  height?: number | string | undefined
  loading?: 'eager' | 'lazy' | undefined
  referrerPolicy?: HTMLAttributeReferrerPolicy | undefined
  sizes?: string | undefined
  src?:
    | string
    | undefined
  srcSet?: string | undefined
  useMap?: string | undefined
  width?: number | string | undefined
}
export interface InsHTMLAttributes<T> extends HTMLAttributes<T> {
  cite?: string | undefined
  dateTime?: string | undefined
}
export type HTMLInputTypeAttribute =
  | 'button'
  | 'checkbox'
  | 'color'
  | 'date'
  | 'datetime-local'
  | 'email'
  | 'file'
  | 'hidden'
  | 'image'
  | 'month'
  | 'number'
  | 'password'
  | 'radio'
  | 'range'
  | 'reset'
  | 'search'
  | 'submit'
  | 'tel'
  | 'text'
  | 'time'
  | 'url'
  | 'week'
  | (string & {})
export type AutoFillAddressKind = 'billing' | 'shipping'
export type AutoFillBase = '' | 'off' | 'on'
export type AutoFillContactField =
  | 'email'
  | 'tel'
  | 'tel-area-code'
  | 'tel-country-code'
  | 'tel-extension'
  | 'tel-local'
  | 'tel-local-prefix'
  | 'tel-local-suffix'
  | 'tel-national'
export type AutoFillContactKind = 'home' | 'mobile' | 'work'
export type AutoFillCredentialField = 'webauthn'
export type AutoFillNormalField =
  | 'additional-name'
  | 'address-level1'
  | 'address-level2'
  | 'address-level3'
  | 'address-level4'
  | 'address-line1'
  | 'address-line2'
  | 'address-line3'
  | 'bday-day'
  | 'bday-month'
  | 'bday-year'
  | 'cc-csc'
  | 'cc-exp'
  | 'cc-exp-month'
  | 'cc-exp-year'
  | 'cc-family-name'
  | 'cc-given-name'
  | 'cc-name'
  | 'cc-number'
  | 'cc-type'
  | 'country'
  | 'country-name'
  | 'current-password'
  | 'family-name'
  | 'given-name'
  | 'honorific-prefix'
  | 'honorific-suffix'
  | 'name'
  | 'new-password'
  | 'one-time-code'
  | 'organization'
  | 'postal-code'
  | 'street-address'
  | 'transaction-amount'
  | 'transaction-currency'
  | 'username'
export type OptionalPrefixToken<T extends string> = `${T} ` | ''
export type OptionalPostfixToken<T extends string> = ` ${T}` | ''
export type AutoFillField = AutoFillNormalField | `${OptionalPrefixToken<AutoFillContactKind>}${AutoFillContactField}`
export type AutoFillSection = `section-${string}`
export type AutoFill =
  | AutoFillBase
  | `${OptionalPrefixToken<AutoFillSection>}${OptionalPrefixToken<
    AutoFillAddressKind
  >}${AutoFillField}${OptionalPostfixToken<AutoFillCredentialField>}`
export type HTMLInputAutoCompleteAttribute = AutoFill | (string & {})
export interface InputHTMLAttributes<T> extends HTMLAttributes<T> {
  accept?: string | undefined
  alt?: string | undefined
  autoComplete?: HTMLInputAutoCompleteAttribute | undefined
  capture?: boolean | 'user' | 'environment' | undefined // https://www.w3.org/TR/html-media-capture/#the-capture-attribute
  checked?: boolean | undefined
  disabled?: boolean | undefined
  form?: string | undefined
  formAction?: FormAction
  formEncType?: string | undefined
  formMethod?: string | undefined
  formNoValidate?: boolean | undefined
  formTarget?: string | undefined
  height?: number | string | undefined
  list?: string | undefined
  max?: number | string | undefined
  maxLength?: number | undefined
  min?: number | string | undefined
  minLength?: number | undefined
  multiple?: boolean | undefined
  name?: string | undefined
  pattern?: string | undefined
  placeholder?: string | undefined
  readOnly?: boolean | undefined
  required?: boolean | undefined
  size?: number | undefined
  src?: string | undefined
  step?: number | string | undefined
  type?: HTMLInputTypeAttribute | undefined
  value?: string | readonly string[] | number | undefined
  webkitdirectory?: boolean | string | undefined
  width?: number | string | undefined
  onChange?: ChangeEventHandler<T, HTMLInputElement> | undefined
}
export interface KeygenHTMLAttributes<T> extends HTMLAttributes<T> {
  challenge?: string | undefined
  disabled?: boolean | undefined
  form?: string | undefined
  keyType?: string | undefined
  keyParams?: string | undefined
  name?: string | undefined
}
export interface LabelHTMLAttributes<T> extends HTMLAttributes<T> {
  form?: string | undefined
  htmlFor?: string | undefined
}
export interface LiHTMLAttributes<T> extends HTMLAttributes<T> {
  value?: string | readonly string[] | number | undefined
}
export interface LinkHTMLAttributes<T> extends HTMLAttributes<T> {
  as?: string | undefined
  blocking?: 'render' | (string & {}) | undefined
  crossOrigin?: CrossOrigin
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  href?: string | undefined
  hrefLang?: string | undefined
  integrity?: string | undefined
  media?: string | undefined
  imageSrcSet?: string | undefined
  imageSizes?: string | undefined
  referrerPolicy?: HTMLAttributeReferrerPolicy | undefined
  sizes?: string | undefined
  type?: string | undefined
  charSet?: string | undefined
  precedence?: string | undefined
}
export interface MapHTMLAttributes<T> extends HTMLAttributes<T> {
  name?: string | undefined
}
export interface MenuHTMLAttributes<T> extends HTMLAttributes<T> {
  type?: string | undefined
}
export interface MediaHTMLAttributes<T> extends HTMLAttributes<T> {
  autoPlay?: boolean | undefined
  controls?: boolean | undefined
  controlsList?: string | undefined
  crossOrigin?: CrossOrigin
  loop?: boolean | undefined
  mediaGroup?: string | undefined
  muted?: boolean | undefined
  playsInline?: boolean | undefined
  preload?: string | undefined
  src?:
    | string
    | undefined
}
export interface MetaHTMLAttributes<T> extends HTMLAttributes<T> {
  charSet?: string | undefined
  content?: string | undefined
  httpEquiv?: string | undefined
  media?: string | undefined
  name?: string | undefined
}
export interface MeterHTMLAttributes<T> extends HTMLAttributes<T> {
  form?: string | undefined
  high?: number | undefined
  low?: number | undefined
  max?: number | string | undefined
  min?: number | string | undefined
  optimum?: number | undefined
  value?: string | readonly string[] | number | undefined
}
export interface QuoteHTMLAttributes<T> extends HTMLAttributes<T> {
  cite?: string | undefined
}
export interface ObjectHTMLAttributes<T> extends HTMLAttributes<T> {
  classID?: string | undefined
  data?: string | undefined
  form?: string | undefined
  height?: number | string | undefined
  name?: string | undefined
  type?: string | undefined
  useMap?: string | undefined
  width?: number | string | undefined
  wmode?: string | undefined
}
export interface OlHTMLAttributes<T> extends HTMLAttributes<T> {
  reversed?: boolean | undefined
  start?: number | undefined
  type?: '1' | 'a' | 'A' | 'i' | 'I' | undefined
}
export interface OptgroupHTMLAttributes<T> extends HTMLAttributes<T> {
  disabled?: boolean | undefined
  label?: string | undefined
}
export interface OptionHTMLAttributes<T> extends HTMLAttributes<T> {
  disabled?: boolean | undefined
  label?: string | undefined
  selected?: boolean | undefined
  value?: string | readonly string[] | number | undefined
}
export interface OutputHTMLAttributes<T> extends HTMLAttributes<T> {
  form?: string | undefined
  htmlFor?: string | undefined
  name?: string | undefined
}
export interface ParamHTMLAttributes<T> extends HTMLAttributes<T> {
  name?: string | undefined
  value?: string | readonly string[] | number | undefined
}
export interface ProgressHTMLAttributes<T> extends HTMLAttributes<T> {
  max?: number | string | undefined
  value?: string | readonly string[] | number | undefined
}
export interface SlotHTMLAttributes<T> extends HTMLAttributes<T> {
  name?: string | undefined
}
export interface ScriptHTMLAttributes<T> extends HTMLAttributes<T> {
  async?: boolean | undefined
  blocking?: 'render' | (string & {}) | undefined
  charSet?: string | undefined
  crossOrigin?: CrossOrigin
  defer?: boolean | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  integrity?: string | undefined
  noModule?: boolean | undefined
  referrerPolicy?: HTMLAttributeReferrerPolicy | undefined
  src?: string | undefined
  type?: string | undefined
}
export interface SelectHTMLAttributes<T> extends HTMLAttributes<T> {
  autoComplete?: string | undefined
  disabled?: boolean | undefined
  form?: string | undefined
  multiple?: boolean | undefined
  name?: string | undefined
  required?: boolean | undefined
  size?: number | undefined
  value?: string | readonly string[] | number | undefined
  onChange?: ChangeEventHandler<T, HTMLSelectElement> | undefined
}
export interface SourceHTMLAttributes<T> extends HTMLAttributes<T> {
  height?: number | string | undefined
  media?: string | undefined
  sizes?: string | undefined
  src?: string | undefined
  srcSet?: string | undefined
  type?: string | undefined
  width?: number | string | undefined
}
export interface StyleHTMLAttributes<T> extends HTMLAttributes<T> {
  blocking?: 'render' | (string & {}) | undefined
  media?: string | undefined
  scoped?: boolean | undefined
  type?: string | undefined
  href?: string | undefined
  precedence?: string | undefined
}
export interface TableHTMLAttributes<T> extends HTMLAttributes<T> {
  align?: 'left' | 'center' | 'right' | undefined
  bgcolor?: string | undefined
  border?: number | undefined
  cellPadding?: number | string | undefined
  cellSpacing?: number | string | undefined
  frame?: boolean | undefined
  rules?: 'none' | 'groups' | 'rows' | 'columns' | 'all' | undefined
  summary?: string | undefined
  width?: number | string | undefined
}
export interface TextareaHTMLAttributes<T> extends HTMLAttributes<T> {
  autoComplete?: string | undefined
  cols?: number | undefined
  dirName?: string | undefined
  disabled?: boolean | undefined
  form?: string | undefined
  maxLength?: number | undefined
  minLength?: number | undefined
  name?: string | undefined
  placeholder?: string | undefined
  readOnly?: boolean | undefined
  required?: boolean | undefined
  rows?: number | undefined
  value?: string | readonly string[] | number | undefined
  wrap?: string | undefined
  onChange?: ChangeEventHandler<T, HTMLTextAreaElement> | undefined
}
export interface TdHTMLAttributes<T> extends HTMLAttributes<T> {
  align?: 'left' | 'center' | 'right' | 'justify' | 'char' | undefined
  colSpan?: number | undefined
  headers?: string | undefined
  rowSpan?: number | undefined
  scope?: string | undefined
  abbr?: string | undefined
  height?: number | string | undefined
  width?: number | string | undefined
  valign?: 'top' | 'middle' | 'bottom' | 'baseline' | undefined
}
export interface ThHTMLAttributes<T> extends HTMLAttributes<T> {
  align?: 'left' | 'center' | 'right' | 'justify' | 'char' | undefined
  colSpan?: number | undefined
  headers?: string | undefined
  rowSpan?: number | undefined
  scope?: string | undefined
  abbr?: string | undefined
}
export interface TimeHTMLAttributes<T> extends HTMLAttributes<T> {
  dateTime?: string | undefined
}
export interface TrackHTMLAttributes<T> extends HTMLAttributes<T> {
  default?: boolean | undefined
  kind?: string | undefined
  label?: string | undefined
  src?: string | undefined
  srcLang?: string | undefined
}
export interface VideoHTMLAttributes<T> extends MediaHTMLAttributes<T> {
  height?: number | string | undefined
  playsInline?: boolean | undefined
  poster?: string | undefined
  width?: number | string | undefined
  disablePictureInPicture?: boolean | undefined
  disableRemotePlayback?: boolean | undefined
  onResize?: ReactEventHandler<T> | undefined
  onResizeCapture?: ReactEventHandler<T> | undefined
}
export interface SVGAttributes<T> extends AriaAttributes, DOMAttributes<T> {
  className?: string | undefined
  color?: string | undefined
  height?: number | string | undefined
  id?: string | undefined
  lang?: string | undefined
  max?: number | string | undefined
  media?: string | undefined
  method?: string | undefined
  min?: number | string | undefined
  name?: string | undefined
  nonce?: string | undefined
  part?: string | undefined
  slot?: string | undefined
  style?: CSSProperties | undefined
  target?: string | undefined
  type?: string | undefined
  width?: number | string | undefined
  role?: AriaRole | undefined
  tabIndex?: number | undefined
  crossOrigin?: CrossOrigin
  accentHeight?: number | string | undefined
  accumulate?: 'none' | 'sum' | undefined
  additive?: 'replace' | 'sum' | undefined
  alignmentBaseline?:
    | 'auto'
    | 'baseline'
    | 'before-edge'
    | 'text-before-edge'
    | 'middle'
    | 'central'
    | 'after-edge'
    | 'text-after-edge'
    | 'ideographic'
    | 'alphabetic'
    | 'hanging'
    | 'mathematical'
    | 'inherit'
    | undefined
  allowReorder?: 'no' | 'yes' | undefined
  alphabetic?: number | string | undefined
  amplitude?: number | string | undefined
  arabicForm?: 'initial' | 'medial' | 'terminal' | 'isolated' | undefined
  ascent?: number | string | undefined
  attributeName?: string | undefined
  attributeType?: string | undefined
  autoReverse?: Booleanish | undefined
  azimuth?: number | string | undefined
  baseFrequency?: number | string | undefined
  baselineShift?: number | string | undefined
  baseProfile?: number | string | undefined
  bbox?: number | string | undefined
  begin?: number | string | undefined
  bias?: number | string | undefined
  by?: number | string | undefined
  calcMode?: number | string | undefined
  capHeight?: number | string | undefined
  clip?: number | string | undefined
  clipPath?: string | undefined
  clipPathUnits?: number | string | undefined
  clipRule?: number | string | undefined
  colorInterpolation?: number | string | undefined
  colorInterpolationFilters?: 'auto' | 'sRGB' | 'linearRGB' | 'inherit' | undefined
  colorProfile?: number | string | undefined
  colorRendering?: number | string | undefined
  contentScriptType?: number | string | undefined
  contentStyleType?: number | string | undefined
  cursor?: number | string | undefined
  cx?: number | string | undefined
  cy?: number | string | undefined
  d?: string | undefined
  decelerate?: number | string | undefined
  descent?: number | string | undefined
  diffuseConstant?: number | string | undefined
  direction?: number | string | undefined
  display?: number | string | undefined
  divisor?: number | string | undefined
  dominantBaseline?:
    | 'auto'
    | 'use-script'
    | 'no-change'
    | 'reset-size'
    | 'ideographic'
    | 'alphabetic'
    | 'hanging'
    | 'mathematical'
    | 'central'
    | 'middle'
    | 'text-after-edge'
    | 'text-before-edge'
    | 'inherit'
    | undefined
  dur?: number | string | undefined
  dx?: number | string | undefined
  dy?: number | string | undefined
  edgeMode?: number | string | undefined
  elevation?: number | string | undefined
  enableBackground?: number | string | undefined
  end?: number | string | undefined
  exponent?: number | string | undefined
  externalResourcesRequired?: Booleanish | undefined
  fill?: string | undefined
  fillOpacity?: number | string | undefined
  fillRule?: 'nonzero' | 'evenodd' | 'inherit' | undefined
  filter?: string | undefined
  filterRes?: number | string | undefined
  filterUnits?: number | string | undefined
  floodColor?: number | string | undefined
  floodOpacity?: number | string | undefined
  focusable?: Booleanish | 'auto' | undefined
  fontFamily?: string | undefined
  fontSize?: number | string | undefined
  fontSizeAdjust?: number | string | undefined
  fontStretch?: number | string | undefined
  fontStyle?: number | string | undefined
  fontVariant?: number | string | undefined
  fontWeight?: number | string | undefined
  format?: number | string | undefined
  fr?: number | string | undefined
  from?: number | string | undefined
  fx?: number | string | undefined
  fy?: number | string | undefined
  g1?: number | string | undefined
  g2?: number | string | undefined
  glyphName?: number | string | undefined
  glyphOrientationHorizontal?: number | string | undefined
  glyphOrientationVertical?: number | string | undefined
  glyphRef?: number | string | undefined
  gradientTransform?: string | undefined
  gradientUnits?: string | undefined
  hanging?: number | string | undefined
  horizAdvX?: number | string | undefined
  horizOriginX?: number | string | undefined
  href?: string | undefined
  ideographic?: number | string | undefined
  imageRendering?: number | string | undefined
  in2?: number | string | undefined
  in?: string | undefined
  intercept?: number | string | undefined
  k1?: number | string | undefined
  k2?: number | string | undefined
  k3?: number | string | undefined
  k4?: number | string | undefined
  k?: number | string | undefined
  kernelMatrix?: number | string | undefined
  kernelUnitLength?: number | string | undefined
  kerning?: number | string | undefined
  keyPoints?: number | string | undefined
  keySplines?: number | string | undefined
  keyTimes?: number | string | undefined
  lengthAdjust?: number | string | undefined
  letterSpacing?: number | string | undefined
  lightingColor?: number | string | undefined
  limitingConeAngle?: number | string | undefined
  local?: number | string | undefined
  markerEnd?: string | undefined
  markerHeight?: number | string | undefined
  markerMid?: string | undefined
  markerStart?: string | undefined
  markerUnits?: number | string | undefined
  markerWidth?: number | string | undefined
  mask?: string | undefined
  maskContentUnits?: number | string | undefined
  maskUnits?: number | string | undefined
  mathematical?: number | string | undefined
  mode?: number | string | undefined
  numOctaves?: number | string | undefined
  offset?: number | string | undefined
  opacity?: number | string | undefined
  operator?: number | string | undefined
  order?: number | string | undefined
  orient?: number | string | undefined
  orientation?: number | string | undefined
  origin?: number | string | undefined
  overflow?: number | string | undefined
  overlinePosition?: number | string | undefined
  overlineThickness?: number | string | undefined
  paintOrder?: number | string | undefined
  panose1?: number | string | undefined
  path?: string | undefined
  pathLength?: number | string | undefined
  patternContentUnits?: string | undefined
  patternTransform?: number | string | undefined
  patternUnits?: string | undefined
  pointerEvents?: number | string | undefined
  points?: string | undefined
  pointsAtX?: number | string | undefined
  pointsAtY?: number | string | undefined
  pointsAtZ?: number | string | undefined
  preserveAlpha?: Booleanish | undefined
  preserveAspectRatio?: string | undefined
  primitiveUnits?: number | string | undefined
  r?: number | string | undefined
  radius?: number | string | undefined
  refX?: number | string | undefined
  refY?: number | string | undefined
  renderingIntent?: number | string | undefined
  repeatCount?: number | string | undefined
  repeatDur?: number | string | undefined
  requiredExtensions?: number | string | undefined
  requiredFeatures?: number | string | undefined
  restart?: number | string | undefined
  result?: string | undefined
  rotate?: number | string | undefined
  rx?: number | string | undefined
  ry?: number | string | undefined
  scale?: number | string | undefined
  seed?: number | string | undefined
  shapeRendering?: number | string | undefined
  slope?: number | string | undefined
  spacing?: number | string | undefined
  specularConstant?: number | string | undefined
  specularExponent?: number | string | undefined
  speed?: number | string | undefined
  spreadMethod?: string | undefined
  startOffset?: number | string | undefined
  stdDeviation?: number | string | undefined
  stemh?: number | string | undefined
  stemv?: number | string | undefined
  stitchTiles?: number | string | undefined
  stopColor?: string | undefined
  stopOpacity?: number | string | undefined
  strikethroughPosition?: number | string | undefined
  strikethroughThickness?: number | string | undefined
  string?: number | string | undefined
  stroke?: string | undefined
  strokeDasharray?: string | number | undefined
  strokeDashoffset?: string | number | undefined
  strokeLinecap?: 'butt' | 'round' | 'square' | 'inherit' | undefined
  strokeLinejoin?: 'miter' | 'round' | 'bevel' | 'inherit' | undefined
  strokeMiterlimit?: number | string | undefined
  strokeOpacity?: number | string | undefined
  strokeWidth?: number | string | undefined
  surfaceScale?: number | string | undefined
  systemLanguage?: number | string | undefined
  tableValues?: number | string | undefined
  targetX?: number | string | undefined
  targetY?: number | string | undefined
  textAnchor?: 'start' | 'middle' | 'end' | 'inherit' | undefined
  textDecoration?: number | string | undefined
  textLength?: number | string | undefined
  textRendering?: number | string | undefined
  to?: number | string | undefined
  transform?: string | undefined
  u1?: number | string | undefined
  u2?: number | string | undefined
  underlinePosition?: number | string | undefined
  underlineThickness?: number | string | undefined
  unicode?: number | string | undefined
  unicodeBidi?: number | string | undefined
  unicodeRange?: number | string | undefined
  unitsPerEm?: number | string | undefined
  vAlphabetic?: number | string | undefined
  values?: string | undefined
  vectorEffect?: number | string | undefined
  version?: string | undefined
  vertAdvY?: number | string | undefined
  vertOriginX?: number | string | undefined
  vertOriginY?: number | string | undefined
  vHanging?: number | string | undefined
  vIdeographic?: number | string | undefined
  viewBox?: string | undefined
  viewTarget?: number | string | undefined
  visibility?: number | string | undefined
  vMathematical?: number | string | undefined
  widths?: number | string | undefined
  wordSpacing?: number | string | undefined
  writingMode?: number | string | undefined
  x1?: number | string | undefined
  x2?: number | string | undefined
  x?: number | string | undefined
  xChannelSelector?: string | undefined
  xHeight?: number | string | undefined
  xlinkActuate?: string | undefined
  xlinkArcrole?: string | undefined
  xlinkHref?: string | undefined
  xlinkRole?: string | undefined
  xlinkShow?: string | undefined
  xlinkTitle?: string | undefined
  xlinkType?: string | undefined
  xmlBase?: string | undefined
  xmlLang?: string | undefined
  xmlns?: string | undefined
  xmlnsXlink?: string | undefined
  xmlSpace?: string | undefined
  y1?: number | string | undefined
  y2?: number | string | undefined
  y?: number | string | undefined
  yChannelSelector?: string | undefined
  z?: number | string | undefined
  zoomAndPan?: string | undefined
}
export interface WebViewHTMLAttributes<T> extends HTMLAttributes<T> {
  allowFullScreen?: boolean | undefined
  allowpopups?: boolean | undefined
  autosize?: boolean | undefined
  blinkfeatures?: string | undefined
  disableblinkfeatures?: string | undefined
  disableguestresize?: boolean | undefined
  disablewebsecurity?: boolean | undefined
  guestinstance?: string | undefined
  httpreferrer?: string | undefined
  nodeintegration?: boolean | undefined
  partition?: string | undefined
  plugins?: boolean | undefined
  preload?: string | undefined
  src?: string | undefined
  useragent?: string | undefined
  webpreferences?: string | undefined
}
export type HTMLElementType =
  | 'a'
  | 'abbr'
  | 'address'
  | 'area'
  | 'article'
  | 'aside'
  | 'audio'
  | 'b'
  | 'base'
  | 'bdi'
  | 'bdo'
  | 'big'
  | 'blockquote'
  | 'body'
  | 'br'
  | 'button'
  | 'canvas'
  | 'caption'
  | 'center'
  | 'cite'
  | 'code'
  | 'col'
  | 'colgroup'
  | 'data'
  | 'datalist'
  | 'dd'
  | 'del'
  | 'details'
  | 'dfn'
  | 'dialog'
  | 'div'
  | 'dl'
  | 'dt'
  | 'em'
  | 'embed'
  | 'fieldset'
  | 'figcaption'
  | 'figure'
  | 'footer'
  | 'form'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'head'
  | 'header'
  | 'hgroup'
  | 'hr'
  | 'html'
  | 'i'
  | 'iframe'
  | 'img'
  | 'input'
  | 'ins'
  | 'kbd'
  | 'keygen'
  | 'label'
  | 'legend'
  | 'li'
  | 'link'
  | 'main'
  | 'map'
  | 'mark'
  | 'menu'
  | 'menuitem'
  | 'meta'
  | 'meter'
  | 'nav'
  | 'noscript'
  | 'object'
  | 'ol'
  | 'optgroup'
  | 'option'
  | 'output'
  | 'p'
  | 'param'
  | 'picture'
  | 'pre'
  | 'progress'
  | 'q'
  | 'rp'
  | 'rt'
  | 'ruby'
  | 's'
  | 'samp'
  | 'search'
  | 'slot'
  | 'script'
  | 'section'
  | 'select'
  | 'small'
  | 'source'
  | 'span'
  | 'strong'
  | 'style'
  | 'sub'
  | 'summary'
  | 'sup'
  | 'table'
  | 'template'
  | 'tbody'
  | 'td'
  | 'textarea'
  | 'tfoot'
  | 'th'
  | 'thead'
  | 'time'
  | 'title'
  | 'tr'
  | 'track'
  | 'u'
  | 'ul'
  | 'var'
  | 'video'
  | 'wbr'
  | 'webview'
export type SVGElementType =
  | 'animate'
  | 'circle'
  | 'clipPath'
  | 'defs'
  | 'desc'
  | 'ellipse'
  | 'feBlend'
  | 'feColorMatrix'
  | 'feComponentTransfer'
  | 'feComposite'
  | 'feConvolveMatrix'
  | 'feDiffuseLighting'
  | 'feDisplacementMap'
  | 'feDistantLight'
  | 'feDropShadow'
  | 'feFlood'
  | 'feFuncA'
  | 'feFuncB'
  | 'feFuncG'
  | 'feFuncR'
  | 'feGaussianBlur'
  | 'feImage'
  | 'feMerge'
  | 'feMergeNode'
  | 'feMorphology'
  | 'feOffset'
  | 'fePointLight'
  | 'feSpecularLighting'
  | 'feSpotLight'
  | 'feTile'
  | 'feTurbulence'
  | 'filter'
  | 'foreignObject'
  | 'g'
  | 'image'
  | 'line'
  | 'linearGradient'
  | 'marker'
  | 'mask'
  | 'metadata'
  | 'path'
  | 'pattern'
  | 'polygon'
  | 'polyline'
  | 'radialGradient'
  | 'rect'
  | 'stop'
  | 'svg'
  | 'switch'
  | 'symbol'
  | 'text'
  | 'textPath'
  | 'tspan'
  | 'use'
  | 'view'

export interface IntrinsicElements {
  a: DetailedHTMLProps<AnchorHTMLAttributes<HTMLAnchorElement>, HTMLAnchorElement>
  abbr: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  address: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  area: DetailedHTMLProps<AreaHTMLAttributes<HTMLAreaElement>, HTMLAreaElement>
  article: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  aside: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  audio: DetailedHTMLProps<AudioHTMLAttributes<HTMLAudioElement>, HTMLAudioElement>
  b: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  base: DetailedHTMLProps<BaseHTMLAttributes<HTMLBaseElement>, HTMLBaseElement>
  bdi: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  bdo: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  big: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  blockquote: DetailedHTMLProps<BlockquoteHTMLAttributes<HTMLQuoteElement>, HTMLQuoteElement>
  body: DetailedHTMLProps<HTMLAttributes<HTMLBodyElement>, HTMLBodyElement>
  br: DetailedHTMLProps<HTMLAttributes<HTMLBRElement>, HTMLBRElement>
  button: DetailedHTMLProps<ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>
  canvas: DetailedHTMLProps<CanvasHTMLAttributes<HTMLCanvasElement>, HTMLCanvasElement>
  caption: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  center: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  cite: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  code: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  col: DetailedHTMLProps<ColHTMLAttributes<HTMLTableColElement>, HTMLTableColElement>
  colgroup: DetailedHTMLProps<ColgroupHTMLAttributes<HTMLTableColElement>, HTMLTableColElement>
  data: DetailedHTMLProps<DataHTMLAttributes<HTMLDataElement>, HTMLDataElement>
  datalist: DetailedHTMLProps<HTMLAttributes<HTMLDataListElement>, HTMLDataListElement>
  dd: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  del: DetailedHTMLProps<DelHTMLAttributes<HTMLModElement>, HTMLModElement>
  details: DetailedHTMLProps<DetailsHTMLAttributes<HTMLDetailsElement>, HTMLDetailsElement>
  dfn: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  dialog: DetailedHTMLProps<DialogHTMLAttributes<HTMLDialogElement>, HTMLDialogElement>
  div: DetailedHTMLProps<HTMLAttributes<HTMLDivElement>, HTMLDivElement>
  dl: DetailedHTMLProps<HTMLAttributes<HTMLDListElement>, HTMLDListElement>
  dt: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  em: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  embed: DetailedHTMLProps<EmbedHTMLAttributes<HTMLEmbedElement>, HTMLEmbedElement>
  fieldset: DetailedHTMLProps<FieldsetHTMLAttributes<HTMLFieldSetElement>, HTMLFieldSetElement>
  figcaption: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  figure: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  footer: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  form: DetailedHTMLProps<FormHTMLAttributes<HTMLFormElement>, HTMLFormElement>
  h1: DetailedHTMLProps<HTMLAttributes<HTMLHeadingElement>, HTMLHeadingElement>
  h2: DetailedHTMLProps<HTMLAttributes<HTMLHeadingElement>, HTMLHeadingElement>
  h3: DetailedHTMLProps<HTMLAttributes<HTMLHeadingElement>, HTMLHeadingElement>
  h4: DetailedHTMLProps<HTMLAttributes<HTMLHeadingElement>, HTMLHeadingElement>
  h5: DetailedHTMLProps<HTMLAttributes<HTMLHeadingElement>, HTMLHeadingElement>
  h6: DetailedHTMLProps<HTMLAttributes<HTMLHeadingElement>, HTMLHeadingElement>
  head: DetailedHTMLProps<HTMLAttributes<HTMLHeadElement>, HTMLHeadElement>
  header: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  hgroup: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  hr: DetailedHTMLProps<HTMLAttributes<HTMLHRElement>, HTMLHRElement>
  html: DetailedHTMLProps<HtmlHTMLAttributes<HTMLHtmlElement>, HTMLHtmlElement>
  i: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  iframe: DetailedHTMLProps<IframeHTMLAttributes<HTMLIFrameElement>, HTMLIFrameElement>
  img: DetailedHTMLProps<ImgHTMLAttributes<HTMLImageElement>, HTMLImageElement>
  input: DetailedHTMLProps<InputHTMLAttributes<HTMLInputElement>, HTMLInputElement>
  ins: DetailedHTMLProps<InsHTMLAttributes<HTMLModElement>, HTMLModElement>
  kbd: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  keygen: DetailedHTMLProps<KeygenHTMLAttributes<HTMLElement>, HTMLElement>
  label: DetailedHTMLProps<LabelHTMLAttributes<HTMLLabelElement>, HTMLLabelElement>
  legend: DetailedHTMLProps<HTMLAttributes<HTMLLegendElement>, HTMLLegendElement>
  li: DetailedHTMLProps<LiHTMLAttributes<HTMLLIElement>, HTMLLIElement>
  link: DetailedHTMLProps<LinkHTMLAttributes<HTMLLinkElement>, HTMLLinkElement>
  main: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  map: DetailedHTMLProps<MapHTMLAttributes<HTMLMapElement>, HTMLMapElement>
  mark: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  menu: DetailedHTMLProps<MenuHTMLAttributes<HTMLElement>, HTMLElement>
  menuitem: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  meta: DetailedHTMLProps<MetaHTMLAttributes<HTMLMetaElement>, HTMLMetaElement>
  meter: DetailedHTMLProps<MeterHTMLAttributes<HTMLMeterElement>, HTMLMeterElement>
  nav: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  noindex: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  noscript: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  object: DetailedHTMLProps<ObjectHTMLAttributes<HTMLObjectElement>, HTMLObjectElement>
  ol: DetailedHTMLProps<OlHTMLAttributes<HTMLOListElement>, HTMLOListElement>
  optgroup: DetailedHTMLProps<OptgroupHTMLAttributes<HTMLOptGroupElement>, HTMLOptGroupElement>
  option: DetailedHTMLProps<OptionHTMLAttributes<HTMLOptionElement>, HTMLOptionElement>
  output: DetailedHTMLProps<OutputHTMLAttributes<HTMLOutputElement>, HTMLOutputElement>
  p: DetailedHTMLProps<HTMLAttributes<HTMLParagraphElement>, HTMLParagraphElement>
  param: DetailedHTMLProps<ParamHTMLAttributes<HTMLParamElement>, HTMLParamElement>
  picture: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  pre: DetailedHTMLProps<HTMLAttributes<HTMLPreElement>, HTMLPreElement>
  progress: DetailedHTMLProps<ProgressHTMLAttributes<HTMLProgressElement>, HTMLProgressElement>
  q: DetailedHTMLProps<QuoteHTMLAttributes<HTMLQuoteElement>, HTMLQuoteElement>
  rp: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  rt: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  ruby: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  s: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  samp: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  search: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  slot: DetailedHTMLProps<SlotHTMLAttributes<HTMLSlotElement>, HTMLSlotElement>
  script: DetailedHTMLProps<ScriptHTMLAttributes<HTMLScriptElement>, HTMLScriptElement>
  section: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  select: DetailedHTMLProps<SelectHTMLAttributes<HTMLSelectElement>, HTMLSelectElement>
  small: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  source: DetailedHTMLProps<SourceHTMLAttributes<HTMLSourceElement>, HTMLSourceElement>
  span: DetailedHTMLProps<HTMLAttributes<HTMLSpanElement>, HTMLSpanElement>
  strong: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  style: DetailedHTMLProps<StyleHTMLAttributes<HTMLStyleElement>, HTMLStyleElement>
  sub: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  summary: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  sup: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  table: DetailedHTMLProps<TableHTMLAttributes<HTMLTableElement>, HTMLTableElement>
  template: DetailedHTMLProps<HTMLAttributes<HTMLTemplateElement>, HTMLTemplateElement>
  tbody: DetailedHTMLProps<HTMLAttributes<HTMLTableSectionElement>, HTMLTableSectionElement>
  td: DetailedHTMLProps<TdHTMLAttributes<HTMLTableDataCellElement>, HTMLTableDataCellElement>
  textarea: DetailedHTMLProps<TextareaHTMLAttributes<HTMLTextAreaElement>, HTMLTextAreaElement>
  tfoot: DetailedHTMLProps<HTMLAttributes<HTMLTableSectionElement>, HTMLTableSectionElement>
  th: DetailedHTMLProps<ThHTMLAttributes<HTMLTableHeaderCellElement>, HTMLTableHeaderCellElement>
  thead: DetailedHTMLProps<HTMLAttributes<HTMLTableSectionElement>, HTMLTableSectionElement>
  time: DetailedHTMLProps<TimeHTMLAttributes<HTMLTimeElement>, HTMLTimeElement>
  title: DetailedHTMLProps<HTMLAttributes<HTMLTitleElement>, HTMLTitleElement>
  tr: DetailedHTMLProps<HTMLAttributes<HTMLTableRowElement>, HTMLTableRowElement>
  track: DetailedHTMLProps<TrackHTMLAttributes<HTMLTrackElement>, HTMLTrackElement>
  u: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  ul: DetailedHTMLProps<HTMLAttributes<HTMLUListElement>, HTMLUListElement>
  'var': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  video: DetailedHTMLProps<VideoHTMLAttributes<HTMLVideoElement>, HTMLVideoElement>
  wbr: DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>
  webview: DetailedHTMLProps<WebViewHTMLAttributes<HTMLElement>, HTMLElement>
  svg: SVGProps<SVGSVGElement>
  animate: SVGProps<SVGElement> // TODO: It is SVGAnimateElement but is not in TypeScript's lib.dom.d.ts for now.
  animateMotion: SVGProps<SVGElement>
  animateTransform: SVGProps<SVGElement> // TODO: It is SVGAnimateTransformElement but is not in TypeScript's lib.dom.d.ts for now.
  circle: SVGProps<SVGCircleElement>
  clipPath: SVGProps<SVGClipPathElement>
  defs: SVGProps<SVGDefsElement>
  desc: SVGProps<SVGDescElement>
  ellipse: SVGProps<SVGEllipseElement>
  feBlend: SVGProps<SVGFEBlendElement>
  feColorMatrix: SVGProps<SVGFEColorMatrixElement>
  feComponentTransfer: SVGProps<SVGFEComponentTransferElement>
  feComposite: SVGProps<SVGFECompositeElement>
  feConvolveMatrix: SVGProps<SVGFEConvolveMatrixElement>
  feDiffuseLighting: SVGProps<SVGFEDiffuseLightingElement>
  feDisplacementMap: SVGProps<SVGFEDisplacementMapElement>
  feDistantLight: SVGProps<SVGFEDistantLightElement>
  feDropShadow: SVGProps<SVGFEDropShadowElement>
  feFlood: SVGProps<SVGFEFloodElement>
  feFuncA: SVGProps<SVGFEFuncAElement>
  feFuncB: SVGProps<SVGFEFuncBElement>
  feFuncG: SVGProps<SVGFEFuncGElement>
  feFuncR: SVGProps<SVGFEFuncRElement>
  feGaussianBlur: SVGProps<SVGFEGaussianBlurElement>
  feImage: SVGProps<SVGFEImageElement>
  feMerge: SVGProps<SVGFEMergeElement>
  feMergeNode: SVGProps<SVGFEMergeNodeElement>
  feMorphology: SVGProps<SVGFEMorphologyElement>
  feOffset: SVGProps<SVGFEOffsetElement>
  fePointLight: SVGProps<SVGFEPointLightElement>
  feSpecularLighting: SVGProps<SVGFESpecularLightingElement>
  feSpotLight: SVGProps<SVGFESpotLightElement>
  feTile: SVGProps<SVGFETileElement>
  feTurbulence: SVGProps<SVGFETurbulenceElement>
  filter: SVGProps<SVGFilterElement>
  foreignObject: SVGProps<SVGForeignObjectElement>
  g: SVGProps<SVGGElement>
  image: SVGProps<SVGImageElement>
  line: SVGLineElementAttributes<SVGLineElement>
  linearGradient: SVGProps<SVGLinearGradientElement>
  marker: SVGProps<SVGMarkerElement>
  mask: SVGProps<SVGMaskElement>
  metadata: SVGProps<SVGMetadataElement>
  mpath: SVGProps<SVGElement>
  path: SVGProps<SVGPathElement>
  pattern: SVGProps<SVGPatternElement>
  polygon: SVGProps<SVGPolygonElement>
  polyline: SVGProps<SVGPolylineElement>
  radialGradient: SVGProps<SVGRadialGradientElement>
  rect: SVGProps<SVGRectElement>
  set: SVGProps<SVGSetElement>
  stop: SVGProps<SVGStopElement>
  switch: SVGProps<SVGSwitchElement>
  symbol: SVGProps<SVGSymbolElement>
  text: SVGTextElementAttributes<SVGTextElement>
  textPath: SVGProps<SVGTextPathElement>
  tspan: SVGProps<SVGTSpanElement>
  use: SVGProps<SVGUseElement>
  view: SVGProps<SVGViewElement>
}
