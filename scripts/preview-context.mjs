import { chromium } from '@playwright/test';
export function launchPreview() {
  return chromium.launch({
    chromiumSandbox: true,
    args: ['--disable-background-networking', '--disable-webrtc'],
  });
}
export async function isolatedPage(browser, html, size) {
  const context = await browser.newContext({
    viewport: size,
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
  });
  await context.route('**/*', (route) => route.abort());
  const page = await context.newPage();
  await page.setContent(
    '<style>body{margin:0}iframe{border:0;width:100%;height:100%;display:block}</style><iframe sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>',
  );
  const content =
    "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'\">" +
    html;
  await page.locator('iframe').evaluate(
    (frame, src) =>
      new Promise((resolve) => {
        frame.onload = () => resolve();
        frame.srcdoc = src;
      }),
    content,
  );
  const frame = page.frameLocator('iframe');

  return { page, context, frame };
}
