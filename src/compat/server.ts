// `riakuto/compat/server`: alias `react-dom/server` to this module.
import './setup'
import { renderToString as render, renderToReadableStream as stream, type RenderToReadableStreamOptions } from '../server'

export const renderToString = (children: any, options?: any): string => render(children, options)

/** As in React, except that the content of a boundary arrives as a `<template for>` instead of a script. */
export const renderToReadableStream = (children: any, options?: RenderToReadableStreamOptions) => stream(children, options)

export default { renderToString, renderToReadableStream }
