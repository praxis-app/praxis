import { expect, test } from '@playwright/test';
import { createAuthenticatedUser } from '../../lib/auth';
import { createTestUser } from '../../lib/data';
import { createTestServer } from '../../lib/servers';

test('failed worker registration does not block saving other notification preferences', async ({
  page,
  context,
  request,
}) => {
  const server = await createTestServer(request, 'registration');
  await createAuthenticatedUser(
    request,
    context,
    createTestUser('registration'),
    server.inviteToken,
  );
  await context.grantPermissions(['notifications']);
  await page.addInitScript(() => {
    navigator.serviceWorker.register = async () => {
      throw new DOMException('Registration blocked', 'SecurityError');
    };
  });
  await page.route('**/api/push/public-key', (route) =>
    route.fulfill({ json: { publicKey: 'AQID' } }),
  );
  await page.goto('/users/settings');
  const push = page.getByRole('switch', {
    name: 'Push notifications',
    exact: true,
  });
  const messages = page.getByRole('switch', {
    name: 'New messages',
    exact: true,
  });
  const save = page
    .locator('form')
    .filter({ has: messages })
    .getByRole('button', { name: 'Save', exact: true });
  const initial = await messages.isChecked();
  await messages.click();
  await push.click();
  await save.click();
  await expect(messages).toBeDisabled();
  await expect(messages).toBeEnabled({ timeout: 10000 });
  await expect(
    page.getByText(/push notifications are unavailable/i),
  ).toBeVisible();
  await expect(push).not.toBeChecked();
  await page.reload();
  await expect(messages).toBeChecked({ checked: !initial });
});
