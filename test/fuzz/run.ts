// Runs a program on one library and records what can be compared with the other: the DOM after each
// step (with node identities, so a needless remount shows), the order of effects, refs, lifecycles
// and click handlers, and for a hydrated run the server's HTML and the hydration errors.
import type { Lib } from './libs'
import { includeKnown } from './known'
import { build, log, type Program } from './model'

export interface StepTrace {
  dom: string
  log: string[]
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
export function snapshot(root: Node, ids: WeakMap<Node, number>, counter: { n: number }): string {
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
    if (n.nodeType === 3) out.push(`${pad}${JSON.stringify((n as Text).data)}${inTextarea ? '' : ` #${id(n)}`}`)
    // Known (text-separator-comments): React leaves the <!-- --> between two server texts in the DOM after hydrating
    // (and after unmounting), riakuto removes them. Neither is visible.
    else if (n.nodeType === 8 && !includeKnown && (n as Comment).data === ' ') return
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
const sortAttributes = (html: string) =>
  includeKnown ? html : html.replace(/<([a-z][\w-]*)((?:\s+[^\s=>\/]+(?:="[^"]*")?)*)\s*(\/?)>/g, (_, tag, attrs: string, close) => `<${tag}${(attrs.match(/\s+[^\s=>\/]+(?:="[^"]*")?/g) ?? []).map((a) => a.trim()).sort().map((a) => ' ' + a).join('')}${close}>`)

const msg = (e: unknown) => String((e as any)?.message ?? e).split('\n')[0]

export interface RunOptions {
  mode: 'client' | 'hydrate'
  /** After each step, click every element in document order and record what the handlers log. */
  clicks?: boolean
}

export async function run(lib: Lib, p: Program, { mode, clicks = false }: RunOptions): Promise<Trace> {
  const c = document.createElement('div')
  document.body.append(c)
  const ids = new WeakMap<Node, number>()
  const counter = { n: 0 }
  const trace: Trace = { steps: [], unmount: [] }
  let recoverable = 0
  log.length = 0
  let root: { render(el: any): void; unmount(): void } | undefined
  try {
    for (let i = 0; i < p.steps; i++) {
      const el = build(lib, p.tree, i)
      const step: StepTrace = { dom: '', log: [] }
      try {
        if (i === 0 && mode === 'hydrate') {
          const html = lib.renderToString(el)
          trace.html = sortAttributes(html)
          c.innerHTML = html
          await lib.act(async () => {
            root = lib.hydrateRoot(c, el, { onRecoverableError: () => recoverable++ })
          })
        } else {
          root ??= lib.createRoot(c)
          await lib.act(async () => root!.render(el))
        }
      } catch (e) {
        step.error = msg(e)
      }
      step.dom = snapshot(c, ids, counter)
      step.log = log.splice(0)
      if (clicks && !step.error) {
        step.clicks = []
        for (const t of [...c.querySelectorAll('*')]) {
          await lib.act(async () => void t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
          step.clicks.push(`[${t.localName}] ${log.splice(0).join(' | ')}`)
        }
        const after = snapshot(c, ids, counter)
        if (after !== step.dom) step.clicks.push('DOM after clicks:\n' + after)
      }
      trace.steps.push(step)
      if (step.error) break
    }
    if (mode === 'hydrate') trace.recoverable = recoverable
    try {
      await lib.act(async () => root?.unmount())
    } catch (e) {
      trace.unmount.push('error: ' + msg(e))
    }
    trace.unmount.push(...log.splice(0))
  } finally {
    c.remove()
  }
  return trace
}
