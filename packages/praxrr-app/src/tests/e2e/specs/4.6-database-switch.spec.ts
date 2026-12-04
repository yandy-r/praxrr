import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { ensureAuthenticated } from '../helpers/auth';
import { linkPcd } from '../helpers/linkPcd';
import { unlinkPcdByName } from '../helpers/unlinkPcd';

const PROFILE = 'Example Profile';
const CUSTOM_FORMAT = 'Example Format';
const RELEASE = 'Example.Movie.2024.1080p.WEB-DL';
const PROFILE_VALUE = `pcd:${encodeURIComponent(PROFILE)}`;
const CONDITIONS_KEY = 'custom-formats:general:conditions';

test.describe('Database switching', () => {
  let fixturePath: string;
  let sourceName: string;
  let destinationName: string;
  let sourceId: number;
  let destinationId: number;

  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    try {
      await ensureAuthenticated(page);
      const fixtureRoot = path.resolve('dist/test/e2e');
      await mkdir(fixtureRoot, { recursive: true });
      fixturePath = await mkdtemp(path.join(fixtureRoot, 'database-switch-'));
      const suffix = path.basename(fixturePath);
      sourceName = `Source ${suffix}`;
      destinationName = `Destination ${suffix}`;

      async function linkFixture(name: string, minimumScore: number) {
        const repository = path.join(fixturePath, name);
        const profiles = path.join(repository, 'entities/quality-profiles');
        const formats = path.join(repository, 'entities/custom-formats');
        await mkdir(profiles, { recursive: true });
        await mkdir(formats, { recursive: true });
        await writeFile(
          path.join(repository, 'pcd.json'),
          JSON.stringify({
            name,
            version: '1.0.0',
            description: 'Database-switch regression fixture',
            arr_types: ['radarr'],
            dependencies: { 'https://github.com/yandy-r/praxrr-schema': '1.0.0' },
            praxrr: { minimum_version: '2.1.0' },
          })
        );
        await writeFile(
          path.join(profiles, 'example.yaml'),
          JSON.stringify({
            migration: { format: 'yaml', version: 1, source: 'pcd-export' },
            name: PROFILE,
            language: 'Any',
            tags: [],
            description: 'Database-switch regression fixture',
            orderedItems: [{ type: 'quality', name: 'WEBDL-1080p', position: 0, enabled: true, upgradeUntil: true }],
            minimumScore,
            upgradeUntilScore: 100,
            upgradeScoreIncrement: 1,
            customFormatScores: [],
          })
        );
        await writeFile(
          path.join(formats, 'example.yaml'),
          JSON.stringify({
            migration: { format: 'yaml', version: 1, source: 'pcd-export' },
            name: CUSTOM_FORMAT,
            description: 'Preference fixture',
            includeInRename: false,
            tags: [],
            conditions: [],
            tests: [],
          })
        );
        return linkPcd(page, { name, repoUrl: pathToFileURL(repository).href, autoPull: false });
      }

      sourceId = await linkFixture(sourceName, 10);
      destinationId = await linkFixture(destinationName, 20);
    } finally {
      await page.close();
    }
  });

  test.afterAll(async ({ browser }) => {
    if (!fixturePath) return;
    const page = await browser.newPage();
    try {
      await ensureAuthenticated(page);
      await unlinkPcdByName(page, sourceName);
      await unlinkPcdByName(page, destinationName);
    } finally {
      await page.close();
      await rm(fixturePath, { recursive: true, force: true });
    }
  });

  test.beforeEach(async ({ page }) => {
    await ensureAuthenticated(page);
    await page.route('**/api/v1/parser/health', (route) => route.fulfill({ json: { parserAvailable: true } }));
  });

  test('Goals requires a fresh preview for a same-named profile in the destination database', async ({ page }) => {
    await page.goto(`/goals/${sourceId}`);
    const apply = page.getByRole('button', { name: 'Apply goal' });
    await expect(apply).toBeEnabled();

    let releasePreview!: () => void;
    const previewGate = new Promise<void>((resolve) => {
      releasePreview = resolve;
    });
    await page.route('**/api/v1/goals/preview', async (route) => {
      await previewGate;
      await route.continue();
    });
    try {
      await page.getByRole('combobox', { name: 'Database' }).selectOption(String(destinationId));
      await expect(page).toHaveURL(`/goals/${destinationId}`);
      await expect(apply).toBeDisabled();

      const preview = page.waitForResponse('**/api/v1/goals/preview');
      releasePreview();
      const response = await preview;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject({ databaseId: destinationId, profileName: PROFILE });
      await expect(apply).toBeEnabled();
    } finally {
      releasePreview();
    }
  });

  test('Score Simulator clears the release, profile, overrides, and results', async ({ page }) => {
    await page.route('**/api/v1/simulate/score', (route) =>
      route.fulfill({
        json: {
          parserAvailable: true,
          results: [
            {
              id: 'release-1',
              title: RELEASE,
              parsed: null,
              cfMatches: [],
              profileScores: [
                {
                  profileName: PROFILE_VALUE,
                  totalScore: 100,
                  minimumScore: 10,
                  upgradeUntilScore: 100,
                  contributions: [{ cfName: 'Example Format', score: 100 }],
                },
              ],
            },
          ],
        },
      })
    );
    const query = new URLSearchParams({ title: RELEASE, profile: PROFILE_VALUE });
    await page.goto(`/score-simulator/${sourceId}?${query}`);
    const overrideRow = page.locator('li', { hasText: 'Example Format' });
    await overrideRow.getByRole('button', { name: 'Edit score for Example Format' }).click();
    await overrideRow.getByRole('spinbutton').fill('40');
    await expect(page.getByText(/Current:\s*40/)).toBeVisible();

    await page.getByRole('link', { name: destinationName }).click();
    await expect(page).toHaveURL(`/score-simulator/${destinationId}`);
    await expect(page.locator('#score-simulator-title')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Select quality profile...' })).toBeVisible();
    await expect(page.getByText('Total Score', { exact: true })).toHaveCount(0);
    await expect(page.getByText('1 What-if change active.')).toHaveCount(0);
  });

  test('Impact Simulator clears the release, profile, proposed changes, and config diff', async ({ page }) => {
    function encode(value: unknown) {
      return Buffer.from(JSON.stringify(value)).toString('base64');
    }
    const query = new URLSearchParams({
      profiles: encode([PROFILE_VALUE]),
      releases: encode([RELEASE]),
      changes: encode([
        { kind: 'set_profile_setting', profileName: PROFILE, field: 'minimum_custom_format_score', value: 30 },
      ]),
    });
    await page.goto(`/impact-simulator/${sourceId}?${query}`);
    const configDiff = page.getByRole('heading', { name: 'Config diff' });
    await expect(configDiff).toBeVisible();

    await page.getByRole('link', { name: destinationName }).click();
    await expect(page).toHaveURL(`/impact-simulator/${destinationId}`);
    await expect(page.locator('#impact-release-titles')).toHaveValue('');
    const profile = page.getByRole('checkbox', { name: PROFILE });
    await expect(profile).not.toBeChecked();
    await expect(configDiff).toHaveCount(0);

    await profile.check();
    await page.locator('#impact-release-titles').fill(RELEASE);
    const simulation = page.waitForRequest('**/api/v1/simulate/impact');
    await page.getByRole('button', { name: 'Simulate', exact: true }).click();
    expect((await simulation).postDataJSON()).toMatchObject({ databaseId: destinationId, proposedChanges: [] });
  });

  test('Resolved Config keeps the latest entity names when a previous database responds last', async ({ page }) => {
    const oldNamesUrl = `**/api/v1/pcd/${sourceId}/resolved/qualityProfile`;
    const newNamesUrl = `**/api/v1/pcd/${destinationId}/resolved/customFormat`;
    let releaseOldNames!: () => void;
    const oldNamesGate = new Promise<void>((resolve) => {
      releaseOldNames = resolve;
    });
    await page.route(oldNamesUrl, async (route) => {
      await oldNamesGate;
      await route.fulfill({ json: { entities: [{ name: PROFILE }] } });
    });
    await page.route(newNamesUrl, (route) => route.fulfill({ json: { entities: [{ name: 'Example Format' }] } }));

    try {
      const oldNamesRequest = page.waitForRequest(oldNamesUrl);
      await page.goto(`/resolved-config/${sourceId}`);
      await oldNamesRequest;
      await page.getByRole('combobox', { name: 'Entity type' }).selectOption('customFormat');
      await page.getByRole('combobox', { name: 'Database' }).selectOption(String(destinationId));
      await expect(page).toHaveURL(`/resolved-config/${destinationId}`);
      const entityName = page.getByRole('combobox', { name: 'Entity name' });
      await expect(entityName).toHaveValue('Example Format');

      const oldNamesResponse = page.waitForResponse(oldNamesUrl);
      releaseOldNames();
      await (await oldNamesResponse).finished();
      await page.waitForLoadState('networkidle');
      await expect(entityName).toHaveValue('Example Format');
      await expect(entityName.getByRole('option', { name: PROFILE })).toHaveCount(0);
    } finally {
      releaseOldNames();
    }
  });

  for (const { label, endpoint, field, value } of [
    { label: 'Show Advanced', endpoint: 'ui-preferences', field: 'mode', value: 'advanced' },
    { label: 'Intermediate', endpoint: 'complexity-tiers', field: 'tier', value: 'intermediate' },
  ]) {
    test(`persists ${field} when navigating away before its debounce expires`, async ({ page }) => {
      const writes: Record<string, unknown>[] = [];
      for (const preferenceEndpoint of ['ui-preferences', 'complexity-tiers']) {
        await page.route(`**/api/v1/${preferenceEndpoint}*`, async (route) => {
          const request = route.request();
          const body = request.method() === 'PATCH' ? (request.postDataJSON() as Record<string, unknown>) : {};
          const sectionKey = body.section_key ?? new URL(request.url()).searchParams.get('section_key');
          if (preferenceEndpoint === endpoint && request.method() === 'PATCH' && sectionKey === CONDITIONS_KEY) {
            writes.push(body);
          }
          await route.fulfill({
            json: {
              section_key: sectionKey,
              mode: body.mode ?? 'basic',
              tier: body.tier ?? 'beginner',
              interaction_count: 0,
              advanced_toggle_count: 0,
              last_suggested_tier: null,
              suggestion_dismissed_at: null,
              updated_at: null,
              persisted: true,
            },
          });
        });
      }
      await page.goto(`/custom-formats/${sourceId}`);
      const formatLink = page
        .getByRole('link', { name: CUSTOM_FORMAT, exact: true })
        .and(page.locator(`a[href^="/custom-formats/${sourceId}/"]`));
      await expect(formatLink).toBeVisible();
      const hydrated = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === `/api/v1/${endpoint}` &&
          url.searchParams.get('section_key') === CONDITIONS_KEY
        );
      });
      await page.goto(`${await formatLink.getAttribute('href')}/general`);
      await (await hydrated).finished();
      const toggle =
        endpoint === 'ui-preferences'
          ? page.locator(`button[aria-controls="${CONDITIONS_KEY}-panel"]`)
          : page.getByRole('button', { name: label, exact: true });
      await expect(toggle).toBeVisible();

      await page.clock.install();
      await page.clock.pauseAt(Date.now() + 5_000);
      try {
        await toggle.evaluate((button: HTMLButtonElement) => button.click());
        await expect(toggle).toHaveAttribute(endpoint === 'ui-preferences' ? 'aria-expanded' : 'aria-pressed', 'true');
        await page.getByRole('link', { name: 'Home', exact: true }).evaluate((link: HTMLAnchorElement) => link.click());
        // Let SvelteKit start the navigation without reaching the 300 ms preference debounce.
        await page.clock.runFor(150);
        await expect(page).toHaveURL('/');
        await expect.poll(() => writes).toEqual([expect.objectContaining({ [field]: value })]);
      } finally {
        await page.clock.resume();
      }
    });
  }
});
