/**
 * The model sometimes names a page the way the sidebar shows it ("Transactions", "General") or makes
 * up a path from it ("payroll/transactions") instead of using a page key. Those names are looked up in
 * the user's own page list here, so the page opens; nothing is guessed when no single page matches.
 */
import { directPage, sectionPages, type InstantPage } from "./veda-instant-command.js";
import { nearEnumValue } from "./veda-tool-registry.js";

const wordsOf = (s: unknown) => String(s ?? "").replace(/[_\-/]+/g, " ").replace(/\s+/g, " ").trim();
const cleanPath = (p: unknown) => `/${String(p ?? "").trim().split(/[?#]/)[0].replace(/^\/+|\/+$/g, "")}`.toLowerCase();

/** The page of that name, else the first page of the sidebar section or sub-section of that name. */
export function pageForName(name: string, pages: InstantPage[]): InstantPage | null {
  const said = wordsOf(name);
  if (!said) return null;
  const page = directPage(said, pages, new Set(pages.map((p) => p.path)), []);
  if (page) return page;
  const section = sectionPages(said, pages);
  if (section) return section.pages[0];
  // "General" is a branch inside Transactions: the list has it as "Transactions / General".
  const branches = pages
    .filter((p) => String(p.group || "").includes("/"))
    .map((p) => ({ ...p, group: String(p.group).split("/").slice(1).join(" ").trim() }));
  return sectionPages(said, branches)?.pages[0] ?? null;
}

/** navigateTo arguments with an unknown key or made-up path replaced by the real page, when there is one. */
export function repairNavArgs(
  args: Record<string, any>,
  app: { keys: string[]; knownPaths: ReadonlySet<string>; pages: InstantPage[] },
): Record<string, any> {
  const { key, page, ...rest } = args || {};
  if (key && nearEnumValue(key, app.keys) !== null) return args;
  const path = String(rest.path || "").trim();
  const real = path && (app.knownPaths.has(cleanPath(path)) || app.pages.some((p) => cleanPath(p.path) === cleanPath(path)));
  if (real) return rest;
  const lastPart = path.split(/[?#]/)[0].split("/").filter(Boolean).pop() || "";
  for (const name of [key, page, lastPart]) {
    const hit = name ? pageForName(String(name), app.pages) : null;
    if (hit) return { ...rest, path: hit.path };
  }
  // No match. A path with no key may be a record ("/invoices/12") or a page only the router knows.
  return args;
}
