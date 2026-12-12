// Runs a program on one library and records what can be compared with the other: the DOM after each
// step (with node identities, so a needless remount shows), the order of effects, refs, lifecycles
// and click handlers, and for a hydrated run the server's HTML and the hydration errors.
import type { Lib } from './libs'
import { includeKnown } from './known'
import { buildRoot, log, world, type Program } from './model'

export interface StepTrace {
  dom: string
  log: string[]
  /** After the promises of the step were resolved, round after round, if any were waited on. */
  settled?: { dom: string; log: string[] }[]
  clicks?: string[]
  error?: string
}
export interface Trace {
  html?: string
  recoverable?: number
  steps: StepTrace[]
  unmount: string[]
}

/** Serializes a DOM subtree as lines: attributes sorted, the style declarations sorted, the live
 * value of form controls, and for every node the number it got when first seen in this run. */
export function snapshot(root: Node, ids: WeakMap<Node, number>, counter: { n: number }, edited = false): string {
  const out: string[] = []
  const id = (n: Node) => {
    let i = ids.get(n)
    if (i == null) ids.set(n, (i = counter.n++))
    return i
  }
  const walk = (n: Node, depth: number) => {
    const pad = '  '.repeat(depth)
    // Known (textarea-text-replaced): riakuto puts a new text node in a <textarea> on every update, React keeps it.
    const inTextarea = !includeKnown && n.parentNode && (n.parentNode as Element).localName === 'textarea'
    // Known (textarea-default-after-edit): once a controlled <textarea> is edited, React writes its defaultValue
    // into its text again, riakuto leaves the text alone. Only a form reset sees it.
    if (n.nodeType === 3 && inTextarea && edited) return
    // Known (empty-text-nodes): where React keeps an empty text node (an error in hidden content, for one), riakuto may
    // have none. Neither is visible.
    if (n.nodeType === 3 && !includeKnown && !inTextarea && (n as Text).data === '') return
    if (n.nodeType === 3) out.push(`${pad}${JSON.stringify((n as Text).data)}${inTextarea ? '' : ` #${id(n)}`}`)
    // Known (text-separator-comments): React leaves the <!-- --> between two server texts in the DOM after hydrating
    // (and after unmounting), riakuto removes them. Neither is visible.
    else if (n.nodeType === 8 && !includeKnown && (n as Comment).data === ' ') return
    // Known (boundary-comments-after-hydration): React leaves the <!--$--> and <!--/$--> of a hydrated Suspense boundary
    // and the <!--&--> and <!--/&--> of an <Activity> in the DOM; riakuto removes some of them. Neither is visible.
    else if (n.nodeType === 8 && !includeKnown && /^\/?[$&]$/.test((n as Comment).data)) return
    else if (n.nodeType === 8) out.push(`${pad}<!--${(n as Comment).data}--> #${id(n)}`)
    else if (n.nodeType === 1) {
      const el = n as HTMLElement
      const attrs = [...el.attributes]
        .map((a) => {
          let v = a.value
          if (a.name === 'style')
            v = v
              .split(';')
              .map((d) => d.trim())
              .filter(Boolean)
              .sort()
              .join('; ')
          return `${a.namespaceURI ? a.namespaceURI.split('/').pop() + ':' : ''}${a.name}=${JSON.stringify(v)}`
        })
        .sort()
      const live: string[] = []
      if (el.localName === 'input') live.push(`.value=${JSON.stringify((el as HTMLInputElement).value)}`, `.checked=${(el as HTMLInputElement).checked}`)
      if (el.localName === 'textarea' || el.localName === 'select') live.push(`.value=${JSON.stringify((el as HTMLInputElement).value)}`)
      if (el.localName === 'option') live.push(`.selected=${(el as HTMLOptionElement).selected}`)
      if (el.localName === 'video') live.push(`.muted=${(el as HTMLVideoElement).muted}`)
      out.push(`${pad}<${el.localName} #${id(n)}${[...attrs, ...live].map((a) => ' ' + a).join('')}>`)
      for (const c of el.childNodes) walk(c, depth + 1)
    }
  }
  for (const c of root.childNodes) walk(c, 0)
  return out.join('\n')
}

/** Known (ssr-attribute-order): React writes some attributes of an <input> in an order of its own. Sorts them. */
const sortAttributes = (html: string) => devTemplate(sortAttributesOnly(html))
/** Known (template-dev-attributes): in a development build React writes the error and its component stack on the
 * <template> of a boundary that it left to the client. Takes them out. */
const devTemplate = (html: string) => (includeKnown ? html : html.replace(/<!--\$!--><template[^>]*>/g, '<!--$!--><template>'))
const sortAttributesOnly = (html: string) =>
  includeKnown ? html : html.replace(/<([a-z][\w-]*)((?:\s+[^\s=>\/]+(?:="[^"]*")?)*)\s*(\/?)>/g, (_, tag, attrs: string, close) => `<${tag}${(attrs.match(/\s+[^\s=>\/]+(?:="[^"]*")?/g) ?? []).map((a) => a.trim()).sort().map((a) => ' ' + a).join('')}${close}>`)

// Only that something was thrown is compared: the messages of the two libraries are their own.
const msg = (e: unknown) => (includeKnown ? String((e as any)?.message ?? e).split('\n')[0] : 'thrown')

export interface RunOptions {
  mode: 'client' | 'hydrate'
  /** After each step, click every element in document order and record what the handlers log. */
  clicks?: boolean
  /** After each step, type into every text field, pick in every select, and move the focus through every element. */
  edits?: boolean
  /** The tree in a <StrictMode>. */
  strict?: boolean
  /** Each step after the first rendered in a transition. */
  transition?: boolean
}

const valueSetter = (el: Element) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!

export async function run(lib: Lib, p: Program, { mode, clicks = false, edits = false, strict = false, transition = false }: RunOptions): Promise<Trace> {
  const c = document.createElement('div')
  const pc = document.createElement('div')
  document.body.append(c, pc)
  world.reset()
  world.portal = pc
  const ids = new WeakMap<Node, number>()
  const counter = { n: 0 }
  const trace: Trace = { steps: [], unmount: [] }
  let recoverable = 0
  log.length = 0
  let root: { render(el: any): void; unmount(): void } | undefined
  let edited = false
  const dom = () => {
    const main = snapshot(c, ids, counter, edited)
    return pc.childNodes.length ? `${main}\n--- portal ---\n${snapshot(pc, ids, counter, edited)}` : main
  }
  try {
    for (let i = 0; i < p.steps; i++) {
      world.server = i === 0 && mode === 'hydrate'
      const el = buildRoot(lib, p, i, strict)
      world.server = false
      const step: StepTrace = { dom: '', log: [] }
      try {
        // The external store changes before the step is rendered, and tells its subscribers.
        if (i > 0)
          await lib.act(async () => {
            world.store.v = i
            for (const f of [...world.store.subs]) f()
          })
        if (i === 0 && mode === 'hydrate') {
          const html = lib.renderToString(el)
          trace.html = sortAttributes(html)
          c.innerHTML = html
          await lib.act(async () => {
            root = lib.hydrateRoot(c, el, { onRecoverableError: () => recoverable++ })
          })
        } else {
          root ??= lib.createRoot(c)
          await lib.act(async () => (transition && i > 0 ? lib.startTransition(() => root!.render(el)) : root!.render(el)))
        }
      } catch (e) {
        step.error = msg(e)
      }
      step.dom = dom()
      step.log = log.splice(0)
      // What suspended gets its data, a round at a time (what it renders may suspend on more).
      for (let r = 0; r < 4 && world.pending.length && !step.error; r++) {
        try {
          await lib.act(async () => {
            for (const f of world.pending.splice(0)) f()
          })
        } catch (e) {
          step.error = msg(e)
        }
        ;(step.settled ??= []).push({ dom: dom(), log: log.splice(0) })
      }
      // Known (sibling-prerender-rounds): what was waited on can take riakuto more rounds than React (React starts the
      // siblings of what suspends, so their promises are made in the same round). Only the end of it is compared.
      if (step.settled && !includeKnown) step.settled = [{ dom: step.settled.at(-1)!.dom, log: step.settled.flatMap((x) => x.log) }]
      const all = () => [...c.querySelectorAll('*'), ...pc.querySelectorAll('*')]
      if (clicks && !step.error) {
        step.clicks = []
        for (const t of all()) {
          await lib.act(async () => void t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
          step.clicks.push(`[${t.localName}] ${log.splice(0).join(' | ')}`)
        }
        const after = dom()
        if (after !== step.dom) step.clicks.push('DOM after clicks:\n' + after)
      }
      if (edits && !step.error) {
        edited = true
        step.clicks = []
        for (const t of all()) {
          await lib.act(async () => {
            const name = t.localName
            if (name === 'textarea' || (name === 'input' && !/^(checkbox|radio)$/.test((t as HTMLInputElement).type))) {
              valueSetter(t).call(t, (t as HTMLInputElement).value + '1')
              t.dispatchEvent(new Event('input', { bubbles: true }))
            } else if (name === 'select') {
              valueSetter(t).call(t, 'c')
              t.dispatchEvent(new Event('change', { bubbles: true }))
            }
            ;(t as HTMLElement).focus?.()
          })
          step.clicks.push(`[${t.localName}] ${log.splice(0).join(' | ')} :: ${dom()}`)
        }
        await lib.act(async () => (document.activeElement as HTMLElement | null)?.blur?.())
        step.clicks.push(`blur ${log.splice(0).join(' | ')}`)
      }
      trace.steps.push(step)
      if (step.error) break
    }
    // Known (recoverable-error-twice): see known.ts. Only whether there was one is compared.
    if (mode === 'hydrate') trace.recoverable = includeKnown ? recoverable : Math.min(recoverable, 1)
    try {
      await lib.act(async () => root?.unmount())
    } catch (e) {
      trace.unmount.push('error: ' + msg(e))
    }
    trace.unmount.push(...log.splice(0))
  } finally {
    c.remove()
    pc.remove()
  }
  return trace
}
