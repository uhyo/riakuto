// The client of react-server-dom-webpack, for rsc.test.tsx. It is a CommonJS package, whose
// `require('react')` a test cannot alias: it is bundled, with React taken from where the test
// puts it (react.cjs), which is riakuto/compat when the test is run on it.
export { createFromReadableStream as forSsr } from 'react-server-dom-webpack/client.edge'
export { createFromReadableStream, encodeReply } from 'react-server-dom-webpack/client.browser'
