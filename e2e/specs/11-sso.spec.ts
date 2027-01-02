import { expect, test, type Page } from '@playwright/test';
import { signUpViaApi } from '../lib/auth';
import { createTestUser, type TestUser } from '../lib/data';
import { createTestServer } from '../lib/servers';
import { AuthPage } from '../pages/auth.page';
import { ChatPage } from '../pages/chat.page';
import { NavigationPage } from '../pages/navigation.page';

test('user can log in through SSO and return to the same account', async ({
  page,
}) => {
  const user = createTestUser('sso');
  const navigation = new NavigationPage(page);

  await page.goto('/auth/login');
  const firstLogin = await logInWithSso(page, user);
  await new AuthPage(page).chooseUsername(user.name);
  await new AuthPage(page).expectSignedUp();
  await navigation.expectSignedInUser(user);
  await navigation.expectAccessTokenPersisted();

  await navigation.logOut();
  await page.getByRole('link', { name: 'Log in', exact: true }).first().click();
  const secondLogin = await logInWithSso(page, user);
  await navigation.expectSignedInUser(user);
  expect(secondLogin.user.id).toBe(firstLogin.user.id);
});

test('new user can sign up through SSO without an invite', async ({ page }) => {
  const user = createTestUser('sso-new');

  await page.goto('/');
  await new AuthPage(page).followSignupLink();
  await expect(page).toHaveURL('/auth/signup');
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await logInWithSso(page, user);
  const chosenName = createTestUser('chosen').name;
  await new AuthPage(page).chooseUsername(user.name, chosenName);

  await new AuthPage(page).expectSignedUp();
  await new NavigationPage(page).expectSignedInUser({
    ...user,
    name: chosenName,
  });
});

test('new user can sign up through SSO and join the invited server', async ({
  page,
  request,
}) => {
  const { slug, inviteToken } = await createTestServer(request, 'sso-new');

  await page.goto(`/i/${inviteToken}`);
  await page
    .getByRole('link', { name: 'Accept invite', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(`/auth/signup/${inviteToken}`);
  const user = createTestUser('sso-invite');
  await logInWithSso(page, user);
  await new AuthPage(page).chooseUsername(user.name);

  await joinInvitedServer(page, slug, inviteToken);
});

test('existing user can log in through SSO and join the invited server', async ({
  page,
  request,
}) => {
  const user = createTestUser('sso-member');
  await page.goto('/auth/login');
  await logInWithSso(page, user);
  await new AuthPage(page).chooseUsername(user.name);
  await new AuthPage(page).expectSignedUp();
  await new NavigationPage(page).logOut();
  const { slug, inviteToken } = await createTestServer(request, 'sso-member');

  await page.goto(`/i/${inviteToken}`);
  await page.getByRole('link', { name: 'Log in', exact: true }).click();
  await logInWithSso(page, user);

  await joinInvitedServer(page, slug, inviteToken);
});

test('password account can still log in, but SSO refuses its email', async ({
  page,
  request,
}) => {
  const user = createTestUser('sso-taken');
  await signUpViaApi(request, user);

  await page.goto('/auth/login');
  await logInWithSso(page, user);

  await expect(
    page.getByText('An account with that email already exists.'),
  ).toBeVisible();
  await expect(page).toHaveURL('/auth/login');

  await new AuthPage(page).logIn(user);
  await new NavigationPage(page).expectSignedInUser(user);
});

test('a callback without a login in progress returns to the login page', async ({
  page,
}) => {
  await page.goto('/auth/sso/callback?code=unknown&state=unknown');

  await expect(page).toHaveURL('/auth/login');
  await expect(page.getByText('Login failed. Try again.')).toBeVisible();
});

const logInWithSso = async (page: Page, user: TestUser) => {
  await page.getByRole('button', { name: 'Continue with SSO' }).click();
  await page.locator('input[name="username"]').fill(user.name);
  await page
    .locator('textarea[name="claims"]')
    .fill(JSON.stringify({ email: user.email, preferred_username: user.name }));

  const response = page.waitForResponse('**/api/auth/sso/complete');
  await page.getByRole('button', { name: 'Sign-in' }).click();
  return (await response).json();
};

const joinInvitedServer = async (
  page: Page,
  slug: string,
  inviteToken: string,
) => {
  await expect(page).toHaveURL(`/i/${inviteToken}/join`);
  await page.getByRole('button', { name: 'Accept Invite' }).click();
  await expect(page).toHaveURL(new RegExp(`/s/${slug}/c/[^/]+/?$`));
  await new ChatPage(page).expectChannel('general');
  await expect
    .poll(() =>
      page.evaluate(() => window.localStorage.getItem('invite-token')),
    )
    .toBeNull();
};
