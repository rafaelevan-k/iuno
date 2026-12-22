/** Changes the address without a new entry in the browser's history. Next.js follows it, so the page updates. */
export function changeAddress(change: (url: URL) => void) {
  const url = new URL(window.location.href);
  change(url);
  window.history.replaceState(null, "", url);
}
