import { expect, test } from '@playwright/test';
import { createAuthenticatedUser } from '../../lib/auth';
import { createTestUser } from '../../lib/data';
import { openControlledApp } from '../../lib/pwa';
import { createTestServer } from '../../lib/servers';

test('chat clears portrait and landscape safe areas once', async ({
  context,
  page,
  request,
}) => {
  const server = await createTestServer(request, 'safe-area');
  await createAuthenticatedUser(
    request,
    context,
    createTestUser('safe-area'),
    server.inviteToken,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await openControlledApp(
    page,
    `/s/${server.slug}/c/${server.generalChannelId}`,
  );
  const input = page.getByPlaceholder('Send a message...');
  await expect(input).toBeVisible();
  const inputBottom = () =>
    input.evaluate((el) => el.getBoundingClientRect().bottom);
  const initialBottom = await inputBottom();
  const style = await page.addStyleTag({
    content: ':root { --safe-top: 47px; --safe-bottom: 34px; }',
  });
  await expect.poll(inputBottom).toBe(initialBottom - 34);
  const feed = page.getByTestId('feed');
  expect(
    await feed.evaluate((el) => el.getBoundingClientRect().top),
  ).toBeGreaterThanOrEqual(47);

  await page.setViewportSize({ width: 844, height: 390 });
  await style.evaluate((el) => {
    el.textContent =
      ':root { --safe-left: 47px; --safe-right: 47px; --safe-bottom: 21px; }';
  });
  await expect
    .poll(() =>
      feed.evaluate((el) => {
        const { left, right } = el.getBoundingClientRect();
        return left >= 47 && right <= innerWidth - 47;
      }),
    )
    .toBe(true);
  expect(await inputBottom()).toBeLessThanOrEqual(390 - 21);
});
