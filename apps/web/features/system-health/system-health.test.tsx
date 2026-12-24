import { PROBLEM_CODES } from "@iuno/contracts";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { scenarios } from "@/test/handlers";
import { problem } from "@/test/problems";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { SystemHealth } from "./system-health";

const READY = "*/v1/ready";

it("says that Iuno works, and when that was checked", async () => {
  server.use(...scenarios.empty());
  const { container } = renderPage(<SystemHealth />);
  expect(await screen.findByRole("heading", { name: "Layanan terhubung", level: 2 })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Layanan terhubung");
  expect(screen.getByText(/^Dicek/)).toBeVisible();
  await expectNoAxeViolations(container);
});

it.each([
  ["the API is down", () => new HttpResponse("Internal Server Error", { status: 500 }), "Layanan tidak tersambung"],
  ["the database is down", (request: Request) => problem(request, 503, PROBLEM_CODES.serviceUnavailable, "Database tidak menjawab."), "Database tidak tersambung"],
])("says when %s, and checks again", async (_name, answer, text) => {
  let isDown = true;
  server.use(http.get(READY, ({ request }) => isDown ? answer(request) : undefined), ...scenarios.empty());
  const user = userEvent.setup();
  renderPage(<SystemHealth />);
  expect(await screen.findByText(text)).toBeVisible();
  expect(screen.getByText(/^Data belum bisa dimuat atau disimpan/)).toBeVisible();
  isDown = false;
  await user.click(screen.getByRole("button", { name: "Cek sekarang" }));
  expect(await screen.findByText("Layanan terhubung")).toBeVisible();
});
