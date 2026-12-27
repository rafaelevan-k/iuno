import { GLOSSARY, TERM_CATEGORIES } from "@iuno/domain/glossary";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import LearnPage from "@/app/(product)/learn/page";
import { expectNoAxeViolations } from "@/test/axe";
import { renderPage } from "@/test/render";

const search = () => screen.getByRole("searchbox", { name: "Cari istilah" });
const terms = () => screen.queryAllByRole("heading", { level: 3 }).map(({ textContent }) => textContent);

it("explains every term, by category", () => {
  renderPage(<LearnPage />);
  expect(screen.getByRole("heading", { level: 1, name: "Belajar istilah" })).toBeInTheDocument();
  expect(terms()).toEqual(GLOSSARY.map(({ term }) => term));
  for (const label of Object.values(TERM_CATEGORIES)) {
    const link = within(screen.getByRole("navigation", { name: "Kelompok istilah" })).getByRole("link", { name: label });
    expect(document.querySelector(link.getAttribute("href")!)).toBe(screen.getByRole("heading", { level: 2, name: label }));
  }
  const bonds = within(screen.getByRole("region", { name: "Obligasi" }));
  const { example, misunderstanding } = GLOSSARY.find(({ id }) => id === "coupon")!;
  expect(bonds.getByText(example)).toBeInTheDocument();
  expect(bonds.getByText(misunderstanding)).toBeInTheDocument();
});

/** The service worker stores this HTML. Whatever is loaded later would be missing without a connection. */
it("has everything in its HTML already", () => {
  const html = renderToString(<LearnPage />);
  for (const { id } of GLOSSARY) expect(html).toContain(`id="${id}"`);
});

it("finds a term by another name for it", async () => {
  renderPage(<LearnPage />);
  await userEvent.type(search(), "drawdown");
  expect(terms()).toEqual(["Penurunan terdalam"]);
  expect(screen.getByRole("status")).toHaveTextContent("1 istilah cocok dengan pencarianmu.");
  expect(screen.queryByRole("navigation", { name: "Kelompok istilah" })).toBeNull();
});

it("says when a term is not there, and leads back to all of them", async () => {
  renderPage(<LearnPage />);
  await userEvent.type(search(), "staking");
  expect(terms()).toEqual([]);
  expect(screen.getByText(/“staking”/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Tampilkan semua istilah" }));
  expect(terms()).toHaveLength(GLOSSARY.length);
  expect(search()).toHaveValue("");
});

it("moves to the term that another page linked to", () => {
  window.history.replaceState(null, "", "/learn#duration");
  renderPage(<LearnPage />);
  expect(screen.getByRole("heading", { level: 3, name: "Durasi" })).toHaveFocus();
});

it("is accessible, with and without results", async () => {
  const { container } = renderPage(<LearnPage />);
  await expectNoAxeViolations(container);
  await userEvent.type(search(), "staking");
  await expectNoAxeViolations(container);
});
