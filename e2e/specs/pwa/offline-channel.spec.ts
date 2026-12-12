import { expect, test } from '@playwright/test';
import { createAuthenticatedUser } from '../../lib/auth';
import {
  ACCESS_TOKEN_KEY,
  createTestMessage,
  createTestUser,
} from '../../lib/data';
import { createMessages } from '../../lib/messages';
import { openControlledApp } from '../../lib/pwa';
import { createTestServer } from '../../lib/servers';
import { ChatPage } from '../../pages/chat.page';

test('channel shell loads offline without caching messages and recovers online', async ({
  context,
  page,
  request,
}) => {
  const server = await createTestServer(request, 'pwa-channel');
  const user = await createAuthenticatedUser(
    request,
    context,
    createTestUser('pwa-channel'),
    server.inviteToken,
  );
  const message = createTestMessage('pwa-channel', user.user.suffix);
  await createMessages({
    request,
    user,
    serverId: server.id,
    channelId: server.generalChannelId,
    bodies: [message],
  });
  const channelPath = `/s/${server.slug}/c/${server.generalChannelId}`;
  const chat = new ChatPage(page);

  await openControlledApp(page, channelPath);
  await chat.expectMessage(message, user.user.name);

  const cachedUrls = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const requests = await (await caches.open(name)).keys();
      urls.push(...requests.map((request) => new URL(request.url).pathname));
    }
    return urls;
  });
  expect(cachedUrls).toContain('/index.html');
  expect(cachedUrls.filter((url) => url.startsWith('/api'))).toEqual([]);

  const apiResponse = await page.goto('/api/health');
  expect(apiResponse?.fromServiceWorker()).toBe(false);
  expect(apiResponse?.headers()['content-type']).toContain('application/json');

  await page.goto(channelPath);
  await chat.expectMessage(message, user.user.name);
  const composer = page.getByPlaceholder('Send a message...');
  await composer.fill('Draft for this channel');
  await page.evaluate(() => {
    localStorage.setItem('message-draft-undefined-undefined', 'Unscoped draft');
  });
  await context.setOffline(true);
  try {
    const offlineResponse = await page.reload();
    expect(offlineResponse?.fromServiceWorker()).toBe(true);
    await expect(composer).toHaveValue('');
    await expect(composer).toBeDisabled();
    await expect(page.getByText(message)).toHaveCount(0);
    expect(
      await page.evaluate((key) => localStorage.getItem(key), ACCESS_TOKEN_KEY),
    ).toBe(user.accessToken);
  } finally {
    await context.setOffline(false);
  }

  await page.reload();
  await chat.expectMessage(message, user.user.name);
  await expect(composer).toHaveValue('Draft for this channel');
});
