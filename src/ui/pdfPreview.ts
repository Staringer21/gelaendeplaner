/**
 * PDF preview in a new browser tab: the plan in the browser's own PDF viewer, above it a bar with
 * the file name and "Herunterladen" (which keeps the proper file name, unlike saving from the
 * viewer of a blob URL).
 *
 * The tab must be opened inside the click, before the PDF is built asynchronously; otherwise the
 * browser's popup blocker steps in. So `openPreviewTab` comes first, `showPdfPreview` later.
 */

/** Opens an empty tab that says the PDF is being built; null if the browser blocked it. */
export function openPreviewTab(): Window | null {
  const tab = window.open('', '_blank');
  if (!tab) return null;
  try {
    tab.document.title = 'PDF wird erstellt …';
    copyStyles(tab.document);
    const note = tab.document.createElement('p');
    note.className = 'pdf-preview__wait muted';
    note.textContent = 'PDF wird erstellt …';
    tab.document.body.replaceChildren(note);
  } catch {
    // A tab we cannot write to is still usable as a plain PDF viewer.
  }
  return tab;
}

/** Fills the tab with the PDF and the download bar. */
export function showPdfPreview(tab: Window, fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const doc = tab.document;
  doc.title = fileName;
  copyStyles(doc);

  const bar = doc.createElement('header');
  bar.className = 'pdf-preview__bar';
  const name = doc.createElement('span');
  name.className = 'pdf-preview__name';
  name.textContent = fileName;
  const download = doc.createElement('a');
  download.className = 'btn btn--primary';
  download.href = url;
  download.download = fileName;
  download.textContent = 'Herunterladen';
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'btn btn--ghost';
  close.textContent = 'Schließen';
  close.addEventListener('click', () => tab.close());
  bar.append(name, download, close);

  const frame = doc.createElement('iframe');
  frame.className = 'pdf-preview__frame';
  frame.title = `Vorschau ${fileName}`;
  frame.src = url;

  doc.body.className = 'pdf-preview';
  doc.body.replaceChildren(bar, frame);
  tab.addEventListener('pagehide', () => URL.revokeObjectURL(url));
}

/** The app's stylesheets and theme attributes, so the bar looks like the app. */
function copyStyles(doc: Document): void {
  if (doc.head.querySelector('[data-app-style]')) return;
  for (const attr of Array.from(document.documentElement.attributes)) doc.documentElement.setAttribute(attr.name, attr.value);
  for (const node of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) {
    const copy = node.cloneNode(true) as HTMLElement;
    // Absolute address: the new tab has no base of its own.
    if (node instanceof HTMLLinkElement) copy.setAttribute('href', node.href);
    copy.setAttribute('data-app-style', '');
    doc.head.append(copy);
  }
}
