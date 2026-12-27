import "fake-indexeddb/auto";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { forgetEverything } from "@/lib/offline/store";
import { OWNER, TOTP } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { renderPage } from "@/test/render";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { BACKUP_CODES, makeSession, securityHandlers } from "@/test/security-handlers";
import { server } from "@/test/server";
import { SecurityPage } from "./security-page";

vi.mock("@/lib/auth/leave");
beforeEach(() => vi.mocked(leaveFor).mockClear());
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window.navigator, "credentials");
  return forgetEverything();
});

function start(options: Parameters<typeof securityHandlers>[0] = {}) {
  window.history.replaceState(null, "", "/settings/security");
  const { state, handlers } = securityHandlers(options);
  server.use(...handlers);
  return { state, user: userEvent.setup(), ...renderPage(<SecurityPage />) };
}
const region = async (name: string) => within(await screen.findByRole("region", { name }));
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }));
/** As far as the browser goes before it asks for a finger. */
function supportPasskeys(create: () => Promise<unknown>) {
  vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
  Object.defineProperty(window.navigator, "credentials", { configurable: true, value: { create } });
}

describe("devices that are signed in", () => {
  it("shows this one first and ends another one", async () => {
    const { state, user, container } = start();
    const devices = await region("Perangkat yang sedang masuk");
    await devices.findByText("2 perangkat sedang masuk");
    const [here, there] = devices.getAllByRole("listitem");
    expect(within(here!).getByText("Perangkat ini")).toBeVisible();
    expect(there).toHaveTextContent(/^Safari di iPhone.*terakhir dipakai 25 Des 2026, dari 203\.0\.113\.7/);
    await expectNoAxeViolations(container);
    await user.click(devices.getByRole("button", { name: "Keluarkan Safari di iPhone, masuk 20 Des 2026" }));
    await user.click((await dialog("Keluarkan Safari di iPhone?")).getByRole("button", { name: "Keluarkan" }));
    expect(await devices.findByText("1 perangkat sedang masuk")).toBeVisible();
    expect(state.sessions.map(({ id }) => id)).toEqual(["a"]);
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it("ends all others at once", async () => {
    const { state, user } = start({ sessions: [makeSession("a"), makeSession("b"), makeSession("c")] });
    const devices = await region("Perangkat yang sedang masuk");
    await user.click(await devices.findByRole("button", { name: "Keluarkan semua perangkat lain" }));
    await user.click((await dialog("Keluarkan 2 perangkat lain?")).getByRole("button", { name: "Keluarkan" }));
    await waitFor(() => expect(state.sessions.map(({ id }) => id)).toEqual(["a"]));
  });

  it("signs out when the session in use is ended here", async () => {
    const { state, user } = start();
    await user.click(await (await region("Perangkat yang sedang masuk")).findByRole("button", { name: "Keluar" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login"));
    expect(state.sessions.map(({ id }) => id)).toEqual(["b"]);
  });

  it("asks first when ending the session in use would lose changes", async () => {
    await prepareDevice();
    await leaveChange({ entity: "transaction", data: depositOf("150000") });
    const { state, user } = start();
    await user.click(await (await region("Perangkat yang sedang masuk")).findByRole("button", { name: "Keluar" }));
    expect(await screen.findByRole("dialog", { name: "1 perubahan belum terkirim" })).toBeVisible();
    expect(state.sessions).toHaveLength(2);
  });

  it("leaves for the login page when another device ended the session in use", async () => {
    const { state, user } = start();
    const devices = await region("Perangkat yang sedang masuk");
    await user.click(await devices.findByRole("button", { name: "Keluarkan Safari di iPhone, masuk 20 Des 2026" }));
    state.sessions = state.sessions.filter(({ id }) => id !== "a");
    await user.click((await dialog("Keluarkan Safari di iPhone?")).getByRole("button", { name: "Keluarkan" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login?next=%2Fsettings%2Fsecurity&expired=1"));
  });

  it("asks to sign in again when that was more than a day ago", async () => {
    const { state, user } = start({ isOld: true });
    const devices = await region("Perangkat yang sedang masuk");
    await user.click(await devices.findByRole("button", { name: "Masuk lagi" }));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/login?next=%2Fsettings%2Fsecurity&again=1"));
    expect(state.sessions.map(({ id }) => id)).toEqual(["b"]);
  });
});

describe("the password", () => {
  async function fill(user: ReturnType<typeof userEvent.setup>, [current, next, repeated]: [string, string, string]) {
    const form = await region("Password");
    await user.type(form.getByLabelText("Password sekarang"), current);
    await user.type(form.getByLabelText("Password baru"), next);
    await user.type(form.getByLabelText("Ulangi password baru"), repeated);
    await user.click(form.getByRole("button", { name: "Ganti password" }));
    return form;
  }

  it("is changed, and other devices have to sign in again", async () => {
    const { state, user } = start();
    const form = await fill(user, [OWNER.password, "a much better sentence", "a much better sentence"]);
    await waitFor(() => expect(form.getByLabelText("Password sekarang")).toHaveValue(""));
    expect(state).toMatchObject({ password: "a much better sentence", sessions: [{ id: "a" }] });
  });

  it("stays when the current one is wrong", async () => {
    const { state, user } = start();
    const form = await fill(user, ["not my password", "a much better sentence", "a much better sentence"]);
    await waitFor(() => expect(form.getByLabelText("Password sekarang")).toHaveAccessibleDescription("Passwordnya salah."));
    expect(form.getByLabelText("Password sekarang")).toHaveFocus();
    expect(form.getByLabelText("Password baru")).toHaveValue("a much better sentence");
    expect(state.password).toBe(OWNER.password);
  });

  it("is checked before it is sent", async () => {
    const { user } = start();
    const form = await fill(user, [OWNER.password, "short", "shorter"]);
    expect(form.getByLabelText("Password baru")).toHaveFocus();
    expect(form.getByLabelText("Password baru")).toHaveAccessibleDescription(/Password minimal 12 karakter\.$|^Password minimal 12 karakter\./);
    expect(form.getByLabelText("Ulangi password baru")).toHaveAccessibleDescription("Kedua password baru tidak sama.");
  });

  it("is not asked from someone who signs in with Google", async () => {
    start({ methods: ["google"] });
    expect((await region("Password")).getByText(/^Akunmu masuk lewat Google/)).toHaveTextContent("jalankan pnpm auth:reset-password");
    expect(screen.queryByRole("button", { name: "Ganti password" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Nyalakan" })).toBeNull();
  });
});

describe("the code from an app", () => {
  it("is on once a first code was right, and gives the backup codes then", async () => {
    const { state, user } = start();
    await user.click(await screen.findByRole("button", { name: "Nyalakan" }));
    const password = await dialog("Nyalakan verifikasi dua langkah");
    await user.type(password.getByLabelText("Passwordmu"), `wrong{Enter}`);
    await waitFor(() => expect(password.getByLabelText("Passwordmu")).toHaveAccessibleDescription("Passwordnya salah."));
    await user.clear(password.getByLabelText("Passwordmu"));
    await user.type(password.getByLabelText("Passwordmu"), `${OWNER.password}{Enter}`);

    const app = await dialog("Hubungkan aplikasinya");
    expect(app.getByRole("img", { name: "Kode QR untuk aplikasi autentikator" })).toBeVisible();
    expect(app.getByText("ABCD EFGH IJ")).toBeVisible();
    await expectNoAxeViolations(document.body);
    await user.type(app.getByLabelText("Kode 6 digit"), "000000{Enter}");
    await waitFor(() => expect(app.getByLabelText("Kode 6 digit")).toHaveAccessibleDescription("Kodenya salah atau sudah kedaluwarsa. Coba kode terbaru."));
    expect(state.twoFactor).toBe(false);
    await user.clear(app.getByLabelText("Kode 6 digit"));
    await user.type(app.getByLabelText("Kode 6 digit"), `${TOTP.slice(0, 3)} ${TOTP.slice(3)}{Enter}`);

    const codes = await dialog("Verifikasi dua langkah menyala");
    expect(codes.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(BACKUP_CODES);
    await user.click(codes.getByRole("button", { name: "Sudah kusimpan" }));
    expect(await (await region("Verifikasi dua langkah")).findByText("Menyala")).toBeVisible();
  });

  it("can be turned off with the password", async () => {
    const { state, user } = start({ twoFactor: true });
    await user.click(await screen.findByRole("button", { name: "Matikan" }));
    const question = await dialog("Matikan verifikasi dua langkah?");
    await user.type(question.getByLabelText("Passwordmu"), `${OWNER.password}{Enter}`);
    await waitFor(() => expect(state.twoFactor).toBe(false));
    expect(await (await region("Verifikasi dua langkah")).findByText("Mati")).toBeVisible();
  });

  it("gets new backup codes", async () => {
    const { user } = start({ twoFactor: true });
    await user.click(await screen.findByRole("button", { name: "Buat kode cadangan baru" }));
    await user.type((await dialog("Buat kode cadangan baru")).getByLabelText("Passwordmu"), `${OWNER.password}{Enter}`);
    expect((await dialog("Kode cadangan baru")).getByText("ccccc-33333")).toBeVisible();
  });
});

describe("passkeys", () => {
  const passkeys = [{ id: "p1", name: "Laptop kerja", createdAt: "2026-12-10T03:00:00.000Z" }];

  it("can be renamed and removed", async () => {
    const { state, user } = start({ passkeys });
    const list = await region("Passkey");
    await user.click(await list.findByRole("button", { name: "Ganti nama Laptop kerja" }));
    const naming = await dialog("Ganti nama passkey");
    await user.clear(naming.getByLabelText("Nama"));
    await user.type(naming.getByLabelText("Nama"), "Laptop rumah{Enter}");
    await user.click(await list.findByRole("button", { name: "Hapus Laptop rumah" }));
    await user.click((await dialog("Hapus Laptop rumah?")).getByRole("button", { name: "Hapus passkey" }));
    expect(await list.findByText("Belum ada passkey.")).toBeVisible();
    expect(state.passkeys).toEqual([]);
  });

  it("explains a browser that cannot make one", async () => {
    start();
    expect(await (await region("Passkey")).findByText(/^Browser ini tidak mendukung passkey/)).toBeVisible();
  });

  it("stays as it was when the user closes the browser's window", async () => {
    supportPasskeys(() => Promise.reject(new DOMException("closed", "NotAllowedError")));
    const { user } = start();
    await user.click(await screen.findByRole("button", { name: "Tambah passkey" }));
    const adding = await dialog("Tambah passkey");
    await user.click(adding.getByRole("button", { name: "Lanjutkan" }));
    expect(await adding.findByRole("alert")).toHaveTextContent("Passkey belum ditambahkan, karena dibatalkan atau waktunya habis. Coba lagi.");
    expect(adding.getByRole("button", { name: "Lanjutkan" })).toHaveAttribute("aria-disabled", "false");
  });

  it("asks to sign in again when that was more than a day ago", async () => {
    supportPasskeys(() => Promise.reject(new Error("not reached")));
    const { user } = start({ isOld: true });
    await user.click(await screen.findByRole("button", { name: "Tambah passkey" }));
    const adding = await dialog("Tambah passkey");
    await user.click(adding.getByRole("button", { name: "Lanjutkan" }));
    expect(await adding.findByRole("button", { name: "Masuk lagi" })).toBeVisible();
  });
});
