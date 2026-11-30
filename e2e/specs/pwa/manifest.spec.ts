import { expect, test, type APIRequestContext } from '@playwright/test';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

const PNG_SIGNATURE = '89504e470d0a1a0a';

const fetchPngSize = async (request: APIRequestContext, url: string) => {
  const response = await request.get(url);
  expect(response.ok(), url).toBe(true);
  expect(response.headers()['content-type']).toBe('image/png');

  const body = await response.body();
  expect(body.subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE);
  return `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
};

test('manifest and icons are valid for installation', async ({
  page,
  request,
}) => {
  await page.goto('/about');

  const manifestHref = await page
    .locator('link[rel="manifest"]')
    .getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const manifestUrl = new URL(manifestHref!, page.url()).href;

  const manifestResponse = await request.get(manifestUrl);
  expect(manifestResponse.ok()).toBe(true);
  expect(manifestResponse.headers()['content-type']).toContain(
    'application/manifest+json',
  );

  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    id: '/',
    name: 'Praxis',
    short_name: 'Praxis',
    start_url: '/',
    scope: '/',
    display: 'standalone',
  });

  const icons: ManifestIcon[] = manifest.icons;
  expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual(
    expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']),
  );
  for (const icon of icons) {
    const iconUrl = new URL(icon.src, manifestUrl).href;
    expect(await fetchPngSize(request, iconUrl)).toBe(icon.sizes);
  }

  const appleIconHref = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute('href');
  expect(appleIconHref).toBeTruthy();
  const appleIconUrl = new URL(appleIconHref!, page.url()).href;
  expect(await fetchPngSize(request, appleIconUrl)).toBe('180x180');
});
