// The menus are shadcn's Select (Radix) since build 140, and Radix reaches for
// browser globals a bare jsdom-in-node setup doesn't hand out: DOM classes it
// `instanceof`-checks, ResizeObserver for the popup's sizing, pointer capture,
// scrollIntoView. Every UI test that renders a Dropdown calls this once, right
// after it builds its JSDOM.
export function radixEnv(dom) {
  const w = dom.window;
  for (const k of [
    "HTMLElement", "HTMLFormElement", "HTMLSelectElement", "HTMLInputElement", "Element",
    "Node", "NodeFilter", "DocumentFragment", "ShadowRoot", "Event", "CustomEvent",
    "KeyboardEvent", "MouseEvent", "PointerEvent", "FocusEvent", "MutationObserver",
    "DOMRect", "getComputedStyle",
  ]) {
    // Assigned even where node has its own (Event, CustomEvent): jsdom only
    // dispatches events built from ITS classes.
    if (w[k]) globalThis[k] = k === "getComputedStyle" ? w[k].bind(w) : w[k];
  }
  class RO { observe() {} unobserve() {} disconnect() {} }
  w.ResizeObserver ??= RO;
  globalThis.ResizeObserver ??= RO;
  const raf = (cb) => setTimeout(() => cb(Date.now()), 0);
  w.requestAnimationFrame ??= raf;
  globalThis.requestAnimationFrame ??= raf;
  globalThis.cancelAnimationFrame ??= clearTimeout;
  const P = w.Element.prototype;
  P.scrollIntoView ??= function () {};
  P.hasPointerCapture ??= () => false;
  P.setPointerCapture ??= () => {};
  P.releasePointerCapture ??= () => {};
}
