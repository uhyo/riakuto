// The compat project's guard (guard.ts) for a browser, where there is no module cache to look in:
// the development builds of `react` and `react-dom` tell the React DevTools hook when they load.
import { afterAll, expect } from 'vitest'

const loaded: string[] = []
;(globalThis as any).__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= {
  supportsFiber: false,
  registerInternalModuleStart: (e: Error) => void loaded.push(String(e.stack).split('\n')[1] ?? ''),
  registerInternalModuleStop: () => {},
}

afterAll(() => {
  expect(loaded, 'the real React was loaded in the riakuto/compat test project').toEqual([])
})
