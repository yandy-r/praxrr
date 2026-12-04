import { expect, type Page, test } from '@playwright/test';

const E2E_USERNAME = process.env.E2E_USERNAME;
const E2E_PASSWORD = process.env.E2E_PASSWORD;
const AUTH_REQUIRED = 'AUTH is required. Set E2E_USERNAME and E2E_PASSWORD to run auth-gated UI e2e tests.';

/**
 * Log in (or create the first account) the same way the other e2e specs do,
 * then report whether the wizard's forward gate redirected us into `/setup`.
 * Unlike `/settings/general` et al, the wizard has no stable "already past
 * auth" landing page to check against, so callers branch on the final URL.
 */
async function signInAndLandWhereverTheGateSends(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  if (page.url().includes('/auth/setup')) {
    test.skip(!E2E_USERNAME || !E2E_PASSWORD, AUTH_REQUIRED);

    await page.getByRole('textbox', { name: 'Username' }).fill(E2E_USERNAME!);
    await page.getByLabel('Password').fill(E2E_PASSWORD!);
    await page.getByLabel('Confirm Password').fill(E2E_PASSWORD!);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.waitForLoadState('networkidle');
  }

  if (page.url().includes('/auth/login')) {
    test.skip(!E2E_USERNAME || !E2E_PASSWORD, AUTH_REQUIRED);

    await page.getByRole('textbox', { name: 'Username' }).fill(E2E_USERNAME!);
    await page.getByLabel('Password').fill(E2E_PASSWORD!);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForLoadState('networkidle');
  }
}

/** Subset of `GET /api/v1/setup/state` read by this spec. */
interface SetupStateBody {
  wizard: { currentStep: string };
}

/**
 * The wizard step the setup API reports, or `null` once the wizard is closed
 * (skipped, completed, or dismissed: the API answers 403).
 */
async function runningWizardStep(page: Page): Promise<string | null> {
  const response = await page.request.get('/api/v1/setup/state');
  if (response.status() === 200) {
    const body: SetupStateBody = await response.json();
    return body.wizard.currentStep;
  }
  expect(response.status(), 'GET /api/v1/setup/state must be 200 (running) or 403 (closed)').toBe(403);
  return null;
}

/**
 * 5.1 Setup wizard happy path.
 *
 * Exercises the first-run wizard end-to-end: a fresh deployment's forward
 * gate (`resolveWizardRedirect`) forces every page navigation into `/setup`,
 * the welcome step advances to `connect-arr`, and "Skip wizard" returns to
 * the app and disables the gate for good. Only meaningful against a server
 * whose `setup_state` hasn't been completed/dismissed yet (a clean
 * `dist/dev` data dir) — once dismissed on a shared dev database these tests
 * skip themselves rather than fail, since the gate they exercise no longer
 * fires.
 *
 * Like 5.2, `setup_state` is restored through the public setup API in
 * `finally`: the first test puts the wizard back on the step it found, and the
 * second makes sure the wizard ends up closed even when it fails before "Skip
 * wizard", so later specs are not redirected into `/setup`.
 */
test.describe('5.1 Setup wizard happy path', () => {
  test.describe.configure({ timeout: 120_000 });

  test('fresh deployment is forced into /setup/welcome and "Get started" advances to connect-arr', async ({ page }) => {
    await signInAndLandWhereverTheGateSends(page);

    test.skip(
      !page.url().includes('/setup'),
      'Wizard already completed/dismissed on this server; forward gate no longer applies.'
    );

    const originalStep = await runningWizardStep(page);
    expect(originalStep, 'the forward gate fired, so the setup API must report a running wizard').not.toBeNull();

    try {
      await expect(page).toHaveURL(/\/setup\/welcome$/);
      await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();

      await page.getByRole('button', { name: 'Get started' }).click();
      await page.waitForLoadState('networkidle');

      await expect(page).toHaveURL(/\/setup\/connect-arr$/);
      await expect(page.getByRole('heading', { name: 'Connect', exact: true })).toBeVisible();
    } finally {
      const response = await page.request.patch('/api/v1/setup/state', { data: { currentStep: originalStep } });
      expect(response.ok(), 'PATCH /api/v1/setup/state failed during setup_state restore').toBe(true);
    }
  });

  test('Skip wizard returns to the app and the forward gate no longer fires', async ({ page }) => {
    await signInAndLandWhereverTheGateSends(page);

    test.skip(!page.url().includes('/setup'), 'Wizard already completed/dismissed on this server; nothing to skip.');

    try {
      await page.getByRole('button', { name: 'Skip wizard' }).click();
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveURL('/');

      // Re-navigate to confirm the forward gate is gone for good, not just for
      // this one response.
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await expect(page).not.toHaveURL(/\/setup/);
    } finally {
      // Leave the wizard closed (skipped) so later specs are not redirected
      // into `/setup`, even if this test failed before "Skip wizard" landed.
      if ((await runningWizardStep(page)) !== null) {
        const response = await page.request.post('/api/v1/setup/skip');
        expect(response.ok(), 'POST /api/v1/setup/skip failed during setup_state restore').toBe(true);
      }
    }
  });
});
