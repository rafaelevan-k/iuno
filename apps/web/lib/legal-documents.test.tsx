import { readFileSync } from "node:fs";
import { CONSENT_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readLegalDocuments } from "./legal-documents";

const textOf = (html: string) => html.replace(/\s+/g, " ").trim();

/** The words of the Markdown source, without its marks and its title. */
const plain = (markdown: string) => textOf(markdown.replace(/^# .*$/m, "").replace(/^(#+|>|-) /gm, "").replaceAll("**", ""));

describe("legal documents", () => {
  it.each([["privacy_notice", "privacy-notice"], ["disclaimer", "disclaimer"]] as const)("shows every word of the %s that applies", async (type, file) => {
    const { [type]: document } = await readLegalDocuments();
    const version = CONSENT_DOCUMENT_VERSIONS[type];
    expect(document.version).toBe(version);

    const { container } = render(<div>{document.content}</div>);
    expect(textOf(container.textContent ?? "")).toBe(plain(readFileSync(`../../docs/legal/${file}-v${version}.md`, "utf8")));
    expect(container.querySelector("h1, h2")).toBeNull();
    expect(container.querySelectorAll("h3").length).toBeGreaterThan(3);
  });
});
