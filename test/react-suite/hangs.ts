// Tests of React's that never finish on riakuto: a loop that does not yield, which Vitest cannot
// interrupt. The riakuto run reports them as failing without running them. Each one is a
// difference in itself (keys: file under packages/, then the test's full name).
export const hangs: Record<string, string[]> = {
  'react-dom/src/__tests__/ReactUpdates-test.js': [
    'ReactUpdates does not fall into an infinite update loop',
    'ReactUpdates does not fall into an infinite update loop with useLayoutEffect',
    'ReactUpdates can recover after falling into an infinite update loop',
    'ReactUpdates does not fall into mutually recursive infinite update loop with same container',
    'ReactUpdates does not fall into an infinite error loop',
    'ReactUpdates prevents infinite update loop triggered by synchronous updates in useEffect',
    'ReactUpdates throws when sync render-phase update loop is detected with force-throw enabled',
    'ReactUpdates prevents infinite update loop triggered by too many updates in ref callbacks',
  ],
}
