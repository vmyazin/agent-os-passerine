// Only return pixels and a small set of visible control labels. Delivery
// scripts never execute in the control plane's authenticated browser.
import { chromium } from '@playwright/test';
let request = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) request += chunk;
const { html, viewport, actions } = JSON.parse(request);
const browser = await chromium.launch({
  chromiumSandbox: true,
  args: ['--disable-background-networking', '--disable-webrtc'],
});
try {
  const output = {};
  for (const [name, size] of Object.entries({
    desktop: { width: 1280, height: 800 },
    mobile: { width: 390, height: 844 },
  })) {
    if (viewport && viewport !== name) continue;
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
    for (const action of actions) {
      if (action.key) await page.keyboard.press(action.key);
      else if (action.text) await page.keyboard.insertText(action.text);
      else if (action.scroll) {
        await page.mouse.move(size.width / 2, size.height / 2);
        await page.mouse.wheel(0, action.scroll);
      } else
        await page.mouse.click(action.x * size.width, action.y * size.height);
    }
    await page.waitForTimeout(150);
    output[name] = (
      await page.screenshot({
        type: 'jpeg',
        quality: 83,
        animations: 'disabled',
        timeout: 3000,
      })
    ).toString('base64');
    if (viewport)
      output.labels = await frame
        .locator('body')
        .innerText({ timeout: 2000 })
        .then((text) => text.slice(0, 500));
    await context.close();
  }
  process.stdout.write(JSON.stringify(output));
} finally {
  await browser.close();
}
