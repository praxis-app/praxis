import { expect, test } from '@playwright/test';
import { openPushSettings } from '../../lib/push';

test('a changed push key requires explicit resubscription on the same device', async ({
  page,
  context,
  request,
}) => {
  const { toggle, enable, devices, rotateKey } = await openPushSettings({
    page,
    context,
    request,
  });
  await enable();
  rotateKey('BAUG');
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  await expect(toggle).not.toBeChecked();
  await expect(
    page.getByText(/turn push notifications back on/i),
  ).toBeVisible();
  expect([...devices]).toEqual(['https://fcm.googleapis.com/test/AQID']);
  await page.reload();
  await expect(
    page.getByText(/turn push notifications back on/i),
  ).toBeVisible();
  await enable();
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(page.getByText(/turn push notifications back on/i)).toHaveCount(
    0,
  );
});
