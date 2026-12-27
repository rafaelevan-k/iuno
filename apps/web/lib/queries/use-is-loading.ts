import { useState } from "react";

type Asked = { data: unknown; error: unknown; failureCount: number };

/**
 * For a part of a page that needs several answers: it is shown once, when they are all there. What comes in one by one
 * would push away what is already being read. An answer that fails is not waited for, so one broken service does not
 * take the others with it.
 *
 * After that it stays shown. A part that is shown asks again for what failed, which would otherwise hide it again.
 */
export function useIsLoading(...asked: readonly Asked[]) {
  const [wasShown, setWasShown] = useState(false);
  const isLoading = !wasShown && asked.some(({ data, error, failureCount }) => data === undefined && error === null && failureCount === 0);
  if (!isLoading && !wasShown) setWasShown(true);
  return isLoading;
}
