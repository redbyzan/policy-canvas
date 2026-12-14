import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { HandoffInput } from './github-handoff.js';
import { repositoryPattern } from './project-registry.js';
import { errorCode } from './state/snapshots.js';

export function githubReceipts(stateDirectory: string) {
  const receiptDirectory = resolve(stateDirectory, 'handoff-requests');
  const receiptName = /^[a-f0-9]{64}\.receipt\.json$/;
  interface GitHubIssueRecord {
    title: string;
    repository: string;
    number: number;
    url: string;
    version: string;
    recordedAt: string | null;
  }
  function recordGitHubIssue(input: HandoffInput, digest: string, issue: { number: number; url: string }) {
    mkdirSync(receiptDirectory, { recursive: true, mode: 0o700 });
    const receipt: GitHubIssueRecord = { title: input.title, repository: input.repository, number: issue.number, url: issue.url,
      version: digest, recordedAt: new Date().toISOString() };
    const file = resolve(receiptDirectory, input.id + '.receipt.json');
    const temporary = file + '.' + randomBytes(12).toString('hex');
    try {
      writeFileSync(temporary, JSON.stringify(receipt), { flag: 'wx', mode: 0o600 });
      linkSync(temporary, file);
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error;
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  function githubIssueRecords(recover: () => { input: HandoffInput; digest: string } | undefined) {
    const records = new Map<string, GitHubIssueRecord>();
    let incomplete = false;
    const readRecord = (file: string) => {
      try { return JSON.parse(readFileSync(resolve(receiptDirectory, file), 'utf8')); }
      catch (error) {
        if (errorCode(error) !== 'ENOENT') incomplete = true;
        return null;
      }
    };
    let files: string[];
    try { files = readdirSync(receiptDirectory).filter(file => receiptName.test(file)); }
    catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error;
      files = [];
    }
    for (const file of files) {
      const entry = readRecord(file);
      if (!entry || typeof entry.title !== 'string' || typeof entry.repository !== 'string' || !repositoryPattern.test(entry.repository) ||
          !Number.isSafeInteger(entry.number) || entry.number < 1 || typeof entry.version !== 'string' || !/^[a-f0-9]{64}$/.test(entry.version)) {
        incomplete = true;
        continue;
      }
      const { title, repository, number, version, recordedAt } = entry;
      records.set(file.slice(0, 64), { title, repository, number, version,
        url: 'https://github.com/' + repository + '/issues/' + number, recordedAt: typeof recordedAt === 'string' ? recordedAt : null });
    }
    const pending = recover();
    if (pending && !records.has(pending.input.id)) {
      const { input, digest } = pending;
      const completed = readRecord(input.id + '.completed');
      if (completed && Number.isSafeInteger(completed.number) && completed.number > 0 && /^[a-f0-9]{40}$/.test(completed.commit)) {
        records.set(input.id, { title: input.title, repository: input.repository, number: completed.number,
          url: 'https://github.com/' + input.repository + '/issues/' + completed.number, version: digest, recordedAt: null });
      } else if (completed) incomplete = true;
    }
    return { github: [...records.values()], githubIncomplete: incomplete };
  }

  return { recordGitHubIssue, githubIssueRecords };
}
