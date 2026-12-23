import process from 'node:process';
import { launchPreview, isolatedPage } from './preview-context.mjs';

// The server validates the declarative contract. No project code, selectors
// or operations are evaluated by the operator's authenticated browser.
let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
const { html, journeys } = JSON.parse(raw);
const browser = await launchPreview();
async function check(journey) {
  const { id, manual, steps } = journey;
  if (manual)
    return {
      id,
      kind: 'manual',
      expected: manual.expected,
      observed: 'Awaiting owner test',
      passed: null,
    };
  const expected = steps
    .filter((s) => s.action === 'expect')
    .map((s) => s.label + ' = ' + s.value)
    .join(' · ');
  const observations = [];
  let passed = !!expected,
    active;
  const { page, context, frame } = await isolatedPage(browser, html, {
    width: 1280,
    height: 800,
  });
  try {
    page.setDefaultTimeout(2000);
    for (const step of steps) {
      active = step;
      const target =
        step.action === 'click'
          ? frame.getByRole('button', { name: step.label, exact: true })
          : frame.getByLabel(step.label, { exact: true });
      await target.waitFor({ state: 'visible' });
      if (step.action === 'click') await target.click();
      else if (step.action === 'fill') await target.fill(step.value);
      else if (step.action === 'expect') {
        const text = (await target.innerText()).trim();
        const visible = await target.evaluate((el) => {
          const style = getComputedStyle(el);
          return (
            style.visibility === 'visible' &&
            style.display !== 'none' &&
            el.getBoundingClientRect().width > 0 &&
            el.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            })
          );
        });
        observations.push(
          step.label + ' = ' + (visible ? text.slice(0, 240) : 'hidden'),
        );
        if (!visible || text !== step.value) passed = false;
      } else throw new Error('Unsupported operation');
    }
  } catch {
    passed = false;
    observations.push(
      'Could not ' +
        active.action +
        ' “' +
        active.label +
        '”. Check visibility and unique labels.',
    );
  } finally {
    await context.close();
  }
  return {
    id,
    kind: 'automatic',
    expected,
    observed: observations.join(' · '),
    passed,
  };
}
try {
  const checks = [];
  for (const journey of journeys) checks.push(await check(journey));
  process.stdout.write(JSON.stringify(checks));
} finally {
  await browser.close();
}
