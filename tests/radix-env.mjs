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

// The search boxes are shadcn too (build 141, components/ui/Suggest): a real
// <input> with a Command list in a popover where a <datalist> used to be.
// `offered(el, q)` is what a test asks of one — type `q`, read what the list
// offers, and leave the box as it was with its list shut. The list draws at
// most 60 rows, so ask with a query that narrows it, not for "everything".
export function suggestTools(dom, act) {
  const w = dom.window;
  const set = Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, "value").set;
  const type = (el, v) =>
    act(async () => {
      set.call(el, v);
      el.dispatchEvent(new w.Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
  const rows = (el) => [
    ...(w.document.getElementById(el.getAttribute("aria-controls"))?.querySelectorAll(".sugopt") ?? []),
  ];
  const offered = async (el, q = "") => {
    const was = el.value;
    // Focus opens the list by itself — typing "" into an empty box is no
    // change, so React would never hear it.
    await act(async () => {
      el.dispatchEvent(new w.FocusEvent("focusin", { bubbles: true }));
    });
    await type(el, q);
    const out = rows(el).map((r) => r.getAttribute("data-value-text"));
    await type(el, was);
    await act(async () => {
      el.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    return out;
  };
  return { type, rows, offered };
}
