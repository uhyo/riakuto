// `gate()` of React's tests: the feature flags of the build that is tested, a stable development
// build of the React version installed. A test that checks what another build does fails on the
// real React and is then left out of the comparison, so a wrong flag here cannot add a difference.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

let flags: Record<string, unknown> | undefined

export function featureFlags() {
  if (flags) return flags
  const file = resolve(process.cwd(), '.react-tests/packages/shared/ReactFeatureFlags.js')
  const out: Record<string, unknown> = {}
  for (const m of readFileSync(file, 'utf8').matchAll(/^export const (\w+)(?:: [^=]+)? =\s*([^;]+);/gm)) {
    try {
      out[m[1]] = new Function('__EXPERIMENTAL__', '__PROFILE__', '__DEV__', '__VARIANT__', `return (${m[2]})`)(false, true, true, false)
    } catch {
      // Not a plain expression.
    }
  }
  return (flags = out)
}

const environment = {
  __DEV__: true,
  build: 'development',
  experimental: false,
  stable: true,
  channel: 'stable',
  modern: false,
  classic: false,
  source: false,
  www: false,
  fb: false,
  variant: false,
  persistent: false,
  FIXME: false,
  TODO: false,
  enableSuspenseList: false,
  enableLegacyHidden: false,
  enableSuspendingDuringWorkLoop: false,
  shouldUseFizzExternalRuntime: false,
  enableUseSyncExternalStoreShim: true,
  enableUseJSStackToTrackPassiveDurations: false,
}

const proxy = () => new Proxy({ ...featureFlags(), ...environment } as Record<string, unknown>, { get: (t, k) => (typeof k === 'string' ? (t[k] ?? false) : undefined) })

export function gate(fn: string | ((flags: Record<string, unknown>) => unknown)) {
  const f = proxy()
  return typeof fn === 'string' ? f[fn] : fn(f)
}
