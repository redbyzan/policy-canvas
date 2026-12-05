import { spawn } from 'node:child_process';

export const repository = 'redbyzan/policy-canvas';

export function ghApi(parts, body) {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', ['api', ...parts, ...(body ? ['--input', '-'] : [])],
      { stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    const timeout = setTimeout(() => child.kill(), 20_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', text => { output += text; });
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timeout);
      if (code !== 0) return reject(new Error('GitHub가 개발 요청을 완료하지 못했습니다.'));
      try { resolve(JSON.parse(output)); } catch { reject(new Error('GitHub의 응답을 확인하지 못했습니다.')); }
    });
    child.stdin.end(body ? JSON.stringify(body) : undefined);
  });
}

export async function sendIssue(body, key) {
  const endpoint = 'repos/' + repository;
  const repo = await ghApi([endpoint]);
  if (!repo.private || repo.full_name !== repository || !repo.has_issues) throw new Error('비공개 개발 요청 저장소를 확인해 주세요.');
  const marker = '<!-- policy-canvas:' + key + ' -->';
  for (let page = 1; page <= 25; page++) {
    const existing = await ghApi([endpoint + '/issues?state=all&per_page=100&page=' + page]);
    const found = existing.find(issue => !issue.pull_request && typeof issue.body === 'string' && issue.body.startsWith(marker));
    if (found) return found;
    if (existing.length < 100) return ghApi(['--method', 'POST', endpoint + '/issues'], body);
  }
  throw new Error('GitHub에서 기존 개발 요청의 범위를 확인해 주세요.');
}
