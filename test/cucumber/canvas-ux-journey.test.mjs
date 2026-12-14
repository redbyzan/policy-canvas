import assert from 'node:assert/strict';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { hash } from '../../lib/policy.mjs';
import { api, fixture, sample, unusedPort, waitForServer } from './canvas-fixture.mjs';

async function connectCucumber(product, draft) {
  const directory = product.directory;
  const policyFile = 'policies/detail.feature';
  await mkdir(join(directory, 'policies'));
  await symlink(fileURLToPath(new URL('../../node_modules', import.meta.url)), join(directory, 'node_modules'), 'dir');
  await Promise.all([
    writeFile(join(directory, policyFile), draft.source),
    writeFile(join(directory, 'screen.mjs'), 'export const detail = () => "시각 기록 없음";\n'),
    writeFile(join(directory, 'detail.steps.mjs'), `
import assert from 'node:assert/strict';
import { Given, When, Then } from '@cucumber/cucumber';
import { detail } from './screen.mjs';
Given(${JSON.stringify(sample.given)}, () => {});
When(${JSON.stringify(sample.when)}, function () { this.result = detail(); });
Then(${JSON.stringify(sample.then)}, function () { assert.equal(this.result, '시각 기록 없음'); });
`),
    writeFile(join(directory, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: {
      [product.id]: [{ policyFile, policySha256: hash(draft.source), scenario: sample.scenario,
        implementation: [{ path: 'screen.mjs', anchor: 'export const detail', lines: 1 }],
        checks: [], cucumber: { support: ['detail.steps.mjs'] } }],
    } })),
  ]);
}

test('첫 캔버스 진입부터 승인, 개발 요청 추적과 제품 테스트까지 같은 화면에서 이어간다', { timeout: 60_000 }, async () => {
  const product = await fixture('사용자 흐름 검증', 'canvas-ux-journey');
  let browser;
  try {
    const server = product.launch(await unusedPort(), true);
    await waitForServer(server, server.origin);
    browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
    const origin = server.origin + server.project;
    const width = process.env.POLICY_CANVAS_UX_VIEWPORT === 'compact' ? 390 : 1440;
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const field = id => page.locator('#' + id);
    page.setDefaultTimeout(10_000);

    await page.goto(origin + '/?screen=target');
    await field('frame-empty').waitFor({ state: 'hidden' });
    const help = page.getByRole('navigation', { name: '정책 캔버스 도움말' });
    for (const [label, slug] of [['사용자 매뉴얼', 'manual'], ['릴리스 노트', 'releases']]) {
      const link = help.getByRole('link', { name: label, exact: true });
      assert.equal(await link.isVisible(), true);
      assert.equal(await link.getAttribute('href'), 'https://policy-canvas.reord.kr/' + slug + '/');
      assert.equal(await link.getAttribute('target'), '_blank');
    }
    if (await field('properties-toggle').isVisible()) await field('properties-toggle').click();
    await page.getByRole('button', { name: '이 화면의 정책 만들기', exact: true }).click();
    await field('write-manually').click();
    for (const [key, value] of Object.entries(sample)) await field('policy-editor').locator('[name="' + key + '"]').fill(value);
    await field('save-policy-draft').click();
    await field('policy-status').filter({ hasText: '승인 대기' }).waitFor();
    const draft = (await api(server)).state.screens.target.draft;

    await field('read-draft').click();
    const review = page.locator('#gherkin-document[open]');
    await review.getByText(sample.scenario, { exact: true }).waitFor();
    await review.getByRole('button', { name: '이 버전 승인', exact: true }).click();
    await field('policy-approved-version').filter({ hasText: draft.digest }).waitFor();
    const approval = (await api(server)).state.screens.target.approved;
    assert.equal(approval.digest, draft.digest);

    await field('send-development-request').click();
    await field('development-request-send').click();
    await field('development-request-id').waitFor();
    const requestId = await field('development-request-id').textContent();
    assert.match(requestId, /^dev-[a-f0-9]{32}$/);
    await field('development-request-details').click();
    const requestDetail = field('request-detail');
    await requestDetail.getByText(requestId, { exact: true }).waitFor();
    await requestDetail.getByText(draft.digest, { exact: true }).waitFor();
    await requestDetail.getByText('수신함 접수', { exact: true }).waitFor();

    await connectCucumber(product, draft);
    await page.goto(origin + '/?screen=target');
    await field('frame-empty').waitFor({ state: 'hidden' });
    if (await field('properties-toggle').isVisible()) await field('properties-toggle').click();
    await field('overview-product-tests').filter({ hasText: '제품 테스트 미실행' }).waitFor();
    await field('open-product-tests').click();
    const tests = page.locator('#implementation-dialog[open]');
    await tests.getByRole('button', { name: 'Cucumber 테스트 실행', exact: true }).click();
    await field('implementation-status').filter({ hasText: '제품 테스트 통과' }).waitFor();
    assert.deepEqual((await api(server)).state.screens.target.approved, approval);
    await page.goto(origin + '/work?request=' + requestId);
    await requestDetail.getByText(requestId, { exact: true }).waitFor();
    await requestDetail.getByText('수신함 접수', { exact: true }).waitFor();
  } finally {
    await browser?.close();
    await product.close();
  }
});
