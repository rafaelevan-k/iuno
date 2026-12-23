import { InstrumentComparisonSchema, InstrumentPageSchema, InstrumentSchema, type CreateInstrument, type Instrument, type InstrumentListQuery, type InstrumentPage, type UpdateInstrument } from "@iuno/contracts";
import { apiRequest, mutationHeaders } from "./client";

const INSTRUMENTS = "/v1/instruments";

export type InstrumentQuery = Partial<Record<keyof InstrumentListQuery, string | number>>;

export function getInstrumentPage(filters: InstrumentQuery): Promise<InstrumentPage> {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value !== undefined) query.set(name, String(value));
  return apiRequest(`${INSTRUMENTS}?${query}`, InstrumentPageSchema);
}

export const getInstrument = (id: string) => apiRequest(`${INSTRUMENTS}/${id}`, InstrumentSchema);

export const compareInstruments = (ids: readonly string[]) => apiRequest(`${INSTRUMENTS}/compare?ids=${ids.join(",")}`, InstrumentComparisonSchema);

/** The whole active catalog, for pickers that search in it while you type. */
export async function getInstruments(): Promise<Instrument[]> {
  const instruments: Instrument[] = [];
  let cursor: string | undefined;
  do {
    const page: InstrumentPage = await getInstrumentPage({ limit: 100, cursor });
    instruments.push(...page.items);
    cursor = page.pageInfo.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return instruments;
}

export const createInstrument = (input: CreateInstrument, idempotencyKey: string) =>
  apiRequest(INSTRUMENTS, InstrumentSchema, { method: "POST", headers: mutationHeaders(idempotencyKey), body: JSON.stringify(input) });

export const updateInstrument = ({ id, version }: Pick<Instrument, "id" | "version">, input: UpdateInstrument, idempotencyKey: string) =>
  apiRequest(`${INSTRUMENTS}/${id}`, InstrumentSchema, { method: "PATCH", headers: mutationHeaders(idempotencyKey, version), body: JSON.stringify(input) });
