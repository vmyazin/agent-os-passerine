type Blob = { path: string; sha: string; size: number };

function rank(path: string) {
  if (
    path.length > 220 ||
    /(?:^|\/)\.|[\p{Cc}\\]|(?:^|\/)(?:node_modules|vendor|dist|build|coverage|fixtures?|tests?|__tests__|generated|third_party)(?:\/|$)|secret|credential|password|private[-_]?key|token|\.min\.|\.generated\.|\.test\.|\.spec\./iu.test(
      path,
    )
  )
    return;
  if (/^(readme|product|brief)(\.(mdx?|rst|txt))?$/i.test(path)) return 0;
  if (
    /^(?:docs?\/.*|[^/]*)(?:overview|readme|product|architecture|requirements|roadmap|intro|getting-started|index)\.(mdx?|rst|txt)$/i.test(
      path,
    )
  )
    return 1;
  if (/^(docs?\/.*|[^/]+\/readme)\.(mdx?|rst|txt)$/i.test(path)) return 2;
  if (
    /\.(?:[cm]?[jt]sx?|py|rb|php|go|rs|java|kt|swift|cs|dart|vue|svelte|html?|c|cpp|ex|exs|astro)$/i.test(
      path,
    )
  )
    return /(?:^|\/)(?:index|main|app|page|home|server|routes?|lib|program|cli|\+page)\./i.test(
      path,
    )
      ? 3
      : 4;
  return undefined;
}

// Never send an entire tree. Reserve space for both documentation and
// implementation, even when one category has many more candidates.
export async function briefExcerpts(
  blobs: Blob[],
  read: (sha: string) => Promise<string>,
) {
  const candidates = blobs
    .flatMap((blob) => {
      const priority = rank(blob.path);
      return priority !== undefined &&
        /^[0-9a-f]{40}$/.test(blob.sha) &&
        blob.size > 0 &&
        blob.size <= 128 * 1024
        ? [{ ...blob, priority }]
        : [];
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.path.length - b.path.length ||
        a.path.localeCompare(b.path),
    );
  const docs = candidates.filter((b) => b.priority < 3);
  const code = candidates.filter((b) => b.priority >= 3);
  const selected = [
    ...docs.slice(0, 4),
    ...code.slice(0, 4),
    ...docs.slice(4, 8),
    ...code.slice(4, 8),
  ].slice(0, 8);
  const excerpts = await Promise.all(
    selected.map(async ({ path, sha }) => {
      const text = await read(sha);
      if (
        !text.trim() ||
        /\0|\uFFFD|-----BEGIN [^\n]*PRIVATE KEY-----|(?:api[_-]?key|password|secret|token)\s*["']?\s*[:=]\s*["'][^"'\n]{6,}|(?:sk-|ghp_|github_pat_|AKIA)[a-zA-Z0-9_-]{16,}/i.test(
          text,
        )
      )
        return [];
      return [{ path, text: text.trim().slice(0, 3000) }];
    }),
  );
  return excerpts.flat();
}
