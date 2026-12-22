import assert from 'node:assert/strict';
import { chmod, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { After, Given, Then, When, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { api, fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(30_000);

After(async function () {
  await this.browser?.close();
  await this.fixture?.close();
});

Given('캔버스 작업 화면을 열었고 Claude Code와 Codex 중 하나 이상이 연결되어 있다', async function () {
  this.fixture = await fixture();
  const directory = this.fixture.directory;
  this.login = join(directory, 'claude-login');
  const executable = join(directory, 'claude');
  await writeFile(this.login, '');
  await writeFile(executable, '#!' + process.execPath + '\n' + `
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('2.1.326 (Claude Code)');
} else if (args[0] === 'auth') {
  const loggedIn = existsSync(require('node:path').join(__dirname, 'claude-login'));
  console.log(JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none' }));
  process.exitCode = loggedIn ? 0 : 1;
} else {
  assert.ok(args.includes('--restricted'));
  assert.ok(args.includes('--no-session-persistence'));
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
  assert.equal(process.env.ANTHROPIC_API_KEY, undefined);
  const input = JSON.parse(readFileSync(0, 'utf8'));
  assert.ok(input.message.content[0].text.includes('앞에서 보낸 모델 전환 질문'));
  console.log(JSON.stringify({ type: 'result', subtype: 'success', structured_output: {
    reply: 'Claude 응답: 앞에서 보낸 질문을 확인했습니다.', readyToDraft: false, proposal: null,
    recommendedPolicyId: null, followUp: null,
  } }));
}
`);
  await chmod(executable, 0o700);
  this.server = this.fixture.launch(await unusedPort());
  await waitForServer(this.server, this.server.origin);
  this.browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  this.page = await this.browser.newPage({ viewport: { width: 1280, height: 900 } });
  await this.page.goto(this.server.origin + this.server.project + '/?screen=target&panel=ai');
  await this.page.locator('#model-label').getByText('모델 선택', { exact: true }).waitFor();
});

async function sendTurn(world, provider, model, text, message) {
  const page = world.page;
  await page.locator('#model').click();
  const group = page.getByRole('region', { name: provider, exact: true });
  await group.locator(`button[value="${model}"]`).click();
  await page.keyboard.press('Escape');
  await page.locator('#message').fill(text);
  const response = page.waitForResponse(item => item.url().endsWith('/api/dialogue') && item.request().method() === 'POST');
  await page.locator('#talk-send').click();
  const result = await response;
  assert.equal(result.status(), 200, await result.text());
  assert.equal(result.request().postDataJSON().model, model);
  await page.locator('#transcript').getByText(message, { exact: true }).last().waitFor();
}

When('사용자가 캔버스 AI의 모델 목록을 열고 모델을 선택한 뒤 같은 대화에서 요청을 보낸다', async function () {
  await sendTurn(this, 'Codex', 'fixture-model', '앞에서 보낸 모델 전환 질문', '시각 기록 없음 상태를 시안으로 만들었습니다.');
  await sendTurn(this, 'Claude Code', 'claude-code:haiku', '이전 질문을 확인해 주세요.', 'Claude 응답: 앞에서 보낸 질문을 확인했습니다.');
});

Then('연결된 모델을 Claude Code와 Codex로 구분해 표시한다. 선택한 모델의 실행기가 요청을 처리하고 응답을 같은 대화에 표시한다. 연결되지 않은 실행기의 상태를 표시하고, 다른 실행기가 연결되어 있으면 그 모델을 선택해 요청을 보낸다.', async function () {
  const models = async () => (await api(this.server)).state.screens.target.history
    .filter(entry => entry.role === 'assistant').map(entry => entry.model);
  assert.deepEqual(await models(), ['fixture-model', 'claude-code:haiku']);

  await unlink(this.login);
  await this.page.locator('#model').click();
  await this.page.getByRole('button', { name: '모델 다시 확인' }).click();
  const claude = this.page.getByRole('region', { name: 'Claude Code', exact: true });
  await claude.getByText('로그인 필요').waitFor();
  assert.equal(await claude.getByRole('button').count(), 0);
  await this.page.keyboard.press('Escape');
  await sendTurn(this, 'Codex', 'fixture-model', '모델을 골라 보낼 메시지', '정책 조건을 정리했습니다.');
  assert.deepEqual(await models(), ['fixture-model', 'claude-code:haiku', 'fixture-model']);
});
