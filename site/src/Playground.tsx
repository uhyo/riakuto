import { useEffect, useRef, useState } from 'riakuto'
import { examples } from './examples.ts'
import { jsxImportSourceOf, previewDocument } from './preview.ts'

interface Props {
  /** Where the files of the package are served, as an absolute URL ending in '/'. */
  packageUrl: string
}

interface Line {
  level: string
  text: string
}

// The program is kept in the address, so that a link to the playground shows it.
const encode = (code: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(code))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const decode = (text: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))

async function compile(code: string) {
  const { transform } = await import('sucrase')
  return transform(code, {
    transforms: ['typescript', 'jsx'],
    jsxRuntime: 'automatic',
    jsxImportSource: jsxImportSourceOf(code),
    production: true,
  }).code
}

/** An editor on the left and the program running on the right, in an iframe of its own origin. */
export function Playground({ packageUrl }: Props) {
  const [code, setCode] = useState(examples[0].code)
  const [doc, setDoc] = useState<string | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [runs, setRuns] = useState(0)
  // Run again: the program in the editor is compiled again, so that an error in it is not hidden by the last one that ran.
  const [requests, setRequests] = useState(0)
  const requestsSeen = useRef(0)

  // The address can hold a program: taken after hydration, since the server rendered the first example.
  useEffect(() => {
    const m = /^#code=(.+)$/.exec(location.hash)
    if (m) {
      try {
        setCode(decode(m[1]))
      } catch {
        // Not a program of this playground: keep the example.
      }
    }
  }, [])

  // Compiles the program a moment after the last edit, or at once on Run again, and runs it.
  useEffect(() => {
    let current = true
    const now = requests !== requestsSeen.current
    requestsSeen.current = requests
    const timer = setTimeout(() => {
      compile(code).then(
        (js) => {
          if (!current) return
          setLines([])
          setDoc(previewDocument(js, packageUrl))
          setRuns((n) => n + 1)
          history.replaceState(null, '', '#code=' + encode(code))
        },
        (error: Error) => {
          if (current) setLines([{ level: 'error', text: error.message }])
        },
      )
    }, now ? 0 : 400)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [code, packageUrl, requests])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.source === 'riakuto-playground') {
        setLines((ls) => [...ls, { level: e.data.level, text: e.data.text }])
      }
    }
    addEventListener('message', onMessage)
    return () => removeEventListener('message', onMessage)
  }, [])

  return (
    <div className="playground">
      <div className="playground-bar">
        <label>
          Example{' '}
          <select
            value={examples.findIndex((e) => e.code === code)}
            onChange={(e) => {
              const i = Number(e.currentTarget.value)
              if (i >= 0) setCode(examples[i].code)
            }}
          >
            <option value={-1} disabled>
              Your code
            </option>
            {examples.map((e, i) => (
              <option key={e.name} value={i}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setRequests((n) => n + 1)}>
          Run again
        </button>
      </div>
      <textarea
        className="playground-editor"
        aria-label="Code"
        spellCheck={false}
        value={code}
        onChange={(e) => setCode(e.currentTarget.value)}
        onKeyDown={(e) => {
          // Tab indents instead of leaving the editor; Escape and then Tab still leaves it.
          if (e.key !== 'Tab' || e.shiftKey) return
          e.preventDefault()
          const el = e.currentTarget
          el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end')
          setCode(el.value)
        }}
      />
      <div className="playground-output">
        {doc && <iframe key={runs} title="Preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={doc} />}
        <ul className="playground-console" aria-label="Console">
          {lines.map((l, i) => (
            <li key={i} className={l.level}>
              {l.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
