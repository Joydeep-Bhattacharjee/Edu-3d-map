/** Camera moves are not CSS, so they have to check the reduced-motion setting themselves. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
