// What Node's `util.format` makes of the arguments of a `console` call, for the parts these tests
// rely on, so that they can also run in a browser. React passes a format string and its arguments.
export function format(...args: any[]): string {
  let i = 0
  let out = ''
  if (typeof args[0] === 'string') {
    i = 1
    out = args[0].replace(/%([sdifjoOc%])/g, (m, k: string) => {
      if (k === '%') return '%'
      if (i >= args.length) return m
      const a = args[i++]
      switch (k) {
        case 'd':
          return typeof a === 'object' && a !== null ? 'NaN' : String(Number(a))
        case 'i':
          return String(parseInt(a))
        case 'f':
          return String(parseFloat(a))
        case 'j':
          return JSON.stringify(a)
        case 'c':
          return ''
        default:
          return show(a)
      }
    })
  }
  for (; i < args.length; i++) out += (out === '' && i === 0 ? '' : ' ') + (typeof args[i] === 'string' ? args[i] : show(args[i]))
  return out
}

function show(a: unknown): string {
  if (typeof a === 'string') return a
  if (a instanceof Error) return a.stack ?? String(a)
  if (typeof a === 'object' && a !== null) {
    try {
      return JSON.stringify(a)
    } catch {
      return String(a)
    }
  }
  return String(a)
}
