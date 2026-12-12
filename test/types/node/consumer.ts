// An application that TypeScript checks with `"module": "nodenext"`, as Node resolves it: the
// declarations in dist/ must name their files with extensions. Checked by `npm run test:dist`.
import { createElement, useState, type ReactNode } from 'riakuto'
import { jsx } from 'riakuto/jsx-runtime'
import { c } from 'riakuto/compiler-runtime'
import { renderToString } from 'riakuto/server'
import React, { Component, type FC } from 'riakuto/compat'
import { jsx as compatJsx } from 'riakuto/compat/jsx-runtime'
import { flushSync } from 'riakuto/compat/dom'
import { createRoot, hydrateRoot } from 'riakuto/compat/client'
import { renderToPipeableStream, renderToReadableStream } from 'riakuto/compat/server'
import { prerender, prerenderToNodeStream } from 'riakuto/compat/static'
import { act } from 'riakuto/compat/test-utils'
import 'riakuto/compat/external-classes'

const Count = () => {
  const [n, setN] = useState(0)
  return createElement('button', { onClick: () => setN(n + 1) }, n)
}
const node: ReactNode = jsx(Count, {})
const html: string = renderToString(node)
const cache: unknown[] = c(1)

class Hello extends Component<{ name: string }> {
  render() {
    return compatJsx('b', { children: this.props.name })
  }
}
const Greet: FC<{ name: string }> = ({ name }) => compatJsx(Hello, { name })

export function run(container: Element) {
  createRoot(container).render(React.createElement(Greet, { name: 'x' }))
  hydrateRoot(container, React.createElement(Greet, { name: 'y' }))
  flushSync(() => {})
  act(() => {})
}
export { html, cache, renderToPipeableStream, renderToReadableStream, prerender, prerenderToNodeStream }
