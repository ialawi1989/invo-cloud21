/**
 * Hand a Blob to the browser as a download.
 *
 * Kept as its own function so the page component stays free of DOM plumbing and
 * a test can stub it. The object URL is revoked on the next tick: revoking
 * synchronously cancels the download in some browsers.
 */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
