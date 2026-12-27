import { safeFields } from "./fields.js";

/** A cause can have a cause. More than this is a loop. */
const LONGEST_CHAIN = 5;
const LISTED_FRAMES = 12;

/** `safeFunction` and `safeFile` leave only what comes from the code itself. */
export const safeFunction = (name: unknown): string | undefined => typeof name === "string" && /^[\w$.<>#[\] ]{1,120}$/.test(name) ? name : undefined;

/** Without the folders above the project, which can hold the name of a person, and without the query of an address. */
export function safeFile(file: unknown): string | undefined {
  if (typeof file !== "string") return undefined;
  const path = file.split(/[?#]/, 1)[0] ?? "";
  const [inProject] = /(?:\/apps\/|\/packages\/|\/node_modules\/|\/_next\/|^node:).*$/.exec(path.replaceAll("\\", "/")) ?? [];
  // The @ of a package comes after a slash or before its version; in an email it does neither.
  const isPlain = inProject !== undefined && /^[\w@.+:/[\]()~-]{1,300}$/.test(inProject) && !/[^/]@(?!\d)/.test(inProject);
  return isPlain ? inProject.replace(/^\//, "") : undefined;
}

/** An error in terms of the code: what kind, and where. Its message is left out, because it quotes what it is about. */
export type ErrorDescription = Readonly<{ errorType: string; errorCode?: string | undefined; stack: readonly string[] }>;

export function describeError(error: unknown): ErrorDescription {
  const { errorType = "Error" } = safeFields({ errorType: error instanceof Error ? error.name : "NotAnError" });
  return { errorType, errorCode: findCode(error), stack: error instanceof Error ? readStack(error) : [] };
}

/** The first code of the error or of what caused it: a failed query wraps the answer of the database. */
function findCode(error: unknown): string | undefined {
  for (let current = error, depth = 0; depth < LONGEST_CHAIN && typeof current === "object" && current !== null; depth += 1) {
    const { errorCode } = safeFields({ errorCode: (current as { code?: unknown }).code });
    if (errorCode !== undefined) return errorCode;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

function readStack({ stack = "", message }: Error): string[] {
  // The stack begins with the message, which can have lines of its own.
  const afterMessage = message !== "" && stack.includes(message) ? stack.slice(stack.indexOf(message) + message.length) : stack;
  return afterMessage.split("\n").flatMap((line) => {
    const [, name, location, row, column] = /^\s+at (?:(.+) \()?(.+?):(\d+):(\d+)\)?$/.exec(line) ?? [];
    const file = safeFile(location);
    return file === undefined ? [] : [`${safeFunction(name) ?? "?"} (${file}:${row}:${column})`];
  }).slice(0, LISTED_FRAMES);
}
