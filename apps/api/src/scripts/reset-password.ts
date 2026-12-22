import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";

import { loadEnvironmentFileIfPresent, readApiConfig } from "@iuno/config";
import { createDatabaseClient } from "@iuno/db";

import { checkNewPassword, resetPassword } from "../auth/reset-password.js";

/** Asks without showing what is typed. */
function askHidden(question: string): Promise<string> {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const prompt = createInterface({ input: stdin, output: silent, terminal: true });
  stdout.write(question);
  return new Promise((resolve, reject) => {
    prompt.once("SIGINT", () => {
      prompt.close();
      stdout.write("\n");
      reject(new Error("Dibatalkan."));
    });
    prompt.question("", (answer) => {
      prompt.close();
      stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main(): Promise<string> {
  const { values } = parseArgs({
    options: { "remove-other-methods": { type: "boolean", default: false } },
  });
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  const { auth } = readApiConfig();
  if (auth === undefined) throw new Error("Isi IUNO_OWNER_EMAIL di .env terlebih dahulu.");
  // A piped password would stay in the shell history.
  if (!stdin.isTTY) throw new Error("Jalankan perintah ini langsung di terminal.");

  const password = await askHidden("Password baru (tidak ditampilkan): ");
  const problem = checkNewPassword(password, await askHidden("Ulangi password baru: "));
  if (problem !== undefined) throw new Error(problem);

  const database = createDatabaseClient();
  try {
    const changed = await resetPassword(database.db, {
      email: auth.ownerEmail,
      password,
      removeOtherMethods: values["remove-other-methods"],
    });
    if (!changed) throw new Error("Akun untuk IUNO_OWNER_EMAIL belum dibuat.");
  } catch (error) {
    // Driver errors can include connection details, so only the code is shown.
    const cause = error instanceof Error ? error.cause : undefined;
    if (typeof cause === "object" && cause !== null && "code" in cause) {
      throw new Error(`Database menolak perubahan (${String(cause.code)}).`, { cause: error });
    }
    throw error;
  } finally {
    await database.close();
  }
  return "Password diganti dan semua perangkat sudah dikeluarkan.";
}

try {
  console.log(await main());
} catch (error) {
  console.error(error instanceof Error ? error.message : "Reset password gagal.");
  process.exitCode = 1;
} finally {
  // An open input would keep the process running.
  stdin.destroy();
}
