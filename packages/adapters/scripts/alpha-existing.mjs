import { initializeLocalRepository } from '../src/local-git/initialize.ts';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export async function seedTaskList(root, name = 'errands', readme, head = '') {
  const { localPath } = await initializeLocalRepository({
    workspacesRoot: root,
    name,
  });
  const git = (...args) =>
    execFileSync('git', ['-C', localPath, ...args], {
      encoding: 'utf8',
    }).trim();
  writeFileSync(
    join(localPath, 'notes.txt'),
    'Keep the existing keyboard workflow.',
  );
  writeFileSync(
    join(localPath, 'index.html'),
    `${head}<meta name="viewport" content="width=device-width">
 <style>body{font:18px system-ui;margin:40px auto;max-width:520px;background:#faf8f3;color:#283447}button{margin:6px 0;padding:12px;border:1px solid #aba9a7;background:white;border-radius:8px}button[aria-pressed=true]{text-decoration:line-through}main{padding:18px}</style>
 <h1>Tasks</h1><main><p aria-label="Tasks"></p></main>
 <script>let filtered=false;const items=[{name:'Send estimate',done:false},{name:'Book room',done:true}];
 function render(){const visible=items;const list=document.querySelector('p');list.replaceChildren();
 if(!visible.length)list.textContent='No unfinished tasks';
 for(const item of visible){
 const button=document.createElement('button');
 button.textContent=item.name;button.setAttribute('aria-pressed',String(item.done));
 button.onclick=()=>{item.done=!item.done;render()};list.append(button,' ');
 }}
 render();</script>`,
  );
  writeFileSync(
    join(localPath, 'test/tasks.test.mjs'),
    `import {readFileSync} from 'node:fs';
 import assert from 'node:assert/strict';
 const html=readFileSync('index.html','utf8');
 for(const text of ['Send estimate','Book room','item.done=!item.done','aria-pressed'])assert.ok(html.includes(text));`,
  );
  if (readme) writeFileSync(join(localPath, 'README.md'), readme);
  git('add', '.');
  git('commit', '-qm', 'Seed existing task list with completion checks');
  const sha = git('rev-parse', 'HEAD');
  return {
    localPath,
    sha,
    git,
    breakBaseline() {
      writeFileSync(
        join(localPath, 'test/tasks.test.mjs'),
        "throw new Error('Broken existing check');",
      );
      git('commit', '-qam', 'Simulate broken original tests');
      return () => {
        git(
          'restore',
          '--source=' + sha,
          '--staged',
          '--worktree',
          'test/tasks.test.mjs',
        );
        git('update-ref', 'refs/heads/main', sha, git('rev-parse', 'HEAD'));
      };
    },
    verify(finalSha) {
      assert.equal(git('rev-parse', finalSha + '^'), sha);
      assert.equal(
        git(
          'diff',
          '--name-only',
          sha,
          finalSha,
          '--',
          'notes.txt',
          'test/tasks.test.mjs',
          'test/smoke.test.mjs',
        ),
        '',
      );
      assert.equal(git('rev-parse', 'HEAD'), sha);
    },
  };
}
