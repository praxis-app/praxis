import { expect, test } from '@playwright/test';
import {
  authorizationHeaders,
  getOrCreateInstanceAdmin,
  signUpViaApi,
} from '../../lib/auth';
import { ACCESS_TOKEN_KEY, createTestUser } from '../../lib/data';
import { assertUuid, runDatabaseCommand } from '../../lib/db';
import { openControlledApp } from '../../lib/pwa';
import { createTestServer } from '../../lib/servers';
import { AuthPage } from '../../pages/auth.page';
import { NavigationPage } from '../../pages/navigation.page';

test('direct login retires the previous subscription across tabs', async ({
  page,
  context,
  request,
}) => {
  const previous = await getOrCreateInstanceAdmin(request);
  const server = await createTestServer(request, 'switch');
  const next = await signUpViaApi(
    request,
    createTestUser('switch'),
    server.inviteToken,
  );
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/account-switch',
    keys: {
      p256dh:
        'BLn9b-VR0ca83knDNZ32dCHGyjJp-1riX9ZTN40MqV8K_LpQmLqxC_DoHvqvFXO_nGdAB4W9dogZb_sM-uV4JbY',
      auth: '_ordMnz7uTCmrpBTeUV4Bw',
    },
  };
  const path = '/api/push/subscriptions';
  const created = await request.post(path, {
    headers: authorizationHeaders(previous),
    data: subscription,
  });
  expect(created.status()).toBe(503);
  assertUuid(previous.userId);
  runDatabaseCommand(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, updated_at)
     VALUES (gen_random_uuid(), '${previous.userId}', '${subscription.endpoint}', '${subscription.keys.p256dh}', '${subscription.keys.auth}', now(), now())`,
  );

  const existing = await request.post(path + '/status', {
    headers: authorizationHeaders(previous),
    data: subscription,
  });
  expect(await existing.json()).toEqual({ subscribed: true });

  await openControlledApp(page, '/about');
  await page.evaluate(
    ([key, token]) => localStorage.setItem(key, token),
    [ACCESS_TOKEN_KEY, previous.accessToken],
  );
  await page.goto('/auth/login');
  const other = await context.newPage();
  await other.goto('/s/' + server.slug + '/c/' + server.generalChannelId);
  await new NavigationPage(other).expectSignedInUser(previous.user);
  await page.evaluate((data) => {
    Object.defineProperty(PushManager.prototype, 'getSubscription', {
      value: async () => ({
        endpoint: data.endpoint,
        toJSON: () => data,
        unsubscribe: async () => {
          sessionStorage.setItem('retired', 'true');
          return true;
        },
      }),
    });
  }, subscription);

  await new AuthPage(page).logIn(next.user);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('retired')))
    .toBe('true');
  for (const tab of [other, page]) {
    await new NavigationPage(tab).expectSignedInUser(next.user);
  }
  for (const user of [previous, next]) {
    const status = await request.post(path + '/status', {
      headers: authorizationHeaders(user),
      data: subscription,
    });
    expect(await status.json()).toEqual({ subscribed: false });
  }
});
