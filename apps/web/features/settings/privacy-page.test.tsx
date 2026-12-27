import { LEGAL_DOCUMENT_VERSIONS } from "@iuno/domain/profile";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/toast";
import { leaveFor } from "@/lib/auth/leave";
import { download } from "@/lib/download";
import { authHandlers } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { DELETION, makeExport, privacyHandlers, READY } from "@/test/privacy-handlers";
import { makeSettings } from "@/test/recommendation-handlers";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { settingsHandlers } from "@/test/settings-handlers";
import { PrivacyPage } from "./privacy-page";

vi.mock("@/lib/auth/leave");
vi.mock("@/lib/download");
beforeEach(() => { vi.mocked(leaveFor).mockClear(); vi.mocked(download).mockClear(); });

const documents = { privacy_notice: { version: LEGAL_DOCUMENT_VERSIONS.privacy_notice, content: <p>Teks privasi untuk test.</p> }, disclaimer: { version: LEGAL_DOCUMENT_VERSIONS.disclaimer, content: <p>Teks batasan untuk test.</p> } };

function start({ privacy, ...rest }: Parameters<typeof settingsHandlers>[0] & { privacy?: Parameters<typeof privacyHandlers>[0] } = {}) {
  window.history.replaceState(null, "", "/settings/privacy");
  const [settings, own] = [settingsHandlers({ consents: ["privacy_notice", "disclaimer", "ai_processing", "ai_journal_processing"], ...rest }), privacyHandlers(privacy)];
  server.use(...own.handlers, ...settings.handlers, ...authHandlers({ signedIn: true }).handlers);
  return { state: settings.state, own: own.state, user: userEvent.setup(), ...renderPage(<><PrivacyPage documents={documents} /><Toaster /></>) };
}
const region = async (name: string) => within(await screen.findByRole("region", { name }));
const consent = async (title: string) => within((await (await region("Persetujuan")).findByRole("heading", { name: title })).closest("li")!);
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }));

describe("consents", () => {
  it("shows each one with its version, its time, and what ends without it", async () => {
    const { container } = start();
    const privacy = await consent("Pemberitahuan privasi");
    expect(privacy.getByText("Disetujui")).toBeVisible();
    expect(privacy.getByText(/^Versi/)).toHaveTextContent(`Versi ${LEGAL_DOCUMENT_VERSIONS.privacy_notice}, disetujui 22 Des 2026, 03.00 WIB`);
    expect(privacy.getByText("Kalau dicabut:").closest("p")).toHaveTextContent("Rekomendasi baru tidak bisa diminta, dan AI tidak bisa dipakai. Data yang sudah tersimpan tidak terhapus.");
    expect((await consent("Jurnal untuk Contoh AI")).getByText("Disetujui")).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it("names what ends too before taking one back", async () => {
    const { state, user } = start();
    await user.click((await consent("AI dari Contoh AI")).getByRole("button", { name: "Cabut persetujuan AI dari Contoh AI" }));
    const asking = await dialog("Cabut persetujuan AI dari Contoh AI?");
    expect(asking.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Jurnal untuk Contoh AI"]);
    expect(state.onboarding.recorded).toEqual([]);
    await user.click(asking.getByRole("button", { name: "Cabut" }));
    await waitFor(async () => expect((await consent("Jurnal untuk Contoh AI")).getByText("Dicabut", { selector: "span" })).toBeVisible());
    expect(state.onboarding.recorded).toEqual([{ type: "ai_processing", provider: "contoh-ai", granted: false }]);
    // The journal cannot come back before the one that it builds on.
    expect((await consent("Jurnal untuk Contoh AI")).queryByRole("button")).toBeNull();
    expect((await consent("Jurnal untuk Contoh AI")).getByText("Setujui “AI dari Contoh AI” dulu.")).toBeVisible();
  });

  it("gives one back with the text that applies now", async () => {
    const { state, user } = start({ consents: ["disclaimer"] });
    const privacy = await consent("Pemberitahuan privasi");
    expect(privacy.getByText("Belum diberikan")).toBeVisible();
    await user.click(privacy.getByRole("button", { name: "Baca dan setujui: Pemberitahuan privasi" }));
    const asking = await dialog("Setujui pemberitahuan privasi?");
    expect(await asking.findByText("Teks privasi untuk test.")).toBeVisible();
    await user.click(asking.getByRole("button", { name: "Setujui" }));
    await waitFor(async () => expect((await consent("Pemberitahuan privasi")).getByText("Disetujui")).toBeVisible());
    expect(state.onboarding.recorded).toEqual([{ type: "privacy_notice", granted: true, documentVersion: LEGAL_DOCUMENT_VERSIONS.privacy_notice }]);
  });

  it("asks again when the text changed since", async () => {
    start({ consents: ["disclaimer"], outdated: ["privacy_notice"] });
    const privacy = await consent("Pemberitahuan privasi");
    expect(privacy.getByText("Teksnya berubah")).toBeVisible();
    expect(privacy.getByText("Teksnya berubah sejak itu, jadi persetujuanmu belum berlaku lagi.")).toBeVisible();
    expect(privacy.getByRole("button", { name: "Baca dan setujui: Pemberitahuan privasi" })).toHaveTextContent("Baca dan setujui");
  });

  it("shows whom the user agreed to earlier under the name that the server knows", async () => {
    start({ consentsFor: "openai" });
    expect((await consent("AI dari AI Kedua")).getByText("Disetujui")).toBeVisible();
    expect((await consent("AI dari Contoh AI")).getByText("Belum diberikan")).toBeVisible();
  });
});

describe("retention", () => {
  const field = async (name: string) => (await region("Masa simpan")).findByRole("combobox", { name });

  it("warns before older data goes, and saves only this part", async () => {
    const { state, user } = start({ settings: makeSettings({ cashBuffer: "500000" }) });
    await user.click(await field("Percakapan Assistant"));
    await user.click(await screen.findByRole("option", { name: "7 hari" }));
    const retention = await region("Masa simpan");
    expect(retention.getByText("Yang sudah lebih lama dari batas baru dihapus setelah disimpan dan tidak bisa dikembalikan: Percakapan Assistant.")).toBeVisible();
    await user.click(retention.getByRole("button", { name: "Simpan masa simpan" }));
    expect(await screen.findByText("Masa simpan tersimpan")).toBeVisible();
    expect(state.settings).toMatchObject({ cashBuffer: "500000", retentionDays: { assistantConversations: 7, deletedJournals: 30, aiUsageLogs: 365 } });
  });

  it("does not warn when it stays longer, and never offers less than the budget needs", async () => {
    const { user } = start();
    await user.click(await field("Catatan pemakaian AI"));
    expect(screen.getAllByRole("option").map(({ textContent }) => textContent)).toEqual(["90 hari", "180 hari", "1 tahun", "2 tahun", "5 tahun", "10 tahun"]);
    await user.click(screen.getByRole("option", { name: "2 tahun" }));
    expect((await region("Masa simpan")).queryByText(/tidak bisa dikembalikan/)).toBeNull();
  });

  it("keeps showing a time that was set through the API", async () => {
    start({ settings: makeSettings({ retentionDays: { assistantConversations: 45, deletedJournals: 30, aiUsageLogs: 365, exports: 7, syncPayloads: 30 } }) });
    expect(await field("Percakapan Assistant")).toHaveTextContent("45 hari");
  });
});

describe("export", () => {
  it("asks for a file, waits for it, and saves it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { own, user } = start();
      const section = await region("Ekspor data");
      await user.click(await section.findByRole("button", { name: "Buat ekspor" }));
      expect(await section.findByText("Ekspormu sedang disiapkan")).toBeVisible();
      own.export = READY;
      await act(() => vi.advanceTimersByTimeAsync(2_500));
      expect(await section.findByText("Ekspormu siap, 1,2 MB")).toBeVisible();
      expect(section.getByText(/^Bisa diunduh sampai/)).toHaveTextContent("28 Des 2026, 10.00 WIB");
      await user.click(section.getByRole("button", { name: "Unduh ZIP" }));
      await waitFor(() => expect(download).toHaveBeenCalledExactlyOnceWith(`/api/v1/privacy/export/${READY.id}/download`));
      expect(own.requests).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the user to sign in again when that was too long ago, and makes nothing", async () => {
    const { own, user } = start({ privacy: { isOld: true } });
    const section = await region("Ekspor data");
    await user.click(await section.findByRole("button", { name: "Buat ekspor" }));
    expect(await section.findByText(/^File ini berisi semua datamu/)).toBeVisible();
    expect(own.requests).toBe(0);
    await user.click(section.getByRole("button", { name: "Masuk lagi" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login?next=%2Fsettings%2Fprivacy&again=1"));
  });

  it("does not save a file that expired while the page was open", async () => {
    const { own, user } = start({ privacy: { export: READY } });
    const section = await region("Ekspor data");
    const save = await section.findByRole("button", { name: "Unduh ZIP" });
    own.export = makeExport({ status: "expired" });
    await user.click(save);
    expect(await section.findByText("File ekspornya sudah dihapus")).toBeVisible();
    expect(download).not.toHaveBeenCalled();
    await user.click(section.getByRole("button", { name: "Buat lagi" }));
    expect(await section.findByText("Ekspormu sedang disiapkan")).toBeVisible();
  });

  it("offers another try when it failed", async () => {
    const { user, own } = start({ privacy: { export: makeExport({ status: "failed" }) } });
    const section = await region("Ekspor data");
    expect(await section.findByText("Ekspor gagal dibuat")).toBeVisible();
    await user.click(section.getByRole("button", { name: "Buat lagi" }));
    await waitFor(() => expect(own.requests).toBe(1));
  });

  it("says what the server still needs", async () => {
    const { user } = start({ privacy: { isPrepared: false } });
    const section = await region("Ekspor data");
    await user.click(await section.findByRole("button", { name: "Buat ekspor" }));
    expect(await section.findByRole("alert")).toHaveTextContent("Isi JOURNAL_ENCRYPTION_KEYS di berkas .env");
  });
});

describe("deleting the account", () => {
  it("is one step away", async () => {
    start();
    expect(await screen.findByRole("link", { name: "Hapus akun…" })).toHaveAttribute("href", "/settings/privacy/delete-account");
  });

  it("can be called off while there is time", async () => {
    const { own, user, container } = start({ privacy: { deletion: DELETION } });
    expect(await screen.findByText(/^Akunmu dihapus pada/)).toHaveTextContent("Akunmu dihapus pada 3 Jan 2027, 10.00 WIB");
    expect(screen.getByText(DELETION.id)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Hapus akun…" })).toBeNull();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Batalkan penghapusan" }));
    expect(await screen.findByText("Akunmu tidak jadi dihapus")).toBeVisible();
    expect(own.deletion).toBeNull();
    expect(await screen.findByRole("link", { name: "Hapus akun…" })).toBeVisible();
  });
});
