/** Forms that the user typed in on this page. */
const edited = new Set<HTMLFormElement>();
const sent = new WeakSet<HTMLFormElement>();

/** Notices which forms are being filled in. Returns how to stop. */
export function watchForms() {
  const stopped = new AbortController();
  const listen = (type: string, note: (form: HTMLFormElement) => void) => {
    document.addEventListener(type, ({ target }) => {
      const form = target instanceof Element ? target.closest("form") : null;
      // A filter is not lost: it is in the address.
      if (form && form.getAttribute("role") !== "search") note(form);
    }, { capture: true, signal: stopped.signal });
  };
  for (const type of ["input", "change"]) listen(type, (form) => { edited.add(form); sent.delete(form); });
  listen("submit", (form) => sent.add(form));
  return () => {
    stopped.abort();
    edited.clear();
  };
}

/** Whether loading the page again would lose something: typed in and not sent, or sent and not accepted. */
export function isFormInProgress() {
  for (const form of edited) if (!form.isConnected) edited.delete(form);
  return [...edited].some((form) => !sent.has(form) || form.querySelector("[aria-invalid='true'], [role='alert']") !== null);
}
