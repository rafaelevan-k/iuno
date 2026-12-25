/** Its own module so that tests can see it: jsdom cannot load a page again. */
export function reloadPage() {
  window.location.reload();
}
