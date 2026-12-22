import { createInMemoryArtifactStorage } from '../artifacts/in-memory.js';
import { createLocalSourceSnapshotIngestor } from './source-snapshot.js';
import { assertContainedRepository, runGit } from './git.js';

export type AlphaCheckout = {
  projectId: string;
  localPath: string;
  branch: string;
  sha: string;
  root: string;
};
// Resolve a clean tree from the exact committed objects. Never copy working files
// or execute git checkout hooks from a project under review.
export async function alphaCheckout({
  projectId,
  localPath,
  branch,
  sha,
  root,
}: AlphaCheckout) {
  if (!root || !/^[a-f0-9]{40}$/.test(sha))
    throw new Error('Missing approved local revision');
  const path = await assertContainedRepository(localPath, root);
  if (
    path !== localPath ||
    (await runGit(path, ['rev-parse', 'refs/heads/' + branch])) !== sha
  )
    throw new Error('The recorded branch moved.');
  const artifacts = createInMemoryArtifactStorage().store;
  const ingestor = createLocalSourceSnapshotIngestor({
    artifacts,
    workspacesRoot: root,
    resolveBinding: async (runId) => ({
      projectId,
      runId,
      localPath,
      baseBranch: branch,
      repositorySha: sha,
    }),
  });
  const runId = 'alpha-checkout';
  const metadata = await ingestor.ensure(runId);
  const bundle = await artifacts.get({
    scope: { projectId, runId, stepId: 'source' },
    key: metadata.key,
  });
  if (!bundle) throw new Error('No committed snapshot');
  const { files } = JSON.parse(new TextDecoder().decode(bundle.bytes)) as {
    files: { path: string; content: string; mode: '100644' | '100755' }[];
  };
  const html = files.find((file) => file.path === 'index.html')?.content ?? '';
  if (Buffer.byteLength(html) > 512 * 1024)
    throw new Error('Page exceeds preview limit');
  return { files, html };
}
