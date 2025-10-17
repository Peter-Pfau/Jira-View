import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sampleBackupPath = path.resolve(__dirname, '../sample-data/backup-jira-sample.xml');
const invalidBackupPath = path.resolve(__dirname, '../sample-data/backup-jira-invalid.xml');

test.describe('Jira Backup Dashboard', () => {
  test.beforeEach(async ({ request }) => {
    const response = await request.post('/api/__reset');
    expect(response.ok()).toBeTruthy();
  });

  test('imports backup, updates metrics, and surfaces search results', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: /Explore Jira backups/i })).toBeVisible();

    await page.getByRole('button', { name: /Import Backup/i }).click();

    const fileInput = page.locator('input#fileInput');
    await fileInput.setInputFiles(sampleBackupPath);

    const importResponsePromise = page.waitForResponse(response => {
      return response.url().includes('/api/import') && response.request().method() === 'POST' && response.status() === 202;
    });

    await page.getByRole('button', { name: /Start Import/i }).click();
    await importResponsePromise;

    await page.waitForFunction(() => {
      const issuesNode = document.querySelector('[data-metric="issues"]');
      return issuesNode && issuesNode.textContent && issuesNode.textContent.trim() === '2';
    }, null, { timeout: 30_000 });

    await expect(page.locator('[data-metric="issues"]')).toHaveText('2');
    await expect(page.locator('[data-metric="projects"]')).toHaveText('1');
    await expect(page.locator('[data-metric="users"]')).toHaveText('3');
    await expect(page.locator('[data-metric="customFields"]')).toHaveText('2');

    await page.fill('#searchInput', 'design');
    await page.click('#searchButton');

    const firstResult = page.locator('.search-result-item').first();
    await expect(firstResult).toContainText('MODERN-1');
    await expect(firstResult).toContainText('In Progress');
  });
});

test('surfaces failure toast and keeps dashboard in idle state for malformed backups', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: /Import Backup/i }).click();

  const fileInput = page.locator('input#fileInput');
  await fileInput.setInputFiles(invalidBackupPath);

  const metricLocator = page.locator('[data-metric]');
  const beforeValues = (await metricLocator.allTextContents()).map(text => text.trim());
  const beforeResults = (await page.locator('#searchResults').innerText()).trim();

  const importResponsePromise = page.waitForResponse(response => {
    return response.url().includes('/api/import') && response.request().method() === 'POST';
  });

  await page.getByRole('button', { name: /Start Import/i }).click();
  await importResponsePromise;

  const errorToast = page.locator('.toast.error').first();
  await expect(errorToast).toContainText(/Import failed/i);

  for (let index = 0; index < beforeValues.length; index += 1) {
    await expect(metricLocator.nth(index)).toHaveText(beforeValues[index] || '—');
  }

  await expect(page.locator('#searchResults')).toHaveText(beforeResults);
});
