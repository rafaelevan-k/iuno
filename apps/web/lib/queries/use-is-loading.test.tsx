import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { renderPage } from "@/test/render";
import { createQueryClient } from "./client";
import { useIsLoading } from "./use-is-loading";
import { usePageQuery } from "./use-page-query";

/** An answer that comes, or fails, when the test says so. */
function later() {
  let answer: (value: string) => void = () => {};
  let fail = () => {};
  const ask = vi.fn(() => new Promise<string>((resolve, reject) => { answer = resolve; fail = () => reject(new Error("no")); }));
  return { ask, answer: () => act(async () => answer("yes")), fail: () => act(async () => fail()) };
}

function Part({ ask }: { ask: () => Promise<string> }) {
  const { status } = useQuery({ queryKey: ["second"], queryFn: ask });
  return <p>second {status}</p>;
}

function Page({ first, second }: { first: () => Promise<string>; second: () => Promise<string> }) {
  const isLoading = useIsLoading(useQuery({ queryKey: ["first"], queryFn: first }), useQuery({ queryKey: ["second"], queryFn: second }));
  return isLoading ? <p role="status">loading</p> : <Part ask={second} />;
}

it("shows the page once, when every answer is there", async () => {
  const [first, second] = [later(), later()];
  renderPage(<Page first={first.ask} second={second.ask} />);
  await first.answer();
  expect(screen.getByRole("status")).toBeInTheDocument();
  await second.answer();
  expect(await screen.findByText("second success")).toBeInTheDocument();
});

it("does not wait for what fails, and stays when a part asks for it again", async () => {
  const [first, second] = [later(), later()];
  renderPage(<Page first={first.ask} second={second.ask} />);
  await first.answer();
  await second.fail();
  // The part that is shown now asks once more, which must not hide it: it would ask forever.
  expect(await screen.findByText("second pending")).toBeInTheDocument();
  await second.fail();
  expect(await screen.findByText("second error")).toBeInTheDocument();
  expect(second.ask).toHaveBeenCalledTimes(2);
});

it("waits as well before React takes over the HTML from the server", async () => {
  const [first, second] = [later(), later()];
  const queries = { first: { queryKey: ["first"], queryFn: first.ask }, second: { queryKey: ["second"], queryFn: second.ask } };
  const Shared = () => useIsLoading(usePageQuery(queries.first), usePageQuery(queries.second)) ? <p role="status">loading</p> : <p>all there</p>;
  const client = createQueryClient({ retryDelay: 0 });
  const page = <QueryClientProvider client={client}><Shared /></QueryClientProvider>;
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page);
  expect(container).toHaveTextContent("loading");
  const root = await act(async () => hydrateRoot(container, page));
  await first.answer();
  expect(container).toHaveTextContent("loading");
  await second.answer();
  expect(await screen.findByText("all there")).toBeInTheDocument();
  act(() => root.unmount());
  container.remove();
});
