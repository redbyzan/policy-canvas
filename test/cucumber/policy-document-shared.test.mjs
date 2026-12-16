import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { api, approve, fixture, sample, unusedPort, waitForServer } from './canvas-fixture.mjs';

test('공용 정책 문서는 검수 페이지의 승인본과 도구 화면의 Markdown·Gherkin을 표시한다', { timeout: 35_000 }, async t => {
  const project = await fixture('공용 정책 문서 검증');
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const baseline = await approve(server);

  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7_000);
  const base = server.origin + server.project;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/review-pilot?screen=target');
  await page.locator('.policy-document-content h4').getByText(sample.scenario, { exact: true }).waitFor();
  await page.locator('.policy-document-steps').getByText(sample.then, { exact: true }).waitFor();

  const markdown = '# 검수 요약\n\n본문입니다.\n\n```gherkin\n# language: ko\n기능: 정책\n\n  시나리오: Markdown 안의 시나리오\n    조건 내용을 연다\n    그러면 결과가 표시된다\n```';
  const { document } = await api(server, '/api/policy-document', { source: markdown });
  await page.goto(base + '/tools');
  await page.evaluate(async ({ parsed, markdown }) => {
    const { renderPolicyDocument } = await import('./policy-document.js');
    const host = window.document.createElement('section');
    host.id = 'policy-render-check';
    window.document.body.append(host);
    renderPolicyDocument(host, parsed, markdown, 4);
  }, { parsed: document, markdown });
  const shared = page.locator('#policy-render-check');
  await shared.getByRole('heading', { name: '검수 요약', exact: true }).waitFor();
  await shared.locator('h5').getByText('Markdown 안의 시나리오').waitFor();
  await page.evaluate(async () => {
    const { renderPolicyDocument } = await import('./policy-document.js');
    renderPolicyDocument(document.querySelector('#policy-render-check'), null, '파싱되지 않은 정책');
  });
  assert.equal(await shared.textContent(), '파싱되지 않은 정책');
  assert.equal(await shared.locator('[data-policy-gherkin]').count(), 0);
  assert.deepEqual((await api(server)).state.screens.target.approved, baseline);
  assert.deepEqual(errors, []);
});
