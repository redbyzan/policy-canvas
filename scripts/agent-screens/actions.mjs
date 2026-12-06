async function click(page, name) {
  await page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
}
async function market(page) {
  await page.locator('#open-marketplace:visible').click();
  await page.getByText('운영 리포트', { exact: true }).filter({ visible: true }).first().waitFor();
}
async function marketDetail(page, open) {
  if (open) await market(page);
  await page.locator('.marketplace-card[data-product=demo-product]:visible').click();
  await page.locator('.marketplace-detail:visible').waitFor();
}
async function phone(page, label) {
  await click(page, label);
  await page.getByRole('heading', { name: '휴대폰 연결', exact: true }).filter({ visible: true }).first().waitFor();
}
async function populate(page, selector, text) {
  await page.locator(selector).fill(text);
}

export async function openScreen(page, screen) {
  const action = screen.action;
  if (!action) return;
  if (screen.renderer === 'phone') {
    await marketDetail(page, false);
    return;
  }
  switch (action) {
    case 'product-panel':
      await page.evaluate(variant => window.showInventoryProductPanel(variant), screen.variant);
      break;
    case 'profile': await page.locator('.desktop-account-status').click(); break;
    case 'search': await populate(page, '#search', '주간'); break;
    case 'empty-search': await populate(page, '#search', '일치하지 않는 예시 제목'); break;
    case 'files':
      await page.locator('#file-picker').setInputFiles({ name: '주간-현황.txt', mimeType: 'text/plain', buffer: Buffer.from('합성 문서') });
      await page.getByText('주간-현황.txt', { exact: true }).filter({ visible: true }).first().waitFor();
      break;
    case 'viewer':
      await page.getByRole('button', { name: /예시-이미지\.png/ }).filter({ visible: true }).first().click();
      await page.locator('#rich-viewer[open]').waitFor();
      break;
    case 'chat-connect': await click(page, '챗봇 연결'); break;
    case 'fde-list': await click(page, 'AI FDE'); break;
    case 'fde-create':
      await page.getByRole('button', { name: /AI FDE.*새 대화|새 AI FDE/ }).filter({ visible: true }).first().click();
      break;
    case 'browser-mcp':
      await page.locator('#workspace-more:visible').click();
      await click(page, '브라우저 MCP 연결');
      break;
    case 'fde-question':
    case 'fde-plan':
    case 'fde-approval':
    case 'fde-chat':
      await page.getByRole('button', { name: /주간 보고서 작성/ }).filter({ visible: true }).first().click();
      if (action !== 'fde-chat') await page.getByText('주간 집계 기준을 확인해 주세요.', { exact: true }).filter({ visible: true }).first().waitFor();
      break;
    case 'hyunjin':
    case 'hyunjin-export':
    case 'hyunjin-chat':
      await click(page, '현진 운영 봇');
      if (action !== 'hyunjin') {
        await page.locator('#unad-chat-pane input:visible').first().fill('demo');
        await click(page, '연결');
        await page.getByRole('button', { name: /시설 안내 검토/ }).filter({ visible: true }).first().click();
        if (action === 'hyunjin-export') await page.getByRole('button', { name: '전체 표 Excel로 저장' }).scrollIntoViewIfNeeded();
      }
      break;
    case 'browser':
    case 'browser-options':
      await page.locator('#agent-browser-toggle:visible').click();
      await page.locator('#agent-browser-panel:visible').waitFor();
      if (action === 'browser-options') {
        await page.evaluate(() => window.unadBrowser.navigate('unad-browser://fixture/guide'));
        await page.locator('#agent-browser-options:visible').click();
      }
      break;
    case 'browser-task':
      await page.locator('#workspace-more:visible').click();
      await page.locator('#agent-browser-task-open:visible').click();
      await page.locator('#agent-browser-task[open]').waitFor();
      break;
    case 'phone-off': await phone(page, '휴대폰 연결'); break;
    case 'phone-online': await phone(page, '휴대폰에서 사용 중'); break;
    case 'phone-revoke':
      await phone(page, '휴대폰에서 사용 중');
      await click(page, '연결한 휴대폰 모두 해제');
      break;
    case 'update':
      await page.getByRole('button', { name: /업데이트/ }).filter({ visible: true }).first().click();
      break;
    case 'marketplace': await market(page); break;
    case 'marketplace-detail': await marketDetail(page, true); break;
    case 'marketplace-install-prep':
      await marketDetail(page, true);
      await page.locator('[data-marketplace-action=prepareInstall]:visible').click();
      await page.getByRole('heading', { name: '새 설치 만들기', exact: true }).waitFor();
      break;
    case 'marketplace-install-draft':
      await market(page);
      await click(page, '설치 관리');
      await click(page, '설치 작업 초안 열기');
      await page.getByText('업무 데이터 · 필수', { exact: true }).filter({ visible: true }).first().waitFor();
      break;
    case 'marketplace-install': await market(page); await click(page, '설치 관리'); break;
    case 'marketplace-work': await market(page); await click(page, '내 업무'); break;
    case 'work-apps': await page.locator('#open-work-apps:visible').click(); break;
    case 'work-app':
      await page.locator('#open-work-apps:visible').click();
      await page.locator('.work-apps-action:visible').first().click();
      await page.locator('.work-app-frame:visible').waitFor();
      break;
    default: throw new Error('등록하지 않은 화면 조작 ' + action);
  }
}
