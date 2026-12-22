import { readFile } from "node:fs/promises";
import path from "node:path";
import { LEGAL_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import Markdown, { type Components } from "react-markdown";

export type LegalDocumentType = keyof typeof LEGAL_DOCUMENT_VERSIONS;

export type LegalDocument = { version: string; content: React.ReactNode };

export type LegalDocuments = Record<LegalDocumentType, LegalDocument>;

/** The page shows the title itself, one level above the sections. */
const COMPONENTS: Components = { h1: () => null, h2: "h3" };

async function readLegalDocument(type: LegalDocumentType): Promise<LegalDocument> {
  const version = LEGAL_DOCUMENT_VERSIONS[type];
  const file = `${type.replaceAll("_", "-")}-v${version}.md`;
  const text = await readFile(path.join(process.cwd(), "../../docs/legal", file), "utf8");
  return { version, content: <Markdown components={COMPONENTS}>{text}</Markdown> };
}

/** The texts that apply now. For server components of static pages: the files are only there during the build. */
export async function readLegalDocuments(): Promise<LegalDocuments> {
  const [privacyNotice, disclaimer] = await Promise.all([readLegalDocument("privacy_notice"), readLegalDocument("disclaimer")]);
  return { privacy_notice: privacyNotice, disclaimer };
}
