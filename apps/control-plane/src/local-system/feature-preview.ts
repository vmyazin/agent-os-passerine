import { readGitBlobs, runGit } from '@agentos/adapters';
import { ServiceError } from '../application/control-plane-service';

const types = new Map(
  Object.entries({
    js: 'text/javascript',
    mjs: 'text/javascript',
    css: 'text/css',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    ico: 'image/x-icon',
    woff: 'font/woff',
    woff2: 'font/woff2',
    avif: 'image/avif',
  }),
);
export type PreviewAsset = { type: string; content: Uint8Array };

function assetType(path: string) {
  if (path === 'index.html') return 'text/html';
  if (path === 'package.json') return 'application/json';
  if (
    !/^(?:(?:src|assets|public|styles|scripts|images|fonts|js|css)\/(?:[\w-]+\/)*)?[\w-][\w.-]*\.[a-z0-9]+$/.test(
      path,
    )
  )
    return;
  return types.get(path.slice(path.lastIndexOf('.') + 1));
}

// A command-line tool or server may have no browser entry point. Show the
// changes relative to the actual parent without executing code or returning
// file contents. Bound output even for a large initial commit.
export async function featureChanges(dir: string, sha: string) {
  if (!/^[a-f0-9]{40}$/.test(sha))
    throw new ServiceError(
      'invalid_revision',
      'Invalid feature revision.',
      409,
    );
  const commit = await runGit(dir, ['cat-file', 'commit', sha]);
  const parent = /^tree [a-f0-9]{40}\nparent ([a-f0-9]{40})\n/.exec(
    commit,
  )?.[1];
  async function entries(hash: string) {
    const raw = await runGit(dir, ['ls-tree', '-r', '-z', hash], { raw: true });
    const files = new Map<string, string>();
    for (const row of raw.split('\0')) {
      const [identity, path] = row.split('\t');
      if (identity && path && !/(^|\/)\.|[\r\n]/.test(path))
        files.set(path, identity);
    }
    return files;
  }
  const current = await entries(sha);
  const prior = parent ? await entries(parent) : new Map<string, string>();
  const changes: string[] = [];
  for (const path of new Set([...current.keys(), ...prior.keys()])) {
    if (current.get(path) === prior.get(path)) continue;
    changes.push(
      (!current.has(path) ? 'Deleted' : prior.has(path) ? 'Updated' : 'Added') +
        ' · ' +
        path.slice(0, 300),
    );
    if (changes.length === 100) break;
  }
  return changes;
}

// Only ordinary, bounded blobs from the pinned tree. No working tree reads,
// symlinks, package installation or URL-to-disk mapping.
export async function featureFiles(dir: string, sha: string) {
  if (!/^[a-f0-9]{40}$/.test(sha))
    throw new ServiceError(
      'invalid_revision',
      'Invalid feature revision.',
      409,
    );
  const tree = await runGit(dir, ['ls-tree', '-r', '-l', '-z', sha], {
    raw: true,
  });
  const files = [];
  let bytes = 0;
  for (const row of tree.split('\0')) {
    const match =
      /^100(?:644|755) blob ([0-9a-f]{40}) +(\d+)\t([^\r\n]+)$/.exec(row);
    if (!match) continue;
    const [, hash, size, path] = match;
    const type = assetType(path!);
    if (!type) continue;
    bytes += Number(size);
    if (bytes > 8 * 1024 * 1024 || files.length >= 256)
      throw new ServiceError(
        'preview_size',
        'This revision exceeds the static preview limit. Try the developer server.',
        409,
      );
    files.push({ hash: hash!, path: path!, type });
  }
  if (!files.some((f) => f.path === 'index.html'))
    throw new ServiceError(
      'no_static_page',
      'This revision has no root index.html. Try the developer server if the project provides one.',
      409,
    );
  const blobs = await readGitBlobs(
    dir,
    files.map((f) => f.hash),
  );
  const assets = new Map<string, PreviewAsset>();
  for (const [i, { path, type }] of files.entries()) {
    let content = blobs[i]!;
    if (path === 'package.json') {
      // Browser modules may import the display name. Never serve scripts,
      // registries, environment settings or other private manifest fields.
      try {
        const { name, version } = JSON.parse(
          Buffer.from(content).toString('utf8'),
        );
        content = Buffer.from(
          JSON.stringify({
            name: typeof name === 'string' ? name : undefined,
            version: typeof version === 'string' ? version : undefined,
          }),
        );
      } catch {
        continue;
      }
    }
    assets.set(path, { type, content });
  }
  return assets;
}
