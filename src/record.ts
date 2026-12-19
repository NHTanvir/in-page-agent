import { name, norm, role } from "./a11y.ts";
import { snapshot } from "./snapshot.ts";

export interface Ladder {
  testid?: string;
  role: string;
  name: string;
  id?: string;
  css: string;
}

export interface Step {
  action: "click" | "type" | "select" | "scroll" | "wait_for";
  target?: Ladder;
  text?: string;
  value?: string;
  direction?: string;
}

export interface Script {
  version: 1;
  task: string;
  origin: string;
  steps: Step[];
}

export function cssPath(el: Element): string {
  const parts: string[] = [];
  for (let c: Element | null = el; c?.parentElement; c = c.parentElement) {
    const same = Array.from(c.parentElement.children).filter((x) => x.tagName === c?.tagName);
    parts.unshift(
      `${c.tagName.toLowerCase()}${same.length > 1 ? `:nth-of-type(${same.indexOf(c) + 1})` : ""}`,
    );
  }
  return parts.join(" > ");
}

/** data-testid, then role + name, then id, then the CSS path. */
export const ladderOf = (el: Element): Ladder => ({
  ...(el.getAttribute("data-testid") ? { testid: el.getAttribute("data-testid") as string } : {}),
  role: role(el),
  name: name(el),
  ...(el.id ? { id: el.id } : {}),
  css: cssPath(el),
});

const same = (a: string, b: string): boolean => norm(a).toLowerCase() === norm(b).toLowerCase();

export type Found = { ok: true; el: Element; via: string } | { ok: false; error: string };

/** Re-find the element and verify its role and name; any mismatch stops the replay. */
export function find(doc: Document, l: Ladder): Found {
  const tries: [string, () => Element | null][] = [];
  if (l.testid) tries.push(["testid", () => doc.querySelector(`[data-testid="${l.testid}"]`)]);
  tries.push([
    "role+name",
    () => {
      const hits = snapshot(doc).items.filter((i) => i.role === l.role && same(i.name, l.name));
      return hits.length === 1 ? (hits[0]?.el ?? null) : null;
    },
  ]);
  if (l.id) tries.push(["id", () => doc.getElementById(l.id as string)]);
  tries.push([
    "css",
    () => {
      try {
        return doc.querySelector(l.css);
      } catch {
        return null;
      }
    },
  ]);
  let mismatch = "";
  for (const [via, f] of tries) {
    const el = f();
    if (!el) continue;
    if (role(el) === l.role && same(name(el), l.name)) return { ok: true, el, via };
    mismatch = `found ${role(el)} "${name(el)}" via ${via}, expected ${l.role} "${l.name}"`;
  }
  return {
    ok: false,
    error: mismatch ? `the page changed: ${mismatch}` : `could not find ${l.role} "${l.name}"`,
  };
}
