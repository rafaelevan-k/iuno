import { loadEnvironmentFileIfPresent } from "@iuno/config";
import { createDatabaseClient, RecommendationPolicyRepository } from "@iuno/db";
import { SCORE_COMPONENTS } from "@iuno/domain/scoring";

import { toPolicy } from "../recommendations/policy.js";
import { describeProblem } from "./database-problem.js";

const USAGE = "Cara pakai:\n  pnpm policy                     daftar versi kebijakan\n  pnpm policy activate <versi>    pakai versi itu untuk rekomendasi berikutnya";

/** Shows the versions of the recommendation policy, and activates the one that the owner names. */
try {
  const [command = "list", version, ...rest] = process.argv.slice(2);
  const isActivation = command === "activate" && version !== undefined && rest.length === 0;
  if (!isActivation && (command !== "list" || version !== undefined)) throw new Error(USAGE);
  loadEnvironmentFileIfPresent(new URL("../../../../.env", import.meta.url));
  const database = createDatabaseClient();
  try {
    const policies = new RecommendationPolicyRepository(database.db);
    if (isActivation) {
      const before = await policies.findActive();
      const row = await policies.find(version);
      if (row === undefined) throw new Error(`Versi ${version} tidak ada. Lihat daftarnya: pnpm policy`);
      // A version that this code cannot follow would stop every recommendation.
      toPolicy(row);
      await policies.activate(version);
      console.log(`Kebijakan ${version} aktif. Rekomendasi berikutnya memakainya; yang lama tidak berubah.${before === undefined || before.version === version ? "" : ` Untuk kembali: pnpm policy activate ${before.version}`}`);
    } else {
      for (const row of await policies.list()) {
        const { weights } = toPolicy(row);
        console.log(`${row.isActive ? "* aktif   " : "  nonaktif"}  ${row.version}  ${SCORE_COMPONENTS.map((component) => `${component} ${weights[component]}`).join(", ")}`);
      }
    }
  } finally {
    await database.close();
  }
} catch (error) {
  console.error(describeProblem(error, "Kebijakan tidak bisa dibaca atau diubah"));
  process.exitCode = 1;
}
