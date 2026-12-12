import { expect, test, type Page } from '@playwright/test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { openControlledApp } from '../../lib/pwa';

const installUpdate = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const outcome = new Promise<string>((resolve) => {
      registration.addEventListener(
        'updatefound',
        () => {
          const worker = registration.installing!;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' || worker.state === 'redundant') {
              resolve(worker.state);
            }
          });
        },
        { once: true },
      );
    });
    await registration.update();
    return outcome;
  });

test('a failed precache does not hide the next update in open tabs', async ({
  page,
  context,
  request,
}) => {
  let version = 'A';
  const server = createServer(async (req, res) => {
    const path = req.url!;
    if (version === 'B' && path.startsWith('/index.html')) {
      res.writeHead(404).end();
      return;
    }
    const response = await request.get(path);
    res.writeHead(response.status(), {
      'Content-Type':
        response.headers()['content-type'] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    if (path === '/sw.js') {
      const worker = await response.text();
      res.end(
        worker.replace(
          /"revision":"[^"]+","url":"index.html"/,
          '"revision":"' + version + '","url":"index.html"',
        ),
      );
    } else if (path.startsWith('/index.html')) {
      res.end(
        (await response.text()).replace(
          '<html',
          '<html data-build="' + version + '"',
        ),
      );
    } else {
      res.end(await response.body());
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing test port');
    const url = 'http://127.0.0.1:' + address.port + '/about';
    const tabs = [page, await context.newPage()];
    for (const tab of tabs) {
      await openControlledApp(tab, url);
      await expect(tab.locator('html')).toHaveAttribute('data-build', 'A');
      await tab.evaluate(async () => {
        await navigator.serviceWorker.ready;
        const now = performance.now.bind(performance);
        performance.now = () => now() + 61000;
      });
    }
    version = 'B';
    expect(await installUpdate(page)).toBe('redundant');
    version = 'C';
    expect(await installUpdate(page)).toBe('installed');
    for (const tab of tabs) {
      await expect(
        tab.getByText('Update available', { exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Update', exact: true }).click();
    for (const tab of tabs) {
      await expect(tab.locator('html')).toHaveAttribute('data-build', 'C');
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
