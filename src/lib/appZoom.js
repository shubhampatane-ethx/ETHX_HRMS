// The whole app is scaled with CSS zoom on <html> (--app-zoom in index.css). Screen measurements
// (getBoundingClientRect, window.innerWidth) are in real screen pixels, but positions set on elements inside the
// zoomed page are scaled again - so anything placed from screen coordinates divides by this first.
export function appZoom() {
  if (typeof document === "undefined") return 1;
  const z = parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}
