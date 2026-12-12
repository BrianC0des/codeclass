import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const launchOptions = {
  ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
  ...(process.env.PLAYWRIGHT_NO_SANDBOX === '1' ? { args: ['--no-sandbox'] } : {}),
};

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Specs share one database.
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:8098',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10000,
    navigationTimeout: 30000,
    launchOptions,
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'chromium-tablet',
      use: { ...devices['iPad (gen 7)'], defaultBrowserType: 'chromium' },
    },
    {
      name: 'chromium-mobile',
      use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' },
    },
  ],
  // The built site, served by PHP as in the lab, on the throwaway coderoom_test database.
  webServer: {
    command: 'php ../scripts/setup_test_db.php && php -S 127.0.0.1:8098 -t ../public ../public/index.php',
    url: 'http://127.0.0.1:8098/api/health',
    env: { CODEROOM_DB_NAME: 'coderoom_test', PHP_CLI_SERVER_WORKERS: '6' },
    reuseExistingServer: false,
    stderr: 'ignore',
    timeout: 60000,
  },
});
