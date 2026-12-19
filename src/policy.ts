export type ActionName = "click" | "type" | "select" | "scroll" | "wait_for" | "submit";

export interface PolicyOptions {
  /** Labels that need a yes from the user before a click. */
  confirm?: RegExp;
  /** If set, only these actions run. `submit` covers submit buttons and form buttons. */
  allow?: ActionName[];
  /** If set, the agent refuses to run on any other origin. */
  origins?: string[];
}

export const DEFAULT_CONFIRM = /delete|remove|pay|transfer/i;

export const isDenied = (el: Element): boolean => el.closest('[data-agent="deny"]') !== null;

export const isSubmit = (el: Element): boolean => {
  const t = (el.getAttribute("type") ?? "").toLowerCase();
  if (el.tagName === "INPUT") return t === "submit" || t === "image";
  return el.tagName === "BUTTON" && t !== "button" && t !== "reset" && el.closest("form") !== null;
};

export type Verdict = { kind: "allow" } | { kind: "confirm"; why: string } | { kind: "deny"; why: string };

export function check(p: PolicyOptions, action: ActionName, el: Element | null, label: string): Verdict {
  if (el && isDenied(el)) return { kind: "deny", why: "the page owner marked this element data-agent=deny" };
  if (p.allow && !p.allow.includes(action))
    return { kind: "deny", why: `${action} is not in the allowed actions` };
  if (p.allow && el && action === "click" && isSubmit(el) && !p.allow.includes("submit"))
    return { kind: "deny", why: "submitting forms is not allowed" };
  if (action === "click" && (p.confirm ?? DEFAULT_CONFIRM).test(label))
    return { kind: "confirm", why: `"${label}" looks destructive or involves money` };
  return { kind: "allow" };
}

export const originOk = (p: PolicyOptions, origin: string): boolean =>
  !p.origins || p.origins.includes(origin);
