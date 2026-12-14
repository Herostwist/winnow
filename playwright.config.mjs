// e2e: loads dist/ into Playwright's own Chromium (never your real browser profile).
// `npm run e2e` builds first. Set WINNOW_E2E_REAL=1 to also run the real-model smoke test.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
});
