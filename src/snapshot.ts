import { name, norm, role, visible } from "./a11y.ts";
import { isDenied } from "./policy.ts";

export interface Item {
  id: number;
  el: Element;
  role: string;
  name: string;
  line: string;
}

export interface Snapshot {
  generation: number;
  url: string;
  title: string;
  items: Item[];
  text: string;
}

const SEL =
  "a[href], a[download], button, input:not([type=hidden]), select, textarea, summary, [contenteditable=''], [contenteditable=true], [role=button], [role=link], [role=checkbox], [role=radio], [role=tab], [role=menuitem], [role=switch], [role=combobox], [role=textbox], [role=option], [tabindex]:not([tabindex='-1'])";

function collect(root: Document | ShadowRoot, out: Element[]): void {
  for (const el of Array.from(root.querySelectorAll("*"))) {
    if (out.length >= 300) return;
    if (el.matches(SEL) && visible(el) && !isDenied(el)) out.push(el);
    const sr = (el as HTMLElement).shadowRoot;
    if (sr) collect(sr, out);
    if (el.tagName === "IFRAME") {
      try {
        const d = (el as HTMLIFrameElement).contentDocument;
        if (d) collect(d, out);
      } catch {
        // cross-origin: out of reach by design
      }
    }
  }
}

function inView(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const h = el.ownerDocument.defaultView?.innerHeight ?? 0;
  return r.bottom > 0 && r.top < h;
}

/** `[12] button "Download report" (download, in view)`, `[13] textbox "Company" = "ACME"`, `[14] link "Pricing" → /pricing`. */
function lineOf(id: number, el: Element): string {
  const r = role(el);
  const flags: string[] = [];
  if (el.hasAttribute("download")) flags.push("download");
  if ((el as HTMLButtonElement).disabled) flags.push("disabled");
  if ((el as HTMLInputElement).checked) flags.push("checked");
  if (el.getAttribute("type") === "password") flags.push("password");
  flags.push(inView(el) ? "in view" : "off-screen");
  const input = el as HTMLInputElement;
  const value =
    r === "textbox" || r === "combobox"
      ? el.getAttribute("type") === "password"
        ? ""
        : input.value || (el.hasAttribute("contenteditable") ? norm(el.textContent) : "")
      : "";
  const href = el.tagName === "A" ? el.getAttribute("href") : null;
  return `[${id}] ${r} "${name(el)}"${value ? ` = "${value.slice(0, 80)}"` : ""}${href ? ` → ${href.slice(0, 100)}` : ""} (${flags.join(", ")})`;
}

let generation = 0;

/** Reads the page without touching it: ids live in the returned snapshot, never in the DOM. */
export function snapshot(doc: Document, maxText = 6000): Snapshot {
  const els: Element[] = [];
  collect(doc, els);
  const items = els.map((el, i) => ({
    id: i + 1,
    el,
    role: role(el),
    name: name(el),
    line: lineOf(i + 1, el),
  }));
  return {
    generation: ++generation,
    url: doc.location?.href ?? "",
    title: doc.title,
    items,
    text: norm(doc.body?.textContent ?? doc.body?.textContent).slice(0, maxText),
  };
}

export const render = (s: Snapshot): string =>
  `URL: ${s.url}\nTitle: ${s.title}\n\n${s.items.map((i) => i.line).join("\n") || "(no interactive elements)"}\n\nPage text:\n${s.text}`;
