import { expect, test } from '@playwright/test';
import { openPushSettings } from '../../lib/push';

test('a rejected push save stays off on return and can be retried', async ({
  page,
  context,
  request,
}) => {
  const { toggle, save, enable, devices } = await openPushSettings({
    page,
    context,
    request,
  });
  const message =
    'Push subscription limit reached. Disable notifications on another device first.';
  await page.route(
    '**/api/push/subscriptions',
    (route) => {
      expect(route.request().method()).toBe('POST');
      return route.fulfill({ status: 409, json: { message } });
    },
    { times: 1 },
  );
  await toggle.click();
  await save.click();
  await expect(page.getByText(message)).toBeVisible();
  expect(devices.size).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('test-push-key'))).toBe(
    'AQID',
  );

  const status = page.waitForResponse('**/api/push/subscriptions/status');
  await page.reload();
  expect(await (await status).json()).toEqual({ subscribed: false });
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();

  await enable();
  await page.reload();
  await expect(toggle).toBeChecked();
});
