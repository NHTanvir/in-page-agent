export const norm = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();

export function role(el: Element): string {
  const r = el.getAttribute("role");
  if (r) return r;
  const t = el.tagName.toLowerCase();
  const ty = (el.getAttribute("type") ?? "text").toLowerCase();
  if (t === "a") return "link";
  if (t === "button" || t === "summary") return "button";
  if (t === "select") return "combobox";
  if (t === "textarea") return "textbox";
  if (t === "input")
    return ty === "checkbox" || ty === "radio"
      ? ty
      : ["submit", "button", "reset", "image"].includes(ty)
        ? "button"
        : "textbox";
  return el.hasAttribute("contenteditable") ? "textbox" : "generic";
}

/** aria-labelledby, aria-label, <label>, placeholder, title/alt, then the text itself. */
export function name(el: Element): string {
  const doc = el.ownerDocument;
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = norm(
      by
        .split(/\s+/)
        .map((i) => doc.getElementById(i)?.textContent)
        .join(" "),
    );
    if (t) return t;
  }
  const aria = norm(el.getAttribute("aria-label"));
  if (aria) return aria;
  if (el.id)
    for (const l of Array.from(doc.querySelectorAll("label")))
      if (l.getAttribute("for") === el.id && norm(l.textContent)) return norm(l.textContent);
  const wrap = el.closest("label");
  if (wrap && wrap !== el && norm(wrap.textContent)) return norm(wrap.textContent);
  const ty = (el.getAttribute("type") ?? "").toLowerCase();
  if (el.tagName === "INPUT" && ["submit", "button", "reset"].includes(ty))
    return norm(el.getAttribute("value")) || ty;
  return (
    norm(el.getAttribute("placeholder")) ||
    norm(el.getAttribute("title")) ||
    norm(el.getAttribute("alt")) ||
    norm(el.textContent).slice(0, 80)
  );
}

/** Hidden by style, attributes or `inert`, anywhere up the tree. */
export function visible(el: Element): boolean {
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n.hasAttribute("hidden") || n.hasAttribute("inert") || n.getAttribute("aria-hidden") === "true")
      return false;
    const st = n.ownerDocument.defaultView?.getComputedStyle(n);
    if (st && (st.display === "none" || st.visibility === "hidden")) return false;
  }
  return true;
}
