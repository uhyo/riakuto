// use-sync-external-store ships CommonJS only. A bundler applies the `react` alias to its
// require() calls, but Vitest runs CommonJS dependencies untransformed, which would load the real
// React next to riakuto. The compat test project therefore aliases the package to this file:
// a port of its with-selector helper on top of whatever `react` resolves to.
import { useDebugValue, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'

export { useSyncExternalStore }

export function useSyncExternalStoreWithSelector<Snapshot, Selection>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => Snapshot,
  getServerSnapshot: undefined | null | (() => Snapshot),
  selector: (snapshot: Snapshot) => Selection,
  isEqual?: (a: Selection, b: Selection) => boolean,
): Selection {
  const instRef = useRef<{ hasValue: boolean; value: Selection | null } | null>(null)
  const inst = (instRef.current ||= { hasValue: false, value: null })
  const [getSelection, getServerSelection] = useMemo(() => {
    let hasMemo = false
    let memoizedSnapshot: Snapshot
    let memoizedSelection: Selection
    const memoizedSelector = (nextSnapshot: Snapshot) => {
      if (!hasMemo) {
        hasMemo = true
        memoizedSnapshot = nextSnapshot
        const nextSelection = selector(nextSnapshot)
        if (isEqual !== undefined && inst.hasValue) {
          const currentSelection = inst.value as Selection
          if (isEqual(currentSelection, nextSelection)) return (memoizedSelection = currentSelection)
        }
        return (memoizedSelection = nextSelection)
      }
      const prevSelection = memoizedSelection
      if (Object.is(memoizedSnapshot, nextSnapshot)) return prevSelection
      const nextSelection = selector(nextSnapshot)
      if (isEqual !== undefined && isEqual(prevSelection, nextSelection)) {
        memoizedSnapshot = nextSnapshot
        return prevSelection
      }
      memoizedSnapshot = nextSnapshot
      return (memoizedSelection = nextSelection)
    }
    const maybeGetServerSnapshot = getServerSnapshot === undefined ? null : getServerSnapshot
    return [() => memoizedSelector(getSnapshot()), maybeGetServerSnapshot === null ? undefined : () => memoizedSelector(maybeGetServerSnapshot())]
  }, [getSnapshot, getServerSnapshot, selector, isEqual])
  const value = useSyncExternalStore(subscribe, getSelection, getServerSelection)
  useEffect(() => {
    inst.hasValue = true
    inst.value = value
  }, [value])
  useDebugValue(value)
  return value
}

// What `import x from` gives for the CommonJS module (zustand/traditional reads it so).
export default { useSyncExternalStore, useSyncExternalStoreWithSelector }
