/**
 * Keep the browser from zooming the page: pinch, double-tap, ctrl/⌘+wheel and ctrl/⌘ +/-
 * all go to the office grid instead (CampusCanvas handles its own wheel and pointers).
 * Double-tap zoom is off through `touch-action` in campus.css.
 * The viewport meta (maximum-scale=1, user-scalable=no) covers iOS; these cover the rest.
 */
export function lockPageZoom(onKeyZoom: (step: number | 'fit') => void): () => void {
  const stop = (e: Event) => e.preventDefault();
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  };
  const key = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      onKeyZoom(1);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      onKeyZoom(-1);
    } else if (e.key === '0') {
      e.preventDefault();
      onKeyZoom('fit');
    }
  };
  const touch = (e: TouchEvent) => {
    if (e.touches.length > 1) e.preventDefault();
  };
  document.addEventListener('gesturestart', stop, { passive: false } as AddEventListenerOptions);
  document.addEventListener('gesturechange', stop, { passive: false } as AddEventListenerOptions);
  document.addEventListener('gestureend', stop, { passive: false } as AddEventListenerOptions);
  window.addEventListener('wheel', wheel, { passive: false });
  window.addEventListener('keydown', key);
  document.addEventListener('touchmove', touch, { passive: false });
  return () => {
    document.removeEventListener('gesturestart', stop);
    document.removeEventListener('gesturechange', stop);
    document.removeEventListener('gestureend', stop);
    window.removeEventListener('wheel', wheel);
    window.removeEventListener('keydown', key);
    document.removeEventListener('touchmove', touch);
  };
}
