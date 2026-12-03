import { defineConfig } from "@playwright/test";

// End-to-end run on Stellar testnet with team-held practice wallets.
// It makes fresh practice listings (e2e/listing.sh), so it needs the Stellar CLI,
// Rust and network access, and takes about 30 minutes. Not part of CI.
const PORT = Number(process.env.E2E_PORT ?? 5392);

export default defineConfig({
  testDir: "e2e",
  timeout: 60 * 60 * 1000,
  expect: { timeout: 60_000 },
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 60_000, navigationTimeout: 60_000 },
  webServer: {
    // A built copy, not the dev server: the dev server can reload the page, which drops
    // the practice key held in the tab. listing.sh copies cases.json into dist as well.
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: { VITE_PRACTICE_KEY_WALLET: "1" },
  },
});
