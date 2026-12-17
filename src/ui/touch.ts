/**
 * Touch devices (iPad, phones, touch screens) get the button for the on-site view. A finger as
 * any input counts; `maxTouchPoints` alone also reports touch support of desktop browsers.
 */
export function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(any-pointer: coarse)').matches;
}
