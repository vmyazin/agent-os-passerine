import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const fill = (label, value) => ({ action: 'fill', label, value });
const click = (label) => ({ action: 'click', label });
const see = (label, value) => ({ action: 'expect', label, value });
const steps = [
  fill('Client', 'Sample Studio'),
  fill('Quantity 1', '2'),
  fill('Unit price 1', '12.50'),
  fill('Quantity 2', '1'),
  fill('Unit price 2', '5.00'),
  click('Create invoice'),
  see('Client name', 'Sample Studio'),
  see('Outstanding', '30.00'),
];
const sample = 'Sample Studio, 2 × 12.50 and 1 × 5.00';
function proposal(request) {
  const tasks = request.brief.includes('unfinished');
  if (tasks) assert.match(request.html, /Send estimate/);
  if (!tasks && !request.answers.length)
    return {
      kind: 'question',
      question: {
        question: 'How should tax affect the total?',
        impact: 'Tax changes the outstanding amount.',
        options: [
          { title: 'Exclude tax', answer: 'No tax for this alpha.' },
          {
            title: 'Add a flat rate',
            answer: 'Apply one tax rate to the invoice subtotal.',
          },
          {
            title: 'Set tax per item',
            answer: 'Let me choose a tax rate for each line item.',
          },
        ],
      },
    };
  if (!tasks) assert.match(request.answers[0].answer, /no tax/i);
  const journeys = tasks
    ? [
        {
          id: 'filter',
          outcome: 'Filter without losing completed tasks',
          sample: 'Send estimate and Book room',
          manual: null,
          steps: [
            click('Unfinished'),
            see('Tasks', 'Send estimate'),
            click('Send estimate'),
            see('Tasks', 'No unfinished tasks'),
            click('All'),
            see('Tasks', 'Send estimate Book room'),
          ],
        },
      ]
    : [
        {
          id: 'create',
          outcome: 'Create an invoice and total its items',
          sample,
          manual: null,
          steps,
        },
        {
          id: 'pay',
          outcome: 'Mark an invoice paid',
          sample,
          manual: null,
          steps: [
            ...steps,
            click('Mark paid'),
            see('Status', 'Paid'),
            see('Outstanding', '0.00'),
          ],
        },
        {
          id: 'layout',
          outcome: 'Review invoice readability',
          sample,
          steps: [],
          manual: {
            procedure: 'Check the invoice form on the mobile preview.',
            expected: 'Both rows and labels fit without clipping.',
          },
        },
      ];
  const title = tasks ? 'Filter the existing list' : 'Record invoices';
  const revised = !!request.prior;
  const discovery = request.brief.includes('discovery case');
  if (revised) {
    assert.match(request.html, discovery ? /alpha-invoice/ : /alpha-paid/);
    if (discovery) {
      assert.match(request.reason, /Record a payment locally/);
      journeys[1].steps.push(see('Client name', 'Sample Studio'));
    }
  }
  const work = tasks
    ? ['filter']
    : revised
      ? [discovery ? 'paid' : 'revision']
      : [
          'invoice',
          discovery
            ? 'discovery'
            : request.brief.includes('clipped case')
              ? 'paid-clipped'
              : request.brief.includes('regression case')
                ? 'paid-regression'
                : 'paid',
        ];
  const plan = {
    version: 'alpha-v1',
    summary: title,
    assumptions: tasks
      ? ['Keep the existing session data']
      : ['One currency', 'No tax', 'Session only'],
    exclusions: tasks ? ['Sync'] : ['PDF export', 'Online payments'],
    journeys,
    milestones: [
      { id: 'delivery', title, journeyIds: journeys.map((j) => j.id) },
    ],
    tasks: work.map((id, i) => ({
      id,
      title: id === 'paid' ? 'Mark paid' : title,
      description:
        'Deliver ' + id + ' in the local app. Preserve earlier outcomes.',
      path: 'index.html',
      contains: 'alpha-' + id,
      after: i ? [work[i - 1]] : [],
      milestoneId: 'delivery',
      journeyIds:
        work.length === 1
          ? journeys.map((j) => j.id)
          : i
            ? ['pay', 'layout']
            : ['create'],
    })),
  };
  if (request.html === undefined) {
    return {
      kind: 'proposal',
      plan: {
        title,
        summary: plan.summary,
        assumptions: plan.assumptions,
        exclusions: plan.exclusions,
        tasks: plan.tasks.map(
          ({ title, description, contains, journeyIds }) => ({
            title,
            description,
            contains,
            checks: journeys
              .filter((j) => journeyIds.includes(j.id))
              .map(({ outcome, sample, manual, steps }) => {
                const last = steps.at(-1);
                return {
                  outcome,
                  sample,
                  test: manual ?? {
                    steps: steps.slice(0, -1),
                    expect: { label: last.label, value: last.value },
                  },
                };
              }),
          }),
        ),
      },
    };
  }
  return { kind: 'proposal', plan };
}
const style =
  '<meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{max-width:550px;margin:6vh auto;padding:20px;font:16px system-ui;color:#213932;background:#f5f7f4}button{background:#17644c;color:white;padding:12px;border:none;border-radius:6px}input{border:1px solid #aac6b7;padding:10px;width:100%;margin:6px 0 12px}section{display:grid;grid-template-columns:1fr 1fr;gap:12px}output{font-weight:bold}article{padding:20px;background:white;margin:14px 0;border-radius:12px}h1{font-size:26px}</style>';
function invoice() {
  const input = (label) => '<label>' + label + '<input></label>';
  return (
    style +
    '<main class="alpha-invoice"><h1>New invoice</h1>' +
    input('Client') +
    '<section>' +
    ['Quantity 1', 'Unit price 1', 'Quantity 2', 'Unit price 2']
      .map(input)
      .join('') +
    '</section><button onclick="createInvoice()">Create invoice</button><article hidden><output aria-label="Client name"></output><p>Outstanding · <output aria-label="Outstanding"></output></p><output aria-label="Status">Unpaid</output></article></main><script>const outputs=document.querySelectorAll("output");function createInvoice(){const [c,q,p,n,m]=[...document.querySelectorAll("input")].map(i=>i.value);outputs[0].textContent=c;outputs[1].textContent=(q*p+n*m).toFixed(2);document.querySelector("article").hidden=false;}</script>'
  );
}
// Prove that the committed documentation and page reached the agent, and that
// nothing outside the committed revision did.
export function repositoryBrief(files) {
  const text = Object.fromEntries(files.map((f) => [f.path, f.text]));
  assert.match(text['README.md'], /shared house/);
  assert.match(text['index.html'], /Send estimate/);
  assert.doesNotMatch(JSON.stringify(files), /uncommitted/);
  return 'A task list for a shared house. It lists tasks and marks them done.';
}
export function alphaFixture(task) {
  if (task.version === 'alpha-proposal-v1') return proposal(task);
  assert.equal(task.allowedPath, 'index.html');
  assert.equal(task.requiredTestCommand, 'node --test');
  const path = 'repo/index.html';
  const change = task.requiredText;
  if (change === 'alpha-discovery')
    return {
      discovery: {
        reason: 'A payment gateway requires credentials outside the scope.',
        suggestion: 'Record a payment locally and recheck the client name.',
      },
    };
  writeFileSync(
    path,
    renderTrialPage(
      change,
      change === 'alpha-invoice' ? '' : readFileSync(path, 'utf8'),
    ),
  );
  return {
    files: ['index.html'],
    tests: {
      version: 'test-evidence-v1',
      command: 'node --test',
      passed: true,
      exitCode: 0,
    },
  };
}

export function renderTrialPage(change, old) {
  let html;
  if (change === 'alpha-invoice') html = invoice();
  else {
    if (change.startsWith('alpha-paid')) {
      assert.match(old, /alpha-invoice/);
      html = old.replace(
        '</article>',
        '<p><button class="alpha-paid" onclick="outputs[1].textContent=\'0.00\';outputs[2].textContent=\'Paid\'">Mark paid</button></p></article>',
      );
      if (change === 'alpha-paid-clipped') {
        html = html
          .replace('alpha-paid', 'alpha-paid-clipped')
          .replace(
            '<output aria-label="Outstanding"></output>',
            '25.00<span style="display:block;overflow:hidden;height:0"><output aria-label="Outstanding"></output></span>',
          );
      }
      if (change === 'alpha-paid-regression')
        html =
          html
            .replace('alpha-paid', 'alpha-paid-regression')
            .replace('(q*p+n*m)', '(q*p)') + '<span hidden>30.00</span>';
    } else if (change === 'alpha-revision') {
      assert.match(old, /alpha-paid/);
      html = old.replace(
        '<h1>New invoice',
        '<h1 class="alpha-revision">Studio invoice',
      );
    } else {
      assert.match(old, /Send estimate/);
      html = old
        .replace(
          '<main>',
          '<main class="alpha-filter"><button onclick="filtered=true;render()">Unfinished</button> <button onclick="filtered=false;render()">All</button>',
        )
        .replace(
          'const visible=items;',
          'const visible=items.filter(i=>!filtered||!i.done);',
        );
    }
  }
  return html;
}
