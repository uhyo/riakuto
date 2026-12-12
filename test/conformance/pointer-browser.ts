// In a real browser the mouse of the page is somewhere, and Chromium tells the element under it
// when that changes, also when an element is mounted or removed there, at a time of its own. Those
// mouseover and mouseout events reach the root and run onMouseEnter and onMouseLeave between the
// steps of a test that dispatches its own. The tests dispatch every mouse event they mean to, so
// the browser's own are stopped before they reach anything.
for (const type of ['mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave']) {
  window.addEventListener(
    type,
    (e) => {
      if (e.isTrusted) e.stopImmediatePropagation()
    },
    true,
  )
}
