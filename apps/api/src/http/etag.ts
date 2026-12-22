import { PROBLEM_CODES } from "@iuno/contracts";

import { ApiError } from "./errors.js";

export const etagOf = (resource: { version: number }) => `"${resource.version}"`;

/**
 * Rejects a change that was based on an older version. `If-Match` is optional;
 * weak tags never match, as RFC 9110 requires for this header.
 */
export function assertIfMatch(
  ifMatch: string | undefined,
  resource: { version: number },
): void {
  if (ifMatch === undefined || ifMatch.trim() === "*") return;
  const tags = ifMatch.split(",").map((tag) => tag.trim());
  if (!tags.includes(etagOf(resource))) {
    throw new ApiError(
      PROBLEM_CODES.preconditionFailed,
      "Data ini sudah diubah dari tempat lain. Muat ulang lalu coba lagi.",
    );
  }
}
