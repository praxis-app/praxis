import { expect, type Page } from '@playwright/test';

export const openControlledApp = async (page: Page, path: string) => {
  await page.goto(path);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);

  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await navigator.serviceWorker.getRegistration())?.active?.state,
      ),
    )
    .toBe('activated');

  const isControlled = () =>
    page.evaluate(() => !!navigator.serviceWorker.controller);

  if (!(await isControlled())) {
    await page.reload();
  }
  await expect.poll(isControlled).toBe(true);
};
