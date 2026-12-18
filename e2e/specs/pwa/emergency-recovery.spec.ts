import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, request as forward } from 'node:http';
import { createAuthenticatedUser } from '../../lib/auth';
import { startCallFromTopNav } from '../../lib/calls';
import { createTestUser } from '../../lib/data';
import { openControlledApp } from '../../lib/pwa';
import { createTestServer } from '../../lib/servers';

test('emergency recovery preserves calls, push and unrelated caches through restoration', async ({
  page,
  context,
  request,
  baseURL,
}, testInfo) => {
  test.setTimeout(90000);
  const outDir = testInfo.outputPath('recovery');
  execFileSync(
    'node_modules/.bin/vite',
    ['build', '--mode', 'recovery', '--outDir', outDir],
    { stdio: 'pipe' },
  );
  const worker = readFileSync(testInfo.outputPath('recovery', 'sw.js'));
  let recovery = false;
  const server = createServer((req, res) => {
    if (recovery && req.url === '/sw.js') {
      res
        .writeHead(200, {
          'Content-Type': 'text/javascript',
          'Cache-Control': 'no-cache',
        })
        .end(worker);
      return;
    }
    const upstream = forward(
      new URL(req.url!, baseURL),
      { method: req.method, headers: req.headers },
      (response) => {
        res.writeHead(response.statusCode!, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing test port');
    const origin = 'http://127.0.0.1:' + address.port;
    const channel = await createTestServer(request, 'emergency');
    await createAuthenticatedUser(
      request,
      context,
      createTestUser('emergency'),
      channel.inviteToken,
    );
    await openControlledApp(
      page,
      origin + '/s/' + channel.slug + '/c/' + channel.generalChannelId,
    );
    const unrelated = 'other-precache-' + origin + '/';
    await page.evaluate(async (name) => {
      await caches.open(name);
      const registration = await navigator.serviceWorker.ready;
      const subscription = { endpoint: 'test-device' };
      Object.defineProperty(registration.pushManager, 'getSubscription', {
        value: async () => subscription,
      });
    }, unrelated);
    await startCallFromTopNav(page);
    const leave = page.getByRole('button', { name: 'Leave call' });
    await expect(leave).toBeVisible();
    const before = await page.evaluate(() => performance.timeOrigin);
    recovery = true;
    const update = () =>
      page.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      });
    const replacement = context.waitForEvent('serviceworker');
    await update();
    const activeWorker = await replacement;
    const cacheNames = () => page.evaluate(() => caches.keys());
    await expect.poll(cacheNames).toEqual([unrelated]);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
    await expect(leave).toBeVisible();
    expect(
      await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return (await registration?.pushManager.getSubscription())?.endpoint;
      }),
    ).toBe('test-device');
    const title = await activeWorker.evaluate(async () => {
      const { registration } = globalThis as unknown as {
        registration: ServiceWorkerRegistration;
      };
      let shown: string | undefined;
      const show = registration.showNotification;
      registration.showNotification = async (value) => {
        shown = value;
      };
      try {
        let completion: Promise<unknown> | undefined;
        dispatchEvent(
          Object.assign(new Event('push'), {
            data: { json: () => ({ title: 'Recovery push' }) },
            waitUntil(promise: Promise<unknown>) {
              completion = promise;
            },
          }),
        );
        await completion;
        return shown;
      } finally {
        registration.showNotification = show;
      }
    });
    expect(title).toBe('Recovery push');
    await leave.click();
    await page.waitForFunction(
      (previous) => performance.timeOrigin !== previous,
      before,
    );
    expect((await page.goto(origin + '/about'))?.fromServiceWorker()).toBe(
      false,
    );
    expect(
      await page.evaluate(() => !!navigator.serviceWorker.controller),
    ).toBe(true);
    recovery = false;
    await update();
    await page.getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(cacheNames).toHaveLength(2);
    expect(await cacheNames()).toContain(unrelated);
    await expect
      .poll(async () => (await page.reload())?.fromServiceWorker())
      .toBe(true);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
