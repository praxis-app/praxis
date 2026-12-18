import { expect, test, type Worker } from '@playwright/test';
import { authorizationHeaders, createAuthenticatedUser } from '../../lib/auth';
import { createTestUser } from '../../lib/data';
import { createMessages } from '../../lib/messages';
import { openControlledApp } from '../../lib/pwa';
import { createTestServer } from '../../lib/servers';

const clickNotification = (worker: Worker, path: string) =>
  worker.evaluate(async (target) => {
    const { clients } = globalThis as unknown as {
      clients: { openWindow(url: string): Promise<unknown> };
    };
    let openedUrl: string | undefined;
    const openWindow = clients.openWindow;
    clients.openWindow = async (url) => {
      openedUrl = url;
      return null;
    };
    try {
      let completion: Promise<unknown> | undefined;
      const event = Object.assign(new Event('notificationclick'), {
        notification: { data: { path: target }, close() {} },
        waitUntil(promise: Promise<unknown>) {
          completion = promise;
        },
      });
      dispatchEvent(event);
      await completion;
      return openedUrl;
    } finally {
      clients.openWindow = openWindow;
    }
  }, path);

test('decision notifications focus older proposals in existing and new windows', async ({
  page,
  context,
  request,
}) => {
  const server = await createTestServer(request, 'decision-push');
  const user = await createAuthenticatedUser(
    request,
    context,
    createTestUser('decision-push'),
    server.inviteToken,
  );
  const channelId = server.generalChannelId;
  const body = 'Older proposal from a notification';
  const response = await request.post(
    '/api/servers/' + server.id + '/channels/' + channelId + '/polls',
    {
      headers: authorizationHeaders(user),
      data: { body, pollType: 'proposal', action: { actionType: 'general' } },
    },
  );
  await expect(response).toBeOK();
  const { poll } = await response.json();
  await createMessages({
    request,
    user,
    serverId: server.id,
    channelId,
    bodies: Array.from({ length: 30 }, (_, i) => 'Later message ' + i),
  });
  const channel = '/s/' + server.slug + '/c/' + channelId;
  const path = channel + '?poll=' + poll.id;
  await openControlledApp(page, channel);
  const feed = page.getByTestId('feed');
  await expect(feed.getByText('Later message 29')).toBeVisible();
  await expect(feed.getByText(body)).toHaveCount(0);
  const [worker] = context.serviceWorkers();
  expect(await clickNotification(worker, path)).toBeUndefined();
  await expect(feed.getByText(body)).toBeInViewport();
  const destination = new URL(path, page.url()).href;
  await page.close();
  const url = await clickNotification(worker, path);
  expect(url).toBe(destination);
  const opened = await context.newPage();
  await opened.goto(url!);
  await expect(opened.getByTestId('feed').getByText(body)).toBeInViewport();
});
