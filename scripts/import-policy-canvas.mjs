import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { hash } from '../lib/policy.mjs';

const [templatePath, outputPath, commit, canvasCapture, reviewCapture] = process.argv.slice(2);
if (!templatePath || !outputPath || !/^[0-9a-f]{40}$/.test(commit ?? '') || !canvasCapture || !reviewCapture) {
  throw new Error('사용법  npm run import:canvas -- <기존 canvas.html> <새 폴더> <캡처한 제품 커밋> <캔버스 PNG> <검수 패널 PNG>');
}

const policyId = 'project-connection';
const source = 'policies/projects/connection.feature';
const gherkin = await readFile(new URL('../' + source, import.meta.url), 'utf8');
const template = await readFile(templatePath, 'utf8');
const catalogTag = /(<script type="application\/json" id="policy-canvas-data">)[^<]*(<\/script>)/;
if (!catalogTag.test(template)) throw new Error('화면 카탈로그가 들어 있는 캔버스 빌드를 지정해 주세요.');

async function capture(id, title, notes, policyIds, path) {
  const bytes = await readFile(path);
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('PNG 화면 캡처 파일을 확인해 주세요.');
  return {
    id, title, notes, policyIds, commit, artifact: hash(bytes), capture: true,
    surface: '정책 캔버스', device: '데스크톱', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20),
    image: 'data:image/png;base64,' + bytes.toString('base64'),
  };
}

const frames = await Promise.all([
  capture('layout', '캔버스 작업 화면', '제품 화면을 선택하고 연결된 정책과 AI 대화를 엽니다.', [policyId], canvasCapture),
  capture('policy-review', '승인 정책 검수', '선택한 화면의 승인 원문과 버전을 확인하고 작업 화면으로 돌아갑니다.', [], reviewCapture),
]);
const policies = [{
  id: policyId, title: '여러 프로젝트를 연결하고 전환한다',
  markdown: '```gherkin\n' + gherkin + '```\n', status: '승인 정책', source, scenarios: [],
}];
const catalog = JSON.stringify({ frames, policies, specimens: [] }).replaceAll('<', '\\u003c');
const board = template.replace(catalogTag, (_, start, end) => start + catalog + end)
  .replace('<title>채팅 UI 정책 캔버스</title>', '<title>정책 캔버스 작업 화면</title>');
const digest = hash(board);
const output = resolve(outputPath);
await mkdir(output, { mode: 0o700 });
await writeFile(resolve(output, 'canvas.html'), board, { flag: 'wx', mode: 0o600 });
await writeFile(resolve(output, 'project.json'), JSON.stringify({
  name: '정책 캔버스', commit, artifact: digest, canvas: { board: digest },
}, null, 2), { flag: 'wx', mode: 0o600 });
