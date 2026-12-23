import { MAXIMUM_COMPARED } from "@iuno/contracts";
import { z } from "zod";

const uuid = z.uuid();

/** The instruments that `?ids=` asks for, or null when it cannot be understood. */
export function readComparedIds(param: string | null): string[] | null {
  const ids = [...new Set((param ?? "").toLowerCase().split(",").map((id) => id.trim()).filter(Boolean))];
  return ids.length > MAXIMUM_COMPARED || ids.some((id) => !uuid.safeParse(id).success) ? null : ids;
}

export const compareAddress = (ids: readonly string[]) => `/explore/compare${ids.length === 0 ? "" : `?ids=${ids.join(",")}`}`;
