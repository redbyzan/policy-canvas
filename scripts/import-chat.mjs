import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { contract, hash } from '../lib/policy.mjs';

const run = promisify(execFile);
if (!process.argv[2]) throw new Error('npm run import:chat -- <제품 worktree의 unad-agent 폴더>');
const source = resolve(process.argv[2]);
const folder = fileURLToPath(new URL('../.local/project/', import.meta.url));
const buildFile = resolve(folder, 'chat.html');
const boardFile = resolve(folder, 'canvas.html');
const { stdout } = await run('git', ['rev-parse', 'HEAD'], { cwd: source });
const commit = stdout.trim();
const status = await run('git', ['status', '--porcelain', '--untracked-files=no', '--', '.'], { cwd: source });
if (status.stdout.trim()) throw new Error('작업 중인 제품 파일이 있습니다. 기준 커밋과 같은 소스를 연결해 주세요.');
const catalog = JSON.parse(await readFile(resolve(source, 'prototypes/unad-agent-ui/a2ui/chat-composer-catalog.json'), 'utf8'));
const tokens = await readFile(resolve(source, 'prototypes/unad-agent-ui/styles/tokens.css'), 'utf8');
if (!catalog.components?.[contract.component] || !tokens.includes(contract.token + ':')) {
  throw new Error('등록된 제품 입력창과 토큰을 찾지 못했습니다.');
}
await mkdir(folder, { recursive: true, mode: 0o700 });
await run(process.execPath, ['--experimental-strip-types', 'prototypes/unad-agent-ui/export.mts', buildFile], {
  cwd: source, env: { ...process.env, UNAD_AGENT_CHAT_POLICY_PROTOTYPE: '1' }, timeout: 120_000,
});
await run(process.execPath, ['--experimental-strip-types',
  'prototypes/unad-agent-ui/policy-canvas/export.mts', '--served', boardFile], { cwd: source, timeout: 120_000 });
const [bundle, board, demo] = await Promise.all([
  readFile(buildFile), readFile(boardFile), readFile(resolve(folder, 'chat-demo.html')),
]);
const { componentBoards } = await import(pathToFileURL(resolve(source, 'prototypes/unad-agent-ui/policy-canvas/design-map.ts')));
const project = {
  name: '채팅 UI', commit, artifact: hash(bundle), contract,
  canvas: { board: hash(board), demo: hash(demo) },
  components: componentBoards.map(({ title, catalog, frames }) => ({ title, catalog, frames })),
};
await writeFile(resolve(folder, 'project.json'), JSON.stringify(project, null, 2) + '\n');
console.log(`제품 프레임 ${commit.slice(0, 9)} · SHA-256 ${project.artifact.slice(0, 12)} · ${bundle.length} bytes`);
