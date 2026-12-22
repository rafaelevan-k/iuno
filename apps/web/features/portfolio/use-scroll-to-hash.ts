import { useEffect } from "react";

/** The browser looks for the `#…` in the address before the content is there. */
export function useScrollToHash(ready: boolean) {
  useEffect(() => {
    if (ready && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [ready]);
}
