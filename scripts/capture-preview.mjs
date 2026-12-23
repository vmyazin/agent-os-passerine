// Only return pixels and a small set of visible control labels. Delivery
// scripts never execute in the control plane's authenticated browser.
import { launchPreview, isolatedPage } from './preview-context.mjs';
let request = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) request += chunk;
const { html, viewport, actions } = JSON.parse(request);
const browser = await launchPreview();
try {
  const output = {};
  for (const [name, size] of Object.entries({
    desktop: { width: 1280, height: 800 },
    mobile: { width: 390, height: 844 },
  })) {
    if (viewport && viewport !== name) continue;
    const { context, page, frame } = await isolatedPage(browser, html, size);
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
