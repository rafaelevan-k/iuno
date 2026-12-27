import { readdirSync, readFileSync } from "node:fs";
import { GLOSSARY } from "@iuno/domain/glossary";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { renderPage } from "@/test/render";
import { Term } from "./term";

const find = (id: string) => GLOSSARY.find((term) => term.id === id);
const word = () => screen.getByRole("button", { name: "Durasi obligasinya" });
const show = () => renderPage(<p><Term id="duration">Durasi obligasinya</Term></p>);

it("explains a word with its meaning, an example, and what people get wrong", async () => {
  show();
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.click(word());
  const explanation = within(await screen.findByRole("dialog", { name: "Penjelasan Durasi obligasinya" }));
  const { term, meaning, example, misunderstanding } = find("duration")!;
  for (const text of [term, meaning, example, misunderstanding]) expect(await explanation.findByText(text)).toBeInTheDocument();
  expect(explanation.getByRole("link", { name: "Buka daftar istilah" })).toHaveAttribute("href", "/learn#duration");
});

it("works with the keyboard alone, and gives the focus back", async () => {
  show();
  await userEvent.tab();
  expect(word()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  const explanation = await screen.findByRole("dialog");
  await waitFor(() => expect(explanation).toHaveFocus());
  expect(explanation).toHaveAccessibleDescription(expect.stringContaining(find("duration")!.meaning));
  await userEvent.tab();
  expect(screen.getByRole("link", { name: "Buka daftar istilah" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(word()).toHaveFocus();
});

it("opens by touch", async () => {
  show();
  await userEvent.pointer([{ keys: "[TouchA]", target: word() }]);
  expect(await screen.findByText(find("duration")!.meaning)).toBeInTheDocument();
});

it("is accessible, closed and open", async () => {
  const { container } = show();
  await expectNoAxeViolations(container);
  await userEvent.click(word());
  await screen.findByText(find("duration")!.meaning);
  await expectNoAxeViolations(document.body);
});

/** Every place that names a term, in all that is not a test. */
const references = ["components", "features"].flatMap((directory) => readdirSync(directory, { recursive: true, encoding: "utf8" }).map((path) => `${directory}/${path}`))
  .filter((path) => /\.tsx?$/.test(path) && !path.includes(".test."))
  .flatMap((path) => [...readFileSync(path, "utf8").matchAll(/(?:<Term id=|\bexplains(?:=|: ))\{?([^}\n>]*)/g)].flatMap(([, value]) => [...value!.matchAll(/"([a-z-]+)"/g)].map(([, id]) => ({ path, id: id! }))));

it("has an explanation for every term that a page refers to", () => {
  expect(references.filter(({ id }) => find(id) === undefined)).toEqual([]);
});

it.each(["features/portfolio/", "features/explore/comparison-table.tsx", "features/recommendations/", "features/goals/"])("is used in %s", (place) => {
  expect(references.filter(({ path }) => path.startsWith(place)).length).toBeGreaterThan(1);
});
