import { expect, test } from '@playwright/test';
import { createAuthenticatedUser } from '../../lib/auth';
import { createTestUser } from '../../lib/data';
import { openControlledApp } from '../../lib/pwa';
import { createTestServer } from '../../lib/servers';

test('a changed push key requires explicit resubscription on the same device', async ({
  page,
  context,
  request,
}) => {
  const server = await createTestServer(request, 'rotation');
  await createAuthenticatedUser(
    request,
    context,
    createTestUser('rotation'),
    server.inviteToken,
  );
  await context.grantPermissions(['notifications']);
  await page.addInitScript(() => {
    const current = () => {
      const key = localStorage.getItem('test-push-key');
      if (!key) return null;
      const endpoint = 'https://fcm.googleapis.com/test/' + key;
      return {
        endpoint,
        options: {
          applicationServerKey: Uint8Array.from(atob(key), (c) =>
            c.charCodeAt(0),
          ).buffer,
        },
        toJSON: () => ({ endpoint, keys: { p256dh: 'test', auth: 'test' } }),
        unsubscribe: async () => {
          localStorage.removeItem('test-push-key');
          return true;
        },
      };
    };
    Object.defineProperties(PushManager.prototype, {
      getSubscription: { value: async () => current() },
      subscribe: {
        value: async ({
          applicationServerKey,
        }: {
          applicationServerKey: Uint8Array;
        }) => {
          if (current()) throw new Error('Subscription already exists');
          localStorage.setItem(
            'test-push-key',
            btoa(String.fromCharCode(...applicationServerKey)),
          );
          return current();
        },
      },
    });
  });
  let key = 'AQID';
  const devices = new Set<string>();
  await page.route('**/api/push/public-key', (route) =>
    route.fulfill({ json: { publicKey: key } }),
  );
  await page.route('**/api/push/subscriptions/status', (route) =>
    route.fulfill({
      json: {
        subscribed: devices.has(route.request().postDataJSON().endpoint),
      },
    }),
  );
  await page.route('**/api/push/subscriptions', (route) => {
    const { endpoint } = route.request().postDataJSON();
    if (route.request().method() === 'DELETE') devices.delete(endpoint);
    else devices.add(endpoint);
    return route.fulfill({ status: 204 });
  });
  await openControlledApp(page, '/users/settings');
  const toggle = page.getByRole('switch', {
    name: 'Push notifications',
    exact: true,
  });
  const save = page
    .locator('form')
    .filter({ has: toggle })
    .getByRole('button', { name: 'Save', exact: true });
  const enable = async () => {
    await toggle.click();
    await save.click();
    await expect(save).toBeDisabled();
    await expect
      .poll(() => [...devices])
      .toEqual(['https://fcm.googleapis.com/test/' + key]);
    await expect(toggle).toBeEnabled();
    await expect(toggle).toBeChecked();
  };
  await expect(toggle).not.toBeChecked();
  await enable();
  key = 'BAUG';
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
