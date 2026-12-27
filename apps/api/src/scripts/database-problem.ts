/** Driver errors can include connection details, so only the code is shown. */
export function describeProblem(error: unknown, otherwise: string): string {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  if (typeof cause === "object" && cause !== null && "code" in cause) return `${otherwise} (${String(cause.code)})`;
  return error instanceof Error ? error.message : otherwise;
}
