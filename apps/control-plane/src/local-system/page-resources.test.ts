import { describe, expect, it } from 'vitest';
import {
  assertDeliverablePage,
  pageNotice,
  pageResources,
} from './page-resources';

const kinds = (html: string) => {
  const { other, own } = pageResources(html);
  return { other: [...other].sort(), own: [...own].sort() };
};
const none = { other: [], own: [] };

describe('page resources', () => {
  it('accepts files from other hosts and names only their kinds', () => {
    const html =
      '<link rel="stylesheet" href="https://cdn.example.com/private-lib.css"><script async src=//stats.example.com/a.js></script><img src="logo.png"><p>Secret text</p>';
    expect(kinds(html)).toEqual({
      other: ['scripts', 'stylesheets'],
      own: ['images or media'],
    });
    const notice = pageNotice(html);
    expect(notice).toMatchObject({ refused: false });
    expect(notice?.message).toContain(
      'scripts and stylesheets from other hosts, and its own image or media files',
    );
    expect(notice?.message).not.toMatch(/example|logo|private|Secret/);
    expect(() => assertDeliverablePage(html)).not.toThrow();
  });

  it.each([
    '<script src="app.js"></script>',
    '<SCRIPT\n defer SRC = /assets/app.js></SCRIPT>',
    "<link href='./style.css' rel='preload stylesheet'>",
    '<script type="module">\nimport { a } from "./a.js";\n</script>',
    '<style>\n@import url("base.css");\n</style>',
    // A quote in an unquoted attribute must not hide the next element.
    '<p title=it\'s><script src="app.js"></script>',
  ])('refuses a page that needs its own files: %s', (html) => {
    expect(pageNotice(html)?.refused).toBe(true);
    expect(() => assertDeliverablePage(html)).toThrow(
      expect.objectContaining({ code: 'page_needs_files', status: 409 }),
    );
    expect(pageNotice(html)?.message).not.toMatch(/app\.js|style\.css/);
  });

  it.each([
    '',
    '<p>Plain</p><script>render()</script><style>p{color:red}</style>',
    '<!-- <script src="old.js"></script> -->',
    '<script>const example = \'<script src="app.js">\';</script>',
    '<noscript><img src="https://example.com/pixel.gif"></noscript>',
    '<img src="data:image/gif;base64,R0lGOD">',
    '<link rel="canonical" href="https://example.com/"><link rel="preconnect" href="https://cdn.example.com">',
    '<a href="other.html">Next</a><svg><use href="#icon"/></svg>',
    '<script src="app.js"',
  ])('finds nothing to load in %s', (html) => {
    expect(kinds(html)).toEqual(none);
    expect(pageNotice(html)).toBeNull();
  });

  it('treats a bare module name as an import map entry', () => {
    expect(
      kinds('<script type="module">import * as T from "three";</script>'),
    ).toEqual({ other: ['scripts'], own: [] });
  });

  it('stays fast on malformed pages at the size limit', () => {
    const start = performance.now();
    for (const part of ['<img "', '<!--', '<script type=module>\n', '\n \n']) {
      pageNotice(part.repeat(Math.floor((512 * 1024) / part.length)));
      pageNotice(
        '<script type=module>' +
          part.repeat(Math.floor((512 * 1024) / part.length)),
      );
    }
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
