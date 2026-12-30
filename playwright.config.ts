import { defineConfig, devices } from "@playwright/test";

/** Each part runs the built app with its own throwaway database, so the parts can run side by side. */
const sizes = {
  phone: devices["iPhone 15"],
  laptop: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
};
const runs = (["phone", "laptop"] as const).flatMap((size) => ["plan", "friends", "instagram", "screenshots", "stories", "videos"].map((part) => ({ size, part })))
  .map((r, i) => ({ ...r, name: `${r.size}-${r.part}`, port: 3211 + i }));

export default defineConfig({
  testDir: "tests/e2e", workers: 4, timeout: 60_000, reporter: "list",
  use: { trace: "retain-on-failure" },
  projects: runs.map((r) => ({ name: r.name, testMatch: `${r.part}.spec.ts`, use: { ...sizes[r.size], baseURL: `http://localhost:${r.port}` } })),
  webServer: runs.map((r) => ({
    command: `rm -rf .data/e2e-${r.name} && npx next start -p ${r.port}`,
    url: `http://localhost:${r.port}/enter`, reuseExistingServer: false, timeout: 60_000,
    env: { PROOF_DATA_DIR: `.data/e2e-${r.name}`, NODE_OPTIONS: "--import ./tests/e2e/fake-instagram.mjs" },
  })),
});
