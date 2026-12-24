import { runGit } from '@agentos/adapters';
import { ServiceError } from '../application/control-plane-service';

// An alpha is checked, captured and run as one index.html with every request
// blocked. Files on other hosts and images are optional extras the owner is
// told about. A page that needs its own scripts or styles cannot work there.
const kinds = ['scripts', 'stylesheets', 'images or media'] as const;
type Kind = (typeof kinds)[number];

// Text inside these elements is never parsed as markup.
const rawText =
  /^(?:script|style|title|textarea|noscript|iframe|xmp|noembed|noframes)$/;
const media = /^(?:img|source|video|audio|iframe|embed)$/;

// A browser tokenizer in miniature. Matching whole tags with one expression
// would also find markup in comments and strings, and slow down on bad input.
function* elements(html: string) {
  const open = /<(?:!--|([a-z][^\s/>]*))/gi;
  const attribute =
    /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  for (let match = open.exec(html); match; match = open.exec(html)) {
    if (!match[1]) {
      const end = html.indexOf('-->', open.lastIndex);
      if (end === -1) return;
      open.lastIndex = end + 3;
      continue;
    }
    const name = match[1].toLowerCase();
    const attributes = new Map<string, string>();
    attribute.lastIndex = open.lastIndex;
    let position = open.lastIndex;
    for (let a = attribute.exec(html); a; a = attribute.exec(html)) {
      position = attribute.lastIndex;
      const key = a[1]!.toLowerCase();
      if (!attributes.has(key))
        attributes.set(key, (a[2] ?? a[3] ?? a[4] ?? '').trim());
    }
    const end = html.indexOf('>', position);
    if (end === -1) return;
    open.lastIndex = end + 1;
    let text = '';
    if (rawText.test(name)) {
      const close = new RegExp('</' + name + '(?=[\\s/>])', 'gi');
      close.lastIndex = end + 1;
      const closing = close.exec(html);
      text = html.slice(end + 1, closing?.index);
      open.lastIndex = closing ? close.lastIndex : html.length;
    }
    yield { name, attributes, text };
  }
}

function origin(url: string | undefined) {
  if (!url || /^(?:data:|about:|#)/i.test(url)) return;
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url) ? 'other' : 'own';
}

export function pageResources(html: string) {
  const other = new Set<Kind>();
  const own = new Set<Kind>();
  const add = (kind: Kind, url: string | undefined) => {
    const from = origin(url);
    if (from) (from === 'own' ? own : other).add(kind);
  };
  for (const { name, attributes, text } of elements(html)) {
    const get = (key: string) => attributes.get(key);
    if (name === 'script') {
      add('scripts', get('src'));
      if (get('type')?.toLowerCase() === 'module')
        for (const [, url] of text.matchAll(
          /(?:^|[;\n])[ \t]*import\b(?:[^'"();]{0,2000}\bfrom)?\s*["']([^"'\n]+)["']/g,
        ))
          // A bare name such as "three" comes from an import map.
          add('scripts', /^[./]|:/.test(url!) ? url : 'package:' + url);
    } else if (name === 'style') {
      for (const [, url] of text.matchAll(
        /(?:^|[;\n])[ \t]*@import\s+(?:url\(\s*)?["']?([^"'()\s;]+)/gi,
      ))
        add('stylesheets', url);
    } else if (name === 'link') {
      // Canonical, preconnect and similar links describe the page. They do
      // not load a file that it needs.
      const rel = (get('rel') ?? '').toLowerCase().split(/\s+/);
      if (rel.includes('stylesheet') && !rel.includes('alternate'))
        add('stylesheets', get('href'));
      else if (rel.some((r) => /^(?:icon|apple-touch-icon)$/.test(r)))
        add('images or media', get('href'));
    } else if (media.test(name)) {
      add('images or media', get('src'));
      const first = get('srcset')?.split(/[\s,]/)[0];
      if (!first?.startsWith('data')) add('images or media', first);
    }
  }
  return { other, own };
}

const refusal =
  'index.html loads its own separate script or stylesheet files. Alpha checks and Run app open only index.html, so those files never load. Move that code into index.html.';

export type PageNotice = { refused: boolean; message: string };

// Names kinds of file, never URLs or markup. The text reaches Home, the inbox
// and stored records.
export function pageNotice(html: string | null): PageNotice | null {
  if (!html) return null;
  const { other, own } = pageResources(html);
  if (own.has('scripts') || own.has('stylesheets'))
    return { refused: true, message: refusal };
  const parts = [
    ...(other.size
      ? [
          new Intl.ListFormat('en').format(
            kinds.filter((kind) => other.has(kind)),
          ) + ' from other hosts',
        ]
      : []),
    ...(own.size ? ['its own image or media files'] : []),
  ];
  if (!parts.length) return null;
  return {
    refused: false,
    message:
      'index.html loads ' +
      parts.join(', and ') +
      '. They will not load in checks, screenshots or Run app, so the page may look or behave differently there.',
  };
}

export function assertDeliverablePage(html: string | null) {
  const notice = pageNotice(html);
  if (notice?.refused)
    throw new ServiceError('page_needs_files', notice.message, 409);
}

// Read only the bounded blob at a pinned commit, never the working file.
export async function readPage(dir: string, sha: string) {
  const tree = await runGit(dir, ['ls-tree', '-l', sha, 'index.html']);
  const match = /^100(?:644|755) blob ([a-f0-9]{40}) +(\d+)\tindex\.html$/.exec(
    tree,
  );
  if (!match?.[1] || Number(match[2]) > 512 * 1024) return null;
  return runGit(dir, ['cat-file', 'blob', match[1]], { raw: true });
}
