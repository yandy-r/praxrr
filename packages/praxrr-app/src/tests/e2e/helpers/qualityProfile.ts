import type { Page } from '@playwright/test';
import { fillMarkdownInput } from './markdown';

/** Create a quality profile through the UI and wait for its scoring page to load. */
export async function createQualityProfile(
  page: Page,
  databaseId: number,
  name: string,
  description: string
): Promise<void> {
  await page.goto(`/quality-profiles/${databaseId}/new`);
  await page.waitForLoadState('networkidle');
  await page.locator('input[name="name"]').fill(name);
  await fillMarkdownInput(page, 'description', description);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.waitForURL(new RegExp(`/quality-profiles/${databaseId}/\\d+/scoring`), {
    timeout: 15_000,
  });
  await page.waitForLoadState('networkidle');
}

/** Read the quality names shown on the profile's qualities page, in display order. */
export async function getQualityOrder(page: Page): Promise<string[]> {
  const rows = page.locator('div.space-y-4 > div[role="button"]');
  const count = await rows.count();
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const name = (await rows.nth(i).locator('div.font-medium').first().innerText()).trim();
    names.push(name);
  }
  return names;
}
