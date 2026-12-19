export interface Result {
  ok: boolean;
  message: string;
}

const ev = (el: Element, type: string): void =>
  void el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));

export function click(el: Element): Result {
  const h = el as HTMLElement;
  if ((h as HTMLButtonElement).disabled) return { ok: false, message: "the element is disabled" };
  h.scrollIntoView?.({ block: "center" });
  h.focus?.();
  const M = el.ownerDocument.defaultView?.MouseEvent ?? MouseEvent;
  for (const t of ["mousedown", "mouseup"]) el.dispatchEvent(new M(t, { bubbles: true, cancelable: true }));
  h.click();
  return { ok: true, message: "clicked" };
}

/** Uses the prototype's native value setter so controlled inputs (React and friends) notice the change. */
export function type(el: Element, text: string, clear = true): Result {
  const h = el as HTMLInputElement;
  if (h.disabled || h.readOnly) return { ok: false, message: "the element cannot be edited" };
  h.focus?.();
  if (el.hasAttribute("contenteditable")) {
    el.textContent = (clear ? "" : (el.textContent ?? "")) + text;
    ev(el, "input");
    return { ok: true, message: `typed ${text.length} characters` };
  }
  if (!("value" in h)) return { ok: false, message: "the element does not take text" };
  const win = el.ownerDocument.defaultView;
  const proto =
    el.tagName === "TEXTAREA" ? win?.HTMLTextAreaElement.prototype : win?.HTMLInputElement.prototype;
  const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : undefined;
  const next = (clear ? "" : h.value) + text;
  if (setter) setter.call(h, next);
  else h.value = next;
  ev(el, "input");
  ev(el, "change");
  return { ok: true, message: `typed ${text.length} characters` };
}

export function select(el: Element, value: string): Result {
  if (el.tagName !== "SELECT") return { ok: false, message: "the element is not a <select>" };
  const s = el as HTMLSelectElement;
  const o = Array.from(s.options).find(
    (x) => x.value === value || (x.textContent ?? "").trim().toLowerCase() === value.trim().toLowerCase(),
  );
  if (!o) return { ok: false, message: `no option "${value}"` };
  s.value = o.value;
  ev(el, "input");
  ev(el, "change");
  return { ok: true, message: `selected ${(o.textContent ?? "").trim()}` };
}

export function scroll(win: Window, dir: string): Result {
  if (dir === "top") win.scrollTo(0, 0);
  else if (dir === "bottom") win.scrollTo(0, win.document.documentElement.scrollHeight);
  else win.scrollBy(0, (dir === "up" ? -1 : 1) * Math.round(win.innerHeight * 0.8));
  return { ok: true, message: `scrolled ${dir}` };
}

export async function waitFor(doc: Document, text: string, ms = 5000): Promise<Result> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((doc.body?.textContent ?? "").includes(text)) return { ok: true, message: `found "${text}"` };
    await new Promise((r) => setTimeout(r, 100));
  }
  return { ok: false, message: `"${text}" did not appear within ${ms} ms` };
}
