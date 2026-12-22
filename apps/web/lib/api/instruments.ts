import { InstrumentPageSchema, type Instrument } from "@iuno/contracts";
import { apiRequest } from "./client";

const INSTRUMENTS = "/v1/instruments";

/** The whole active catalog, for pickers that search in it while you type. */
export async function getInstruments(): Promise<Instrument[]> {
  const instruments: Instrument[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
    const page = await apiRequest(`${INSTRUMENTS}?limit=100${query}`, InstrumentPageSchema);
    instruments.push(...page.items);
    cursor = page.pageInfo.nextCursor;
  } while (cursor !== null);
  return instruments;
}
