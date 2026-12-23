import { CorporateActionListSchema, CorporateActionSchema, PROBLEM_CODES, RecordCorporateActionSchema, type CorporateAction, type RecordCorporateAction } from "@iuno/contracts";
import { http, HttpResponse, type HttpHandler } from "msw";
import { fixture } from "./fixtures";
import { problem, readMutation, rejectMissingKey } from "./problems";

export const makeAction = (instrumentId: string, overrides: Partial<CorporateAction> = {}): CorporateAction => fixture(CorporateActionSchema, {
  id: crypto.randomUUID(), instrumentId, type: "stock_split", effectiveDate: "2026-12-13", unitsBefore: "1", unitsAfter: "5", fractionRule: "keep", principalPerUnit: null,
  source: "Pengumuman BEI", recordedAt: "2026-12-14T03:00:00.000Z", cancelledAt: null, ...overrides,
});

/** Actions as the API keeps them. `refusal` is why it refuses every change. */
export function corporateActionHandlers(actions: CorporateAction[] = [], refusal: string | null = null) {
  const state = { actions: [...actions], recorded: [] as RecordCorporateAction[], refusal };
  const refuse = (request: Request) => problem(request, 409, PROBLEM_CODES.portfolioConflict, state.refusal ?? "");
  const handlers: HttpHandler[] = [
    http.get("*/v1/instruments/:id/corporate-actions", ({ params }) => HttpResponse.json(fixture(CorporateActionListSchema, { items: state.actions.filter(({ instrumentId }) => instrumentId === params.id) }))),
    http.post("*/v1/instruments/:id/corporate-actions", async ({ request, params }) => {
      const input = await readMutation(request, RecordCorporateActionSchema);
      if (input instanceof Response) return input;
      if (state.refusal !== null) return refuse(request);
      state.recorded.push(input);
      const none = { unitsBefore: null, unitsAfter: null, fractionRule: null, principalPerUnit: null };
      const action = makeAction(String(params.id), { ...none, ...input });
      state.actions = [action, ...state.actions];
      return HttpResponse.json(action, { status: 201 });
    }),
    http.delete("*/v1/instruments/:id/corporate-actions/:actionId", ({ request, params }) => {
      const rejected = rejectMissingKey(request);
      if (rejected) return rejected;
      if (state.refusal !== null) return refuse(request);
      state.actions = state.actions.map((action) => action.id === params.actionId ? { ...action, cancelledAt: new Date().toISOString() } : action);
      return new HttpResponse(null, { status: 204 });
    }),
  ];
  return { state, handlers };
}
