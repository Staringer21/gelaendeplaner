/**
 * Stand-in for jsPDF's optional helpers (html2canvas, DOMPurify, canvg). jsPDF loads them only for
 * `doc.html()` and SVG import, which the permit plans do not use; aliasing them here (vite.config)
 * keeps about 400 kB out of the build and the offline cache.
 */
export default function unavailable(): never {
  throw new Error('This jsPDF feature is not part of the app.');
}
