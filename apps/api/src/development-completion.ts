import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export async function developmentCommit(root: string | undefined, repository: string | null, base: string, requestId: string) {
  if (!root || !/^[a-f0-9]{40}$/.test(base)) throw new Error('개발 요청에 연결된 제품 저장소와 기준 커밋이 필요합니다.');
  const git = async (...args: string[]) => (await exec('git', args, {
    cwd: root, encoding: 'utf8', timeout: 2000, maxBuffer: 256 * 1024,
  })).stdout;

  const commit = await git('rev-parse', '--verify', 'HEAD^{commit}').then(value => value.trim(), () => '');
  if (!/^[a-f0-9]{40}$/.test(commit) || commit === base ||
      !await git('merge-base', '--is-ancestor', base, commit).then(() => true, () => false)) {
    throw new Error('요청의 기준 커밋을 포함하는 제품 체크아웃에서 변경을 커밋해 주세요.');
  }
  if (repository) {
    const origin = await git('config', '--get', 'remote.origin.url').then(value => value.trim(), () => '');
    const target = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+)$/i
      .exec(origin)?.[1]?.replace(/\.git$/i, '');
    if (target?.toLowerCase() !== repository.toLowerCase()) throw new Error('개발 요청의 대상 저장소에서 완료를 기록해 주세요.');
  }
  const trailer = await git('show', '-s', '--format=%(trailers:key=Policy-Canvas-Request,valueonly)', commit);
  if (!trailer.split(/\r?\n/).includes(requestId)) {
    throw new Error('커밋 메시지에 Policy-Canvas-Request: ' + requestId + '를 추가해 주세요.');
  }
  const files = (await git('diff-tree', '--no-commit-id', '--name-only', '-r', '-z', commit)).split('\0').filter(Boolean);
  if (!files.length) throw new Error('개발 요청에 해당하는 변경 파일을 커밋해 주세요.');
  return { commit, files: files.slice(0, 40) };
}
