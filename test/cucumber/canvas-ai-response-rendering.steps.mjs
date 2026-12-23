import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(30_000);

const conversation = 'chat-' + '1'.repeat(32);
const userText = '```html\n<button>사용자 코드</button>\n```';
const standalone = '<html><body><h1>독립 HTML 문서</h1></body></html>';
const html = '<!doctype html>\n<style>button { color: rgb(19, 72, 110) }</style>\n' +
  '  <button onclick="this.textContent = \'동작 확인됨\'">시안 버튼</button>\n';
const script = 'function run() {\n  return "<tag> & text";\n}\n\n';
const indented = 'first line\n  indented line\n';
const unclosed = '<button>닫히지 않은 코드 블록</button>\n    ```';

After(async function () {
  await this.browser?.close();
  await this.project?.close();
});

Given('저장된 AI 응답에 Markdown 본문, 일반 코드 블록과 HTML 코드 블록이 있다', async function () {
  const project = this.project = await fixture();
  const response = [
    '## 시안을 준비했습니다.',
    '',
    '- **선택한 배치**는 `toolbar`입니다.',
    '- [설계 문서][design]',
    '',
    '```html',
    html.slice(0, -1),
    '```',
    '',
    '시안 설명입니다.',
    '',
    '| 모드 | 결과 |',
    '| --- | :---: |',
    '| 동작 확인 | 사용 가능 |',
    '',
    '<button>Markdown의 HTML 예제</button>',
    '',
    '[잘못된 링크](javascript:void(0))',
    '',
    '```js',
    script.slice(0, -1),
    '```',
    '',
    '    first line',
    '      indented line',
    '',
    '````text',
    userText,
    '````',
    '',
    '[design]: https://example.com/design',
  ].join('\n');
  const state = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id);
  await mkdir(state, { recursive: true });
  await writeFile(join(state, 'workspace.json'), JSON.stringify({
    revision: 1, screens: {}, conversations: {
      [conversation]: { id: conversation, frameId: 'target', frameTitle: '대화 상세', updatedAt: '2026-12-22T10:00:00Z',
        history: [
          { role: 'user', text: userText },
          { role: 'assistant', text: response },
          { role: 'assistant', text: standalone },
          { role: 'assistant', text: '```html\n' + unclosed },
        ] },
    },
  }));
  const server = this.server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const preview = await fetch(server.origin + '/message-html-preview');
  assert.equal(preview.status, 200);
  const directives = preview.headers.get('content-security-policy')?.split(';').map(part => part.trim()) ?? [];
  for (const directive of ["sandbox allow-scripts", "default-src 'none'", "frame-ancestors 'self'", "form-action 'none'"]) {
    assert.ok(directives.includes(directive), directive);
  }
  await preview.body?.cancel();
  this.browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  this.page = await this.browser.newPage({ viewport: { width: 390, height: 900 } });
  await this.page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.origin });
});

When('사용자가 대화를 다시 열고 각 블록의 코드 복사 버튼을 누른 뒤 HTML 미리보기 실행을 누른다', async function () {
  const { page, server } = this;
  page.setDefaultTimeout(8_000);
  const query = new URLSearchParams({ conversation, panel: 'ai', screen: 'target' });
  await page.goto(server.origin + server.project + '/conversations?' + query);
  const buttons = page.locator('#transcript').getByRole('button', { name: '코드 복사', exact: true });
  const expected = [html, script, indented, userText + '\n', standalone, unclosed];
  await buttons.nth(expected.length - 1).waitFor();
  assert.equal(await buttons.count(), expected.length);
  const transcript = page.locator('#transcript');
  assert.equal(await transcript.locator('iframe').count(), 0);
  const sources = transcript.locator('.message-html-source code');
  assert.deepEqual(await sources.allTextContents(), [html, standalone]);
  assert.equal(await transcript.locator('.message-html-source :is(button, h1, style)').count(), 0);
  this.clipboard = [];
  for (const [index, source] of expected.entries()) {
    const button = buttons.nth(index);
    await button.press('Enter');
    await button.locator('xpath=self::*[@data-copied]').waitFor();
    this.clipboard.push({ expected: source, actual: await page.evaluate(() => navigator.clipboard.readText()) });
    assert.equal(await page.locator('#message-copy-status').textContent(), '코드를 복사했습니다.');
  }
  assert.equal(await transcript.locator('iframe').count(), 0);
  const run = transcript.getByRole('button', { name: 'HTML 미리보기 실행', exact: true });
  assert.equal(await run.count(), 2);
  await run.first().click();
  await run.first().click();
  await transcript.locator('iframe[data-ready]').nth(1).waitFor();
});

Then('Markdown 제목·목록·표·링크를 서식에 맞게 표시한다. 각 복사 버튼은 해당 블록의 코드 본문만 들여쓰기와 줄바꿈을 보존해 복사하고 결과를 알린다. HTML은 실행을 누르기 전까지 코드로 표시하고, 누른 뒤 대화 안의 격리된 화면에서 조작한다. 미리보기 문서가 다른 페이지로 이동하면 미리보기를 닫는다.', async function () {
  const { page } = this;
  for (const { expected, actual } of this.clipboard) assert.equal(actual, expected);
  const transcript = page.locator('#transcript');
  const assistant = transcript.locator('[data-role="assistant"]').first();
  await assistant.getByRole('heading', { name: '시안을 준비했습니다.' }).waitFor();
  assert.equal(await assistant.getByRole('listitem').count(), 2);
  assert.equal(await assistant.locator('strong').textContent(), '선택한 배치');
  assert.equal(await assistant.locator('p, li').locator('code').textContent(), 'toolbar');
  const link = assistant.getByRole('link', { name: '설계 문서' });
  assert.equal(await link.getAttribute('href'), 'https://example.com/design');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await assistant.getByRole('link', { name: '잘못된 링크' }).count(), 0);
  await assistant.getByText('시안 설명입니다.', { exact: true }).waitFor();
  const cell = assistant.getByRole('cell', { name: '사용 가능' });
  assert.equal(await cell.evaluate(element => getComputedStyle(element).textAlign), 'center');
  await assistant.getByText('<button>Markdown의 HTML 예제</button>', { exact: true }).waitFor();
  assert.equal(await assistant.getByRole('button', { name: 'Markdown의 HTML 예제' }).count(), 0);
  assert.equal((await assistant.locator('pre code.language-text').textContent()).trim(), userText);
  assert.equal(await transcript.locator('[data-role="user"] p').textContent(), userText);
  const previews = transcript.locator('iframe[title="HTML 미리보기"]');
  assert.equal(await previews.count(), 2);
  await transcript.locator('pre code').filter({ hasText: '닫히지 않은 코드 블록' }).waitFor();
  assert.equal(await previews.first().getAttribute('sandbox'), 'allow-scripts');
  assert.equal(await assistant.getByText('<button onclick=', { exact: false }).count(), 0);

  const firstPreview = previews.first().contentFrame();
  const button = firstPreview.getByRole('button', { name: '시안 버튼' });
  await button.waitFor();
  assert.equal(await button.evaluate(element => getComputedStyle(element).color), 'rgb(19, 72, 110)');
  assert.equal(await button.evaluate(() => window.origin), 'null');
  await button.click();
  await firstPreview.getByRole('button', { name: '동작 확인됨' }).waitFor();
  await previews.last().contentFrame().getByRole('heading', { name: '독립 HTML 문서' }).waitFor();

  const htmlCopy = assistant.locator('.message-html-block').getByRole('button', { name: '코드 복사', exact: true });
  await page.evaluate(() => navigator.clipboard.writeText('복사 전'));
  await htmlCopy.click();
  await page.waitForFunction(async expected => await navigator.clipboard.readText() === expected, html);

  // Benign same-origin navigation driven through the browser test API.
  const frame = await (await previews.first().elementHandle()).contentFrame();
  await frame.evaluate(url => { location.href = url; }, this.server.origin + '/message-html-preview');
  await assistant.getByText('미리보기 문서가 다른 페이지로 이동해 닫았습니다.', { exact: true }).waitFor();
  assert.equal(await assistant.locator('iframe').count(), 0);
  assert.equal(await assistant.locator('.message-html-source code').textContent(), html);
  await assistant.getByRole('button', { name: 'HTML 미리보기 실행', exact: true }).waitFor();
  await page.evaluate(() => navigator.clipboard.writeText('복사 전'));
  await htmlCopy.click();
  await page.waitForFunction(async expected => await navigator.clipboard.readText() === expected, html);

  const messageCopy = assistant.getByRole('button', { name: '메시지 복사', exact: true });
  await messageCopy.click();
  await messageCopy.locator('xpath=self::*[@data-copied]').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^## 시안을 준비했습니다\./);

  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async () => { throw new DOMException('Clipboard permission denied', 'NotAllowedError'); },
    });
  });
  await assistant.getByRole('button', { name: '코드 복사', exact: true }).first().click();
  await page.getByText('코드를 복사하지 못했습니다.', { exact: true }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^## 시안을 준비했습니다\./);
});
