/**
 * Which pages are sealed off from other websites (cross-origin isolation). The engine's in-browser preview needs
 * it; Quarter's pages must not have it, because a sealed page refuses to draw another website's screen inside
 * itself, and Custard AI's assistant and each business's co-founder are exactly that.
 */
const QUARTER_PAGES = /^\/(dashboard|bank|embed)(\/|$)/;
/** `quarterHost` is whether the address is one of Quarter's own. The first page is where people arrive before the dashboard. */
export function needsIsolation(pathname: string, quarterHost: boolean): boolean {
  if (quarterHost) return false;
  return !(pathname === "/" || QUARTER_PAGES.test(pathname));
}
