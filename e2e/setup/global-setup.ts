import { chromium, expect, request, type FullConfig } from '@playwright/test';
import path from 'node:path';
import { isFirstUser } from '../lib/auth';
import { INSTANCE_ADMIN_USER } from '../lib/data';
import { AuthPage } from '../pages/auth.page';
import { ChatPage } from '../pages/chat.page';
import { NavigationPage } from '../pages/navigation.page';

async function signUpFirstUserFromLanding(
  baseURL: string | undefined,
  tracePath: string,
) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ baseURL, colorScheme: 'dark' });
  await context.tracing.start({ screenshots: true, snapshots: true });

  try {
    const page = await context.newPage();
    const auth = new AuthPage(page);
    const chat = new ChatPage(page);
    const navigation = new NavigationPage(page);

    await auth.gotoLanding();
    await auth.followSignupLink();
    await auth.signUp(INSTANCE_ADMIN_USER);

    await auth.expectSignedUp();
    await chat.expectChannel('general');
    await navigation.expectSignedInUser(INSTANCE_ADMIN_USER);
    await navigation.expectAccessTokenPersisted();
    await context.tracing.stop();
  } catch (error) {
    await context.tracing.stop({ path: tracePath });
    throw error;
  } finally {
    await browser.close();
  }
}

export default async function globalSetup(config: FullConfig) {
  const { baseURL } = config.projects[0].use;
  const tracePath = path.join(
    config.projects[0].outputDir,
    'global-setup-trace.zip',
  );
  const requestContext = await request.newContext({ baseURL });

  try {
    if (!(await isFirstUser(requestContext))) {
      return;
    }

    await signUpFirstUserFromLanding(baseURL, tracePath);
    expect(await isFirstUser(requestContext)).toBe(false);
  } finally {
    await requestContext.dispose();
  }
}
