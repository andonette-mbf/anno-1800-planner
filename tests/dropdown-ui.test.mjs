// The shared Dropdown, driven in jsdom the way a player drives it.
//
// Build 65 replaced eleven native <select>s with a hand-rolled menu; build 140
// put shadcn's Select (Radix) underneath. Radix owns the popup and the keys
// now, so what this pins is the <select>-shaped contract our adapter adds on
// top — the things a <select> did without being asked:
//
//  - picking the value that is ALREADY selected still fires onChange, and a
//    ＋Add menu that sits on value="" forever fires on every pick.
//  - "" is an ordinary option value (Radix refuses it; the adapter encodes it).
//  - a disabled option is inert AND never becomes the button's label. The
//    growth menu's "no residents" notes carry an empty value, so a naive
//    lookup shows one of those instead of the placeholder on every empty menu.
//  - the keyboard still works: arrows move, Enter commits, Escape closes.
import { execSync } from "node:child_process";
import { JSDOM } from "jsdom";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const out = path.join(here, "build");

execSync("npx tsc -p tests/tsconfig.dropdown.json", { cwd: root, stdio: "inherit" });

const dom = new JSDOM("<!doctype html><div id=root></div>", { url: "https://x.test/" });
global.IS_REACT_ACT_ENVIRONMENT = true;
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
// jsdom has no layout, so it ships no scrollIntoView — the component calls it
// to keep the highlighted row visible.
dom.window.Element.prototype.scrollIntoView = function () {};
(await import("./radix-env.mjs")).radixEnv(dom);

const React = (await import("react")).default;
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const DD = await import(path.join(out, "components/ui/Dropdown.js"));
const Dropdown = DD.Dropdown ?? DD.default?.Dropdown ?? DD.default;

let ok = 0;
const eq = (a, b, msg) => {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) {
    console.error(`FAIL - ${msg}\n  expected ${B}\n  got      ${A}`);
    process.exit(1);
  }
  ok++;
  console.log(`ok - ${msg}`);
};

const container = document.getElementById("root");
const reactRoot = createRoot(container);

const picks = [];
let value = "";
let options = [];
let placeholder;

function App() {
  return React.createElement(Dropdown, {
    ariaLabel: "Test menu",
    placeholder,
    value,
    options,
    onChange: (v) => picks.push(v),
  });
}

const render = () => act(async () => reactRoot.render(React.createElement(App)));
const btn = () => container.querySelector(".ddbtn");
const pop = () => document.body.querySelector(".ddpop");
const opts = () => [...(pop()?.querySelectorAll('[role="option"]') ?? [])];
const groups = () => [...(pop()?.querySelectorAll(".ddgrp") ?? [])].map((e) => e.textContent);
const label = () => btn().textContent;
const fire = (el, type, init = {}) =>
  act(async () => {
    el.dispatchEvent(new dom.window[type === "click" ? "MouseEvent" : "KeyboardEvent"](type, { bubbles: true, cancelable: true, ...init }));
    // Radix moves focus into the open list on a timer.
    await new Promise((r) => setTimeout(r, 20));
  });
// Once open, the list has the focus and the keys — as in a browser.
const key = (k) => fire(document.activeElement, "keydown", { key: k });

// ---- rendering -----------------------------------------------------------
options = [
  { value: "a", label: "Alpha" },
  { group: "Group B", options: [{ value: "b", label: "Beta" }, { value: "c", label: "Gamma" }] },
];
placeholder = "Pick one…";
await render();

eq(btn().tagName, "BUTTON", "renders a button, not a native select");
eq(label(), "Pick one…", "empty value shows the placeholder");
eq(pop(), null, "list is closed until asked for");

await fire(btn(), "click");
eq(
  opts().map((o) => o.textContent),
  ["Alpha", "Beta", "Gamma"],
  "opening lists every option, groups flattened in order"
);
eq(groups(), ["Group B"], "optgroup labels survive as group headers");

// ---- picking -------------------------------------------------------------
await fire(opts()[2], "click");
eq(picks, ["c"], "clicking an option reports its value");
eq(pop(), null, "picking closes the list");

// The ＋Add menus depend on this: the parent never takes the value, the menu
// stays on "", and the second "add this questline" must not be swallowed.
await fire(btn(), "click");
await fire(opts()[2], "click");
eq(picks, ["c", "c"], "a menu parked on the empty value fires on every pick");

value = "c";
await render();
eq(label(), "Gamma", "the button shows the selected option's label");

await fire(btn(), "click");
eq(
  opts().filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.textContent),
  ["Gamma"],
  "the selected row is marked selected"
);
await fire(opts()[2], "click");
eq(picks, ["c", "c", "c"], "re-picking the current value fires again, as a <select> does");

// ---- the empty value is a real choice ------------------------------------
picks.length = 0;
options = [
  { value: "", label: "— none —" },
  { value: "a", label: "Alpha" },
];
value = "a";
await render();
await fire(btn(), "click");
await fire(opts()[0], "click");
eq(picks, [""], "an option whose value is the empty string reports it as such");
value = "";
await render();
eq(label(), "— none —", "and it labels the button when it is the value");

// ---- disabled notes ------------------------------------------------------
picks.length = 0;
value = "";
options = [
  { value: "x", label: "Real choice" },
  { value: "", label: "— no residents: Beer, Wine", disabled: true },
];
await render();
eq(label(), "Pick one…", "a disabled empty-value note never becomes the button label");

await fire(btn(), "click");
await fire(opts()[1], "click");
eq(picks, [], "a disabled option cannot be picked");
eq(!!pop(), true, "clicking a disabled option leaves the list open");

// ---- keyboard ------------------------------------------------------------
await key("Escape");
eq(pop(), null, "Escape closes the list");

await fire(btn(), "keydown", { key: "ArrowDown" });
eq(!!pop(), true, "ArrowDown opens the list");
await key("ArrowDown");
await key("ArrowUp");
await key("Enter");
eq(picks, ["x"], "arrow keys move and Enter commits, skipping the disabled note");

console.log(`\nDROPDOWN UI TESTS PASSED (${ok} checks)`);
