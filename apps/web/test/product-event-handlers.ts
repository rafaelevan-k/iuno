import { CreateProductEventSchema, type CreateProductEvent } from "@iuno/contracts";
import { http, HttpResponse } from "msw";

/** Keeps what was counted. An event that the API would refuse fails the test. */
export function productEventHandlers() {
  const counted: CreateProductEvent[] = [];
  return {
    counted,
    handlers: [http.post("*/v1/product-events", async ({ request }) => {
      counted.push(CreateProductEventSchema.parse(await request.json()));
      return new HttpResponse(null, { status: 204 });
    })],
  };
}
