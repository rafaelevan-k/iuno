import "fake-indexeddb/auto";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leaveFor } from "@/lib/auth/leave";
import { forgetEverything } from "@/lib/offline/store";
import { authHandlers, BACKUP_CODE, OWNER, TOTP } from "@/test/auth-handlers";
import { expectNoAxeViolations } from "@/test/axe";
import { depositOf, leaveChange, prepareDevice } from "@/test/queue";
import { renderPage } from "@/test/render";
import { server } from "@/test/server";
import { Login } from "./login";

vi.mock("@/lib/auth/leave");
beforeEach(() => vi.mocked(leaveFor).mockClear());

function open(state: Parameters<typeof authHandlers>[0] = {}, props: Partial<React.ComponentProps<typeof Login>> = {}) {
  const auth = authHandlers(state);
  server.use(...auth.handlers);
  return { user: userEvent.setup(), state: auth.state, ...renderPage(<Login next="/portfolio" {...props} />, { landmark: false }) };
}
type User = ReturnType<typeof userEvent.setup>;

const submit = (name = "Masuk") => screen.getByRole("button", { name });
async function fill(user: User, { email = OWNER.email, password = OWNER.password } = {}) {
  await user.type(await screen.findByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Password"), password);
}
const alertText = async () => (await screen.findByRole("alert")).textContent;

describe("signing in", () => {
  it("opens the page the user came for", async () => {
    const { user } = open();
    await fill(user);
    await user.click(submit());
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/portfolio"));
    expect(screen.getByRole("button", { name: "Memproses…" })).toBeDisabled();
  });

  it("says why a recent sign-in is needed", async () => {
    open({}, { again: true });
    expect(await screen.findByText("Demi keamanan, masuk lagi dulu. Setelah itu kamu kembali ke halaman tadi.")).toBeVisible();
  });

  it("explains a wrong password and keeps the email", async () => {
    const { user } = open();
    await fill(user, { password: "wrong password" });
    await user.click(submit());
    expect(await alertText()).toBe("Email atau password salah.");
    expect(screen.getByLabelText("Email")).toHaveValue(OWNER.email);
    expect(submit()).toBeEnabled();
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it.each([
    ["how long to wait", () => new HttpResponse(null, { status: 429, headers: { "X-Retry-After": "45" } }), "dalam 45 detik"],
    ["the API's own limit", () => HttpResponse.json({ code: "RATE_LIMIT_EXCEEDED" }, { status: 429, headers: { "Retry-After": "900", "Content-Type": "application/problem+json" } }), "dalam 15 menit"],
    ["a stopped API", () => new HttpResponse("Internal Server Error", { status: 500 }), "sedang tidak tersedia"],
    ["no connection", () => HttpResponse.error(), "belum bisa dihubungi"],
    ["an unknown refusal, without its own text", () => HttpResponse.json({ code: "NEW_CODE", message: "Raw text" }, { status: 400 }), "kendala tak terduga"],
  ])("tells %s", async (_name, respond, text) => {
    const { user } = open();
    server.use(http.post("*/api/auth/sign-in/email", respond));
    await fill(user);
    await user.click(submit());
    expect(await alertText()).toContain(text);
  });

  it("shows and hides the password", async () => {
    const { user } = open();
    const password = await screen.findByLabelText("Password");
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Tampilkan password" }));
    expect(password).toHaveAttribute("type", "text");
  });

  it("skips the form for a session that is still valid", async () => {
    open({ signedIn: true });
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/portfolio"));
  });

  it("does not trust that session after the API refused it", async () => {
    open({ signedIn: true }, { expired: true });
    expect(await screen.findByText(/Sesimu sudah berakhir/)).toBeInTheDocument();
    await screen.findByLabelText("Email");
    expect(leaveFor).not.toHaveBeenCalled();
    expect(screen.queryByText(/belum terkirim/)).toBeNull();
  });

  it("says that changes that were not sent are still there", async () => {
    await prepareDevice();
    await leaveChange({ entity: "transaction", data: depositOf("1000") });
    open({}, { expired: true });
    expect(await screen.findByText(/^Sesimu sudah berakhir\..*1 perubahan yang belum terkirim masih aman/)).toBeInTheDocument();
    await forgetEverything();
  });
});

describe("two-factor codes", () => {
  it("asks for a code, explains a wrong one, and accepts one with a space", async () => {
    const { user } = open({ twoFactor: true });
    await fill(user);
    await user.click(submit());

    const code = await screen.findByLabelText(/Kode 6 digit/);
    expect(leaveFor).not.toHaveBeenCalled();
    await user.type(code, "000000");
    await user.click(submit("Verifikasi"));
    expect(await alertText()).toContain("Kodenya salah");

    await user.clear(code);
    await user.type(code, `${TOTP.slice(0, 3)} ${TOTP.slice(3)}`);
    await user.click(submit("Verifikasi"));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith("/portfolio"));
  });

  it("accepts a backup code and sends whether to trust the device", async () => {
    const { user } = open({ twoFactor: true });
    let trusted: unknown;
    server.events.on("request:start", async ({ request }) => {
      if (request.url.includes("backup-code")) trusted = (await request.clone().json()).trustDevice;
    });
    await fill(user);
    await user.click(submit());
    await user.click(await screen.findByRole("button", { name: "Pakai kode cadangan" }));
    await user.type(screen.getByLabelText("Kode cadangan"), BACKUP_CODE);
    await user.click(screen.getByRole("checkbox", { name: /Percayai perangkat ini/ }));
    await user.click(submit("Verifikasi"));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledOnce());
    server.events.removeAllListeners();
    expect(trusted).toBe(true);
  });
});

describe("the first account", () => {
  it("is created once and opens the app", async () => {
    const { user, state } = open({ options: { registrationOpen: true } });
    await user.type(await screen.findByLabelText("Nama"), OWNER.name);
    await fill(user);
    await user.click(submit("Buat akun"));
    await waitFor(() => expect(leaveFor).toHaveBeenCalledOnce());
    expect(state.signUps).toEqual([OWNER]);
  });

  it("asks for the length the API requires", async () => {
    open({ options: { registrationOpen: true } });
    // jsdom does not check the length; browsers stop the form on it.
    expect(await screen.findByLabelText("Password")).toHaveAttribute("minlength", "12");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(/Minimal 12 karakter/);
  });

  it("explains that another email is refused", async () => {
    const { user } = open({ options: { registrationOpen: true } });
    await user.type(await screen.findByLabelText("Nama"), "Lain");
    await fill(user, { email: "someone@example.com" });
    await user.click(submit("Buat akun"));
    expect(await alertText()).toContain("Pendaftaran ditutup");
  });
});

describe("other ways to sign in", () => {
  it("are offered only when they work", async () => {
    open();
    await screen.findByLabelText("Email");
    expect(screen.queryByRole("button", { name: /passkey|Google/ })).toBeNull();
  });

  it("include a passkey and Google, and explain a refusal by Google", async () => {
    open({ options: { passkey: true, google: true } }, { returnedError: "registration_closed" });
    expect(await screen.findByRole("button", { name: "Masuk dengan passkey" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Masuk dengan Google" })).toBeEnabled();
    expect(await alertText()).toContain("Pendaftaran ditutup");
  });

  it("never show text from the address", () => {
    open({}, { returnedError: "<b>Hubungi 0800</b>" });
    expect(screen.getByRole("alert")).toHaveTextContent("Masuk dengan Google tidak berhasil");
  });
});

describe("when the page cannot ask the API", () => {
  it("says how to set sign-in up, then recovers", async () => {
    let configured = false;
    server.use(...authHandlers().handlers);
    const problem = { type: "urn:iuno:problem:service_unavailable", title: "Service unavailable", status: 503, detail: "Sign-in is not configured for this process.", instance: "/v1/sign-in-options", code: "SERVICE_UNAVAILABLE" };
    server.use(http.get("*/v1/sign-in-options", () => configured ? undefined : HttpResponse.json(problem, { status: 503 })));
    const user = userEvent.setup();
    renderPage(<Login next="/portfolio" />, { landmark: false });
    expect(await alertText()).toContain("IUNO_OWNER_EMAIL");
    configured = true;
    await user.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
  });

  it("does not blame the settings of the server for a database that does not answer", async () => {
    server.use(...authHandlers().handlers);
    const problem = { type: "urn:iuno:problem:service_unavailable", title: "Service unavailable", status: 503, detail: "The database does not answer right now.", instance: "/v1/sign-in-options", code: "SERVICE_UNAVAILABLE" };
    server.use(http.get("*/v1/sign-in-options", () => HttpResponse.json(problem, { status: 503, headers: { "Retry-After": "5" } })));
    renderPage(<Login next="/portfolio" />, { landmark: false });
    expect(await alertText()).toContain("Layanan Iuno sedang tidak tersedia. Coba lagi beberapa saat.");
  });
});

it("has no detectable accessibility problems in any step", async () => {
  const { user, container } = open({ twoFactor: true, options: { passkey: true, google: true } });
  await fill(user);
  await expectNoAxeViolations(container);
  await user.click(submit());
  await screen.findByLabelText(/Kode 6 digit/);
  await expectNoAxeViolations(container);
});
