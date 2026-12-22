import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderBoard } from '../../lib/onboard-board.mjs';
import { hash } from '../../lib/policy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const confirmationPolicy = { id: 'fixture-confirmation', title: '화면 변경 정책',
  markdown: '시안이 확정되면 선택한 화면에 표시한다.', scenarios: [] };

export const sample = {
  title: '시각 기록 정책', scenario: '시각 기록이 없다', given: '대화에 시각이 없다',
  when: '상세 화면을 연다', then: '시각 기록 없음 상태를 표시한다',
};

export async function unusedPort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

function start(script, args, { cwd = root, env = process.env } = {}) {
  const child = spawn(process.execPath, [join(root, script), ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  return { child, output: () => output, exited: once(child, 'exit') };
}

async function stop(server) {
  if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill('SIGTERM');
  await server.exited;
}

export async function waitForServer(server, origin) {
  for (let i = 0; i < 100; i++) {
    if (server.child.exitCode !== null) throw new Error(server.output());
    try {
      const response = await fetch(origin + '/api/projects');
      if (response.ok) return;
    } catch { /* server has not bound its port */ }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('캔버스 시작 시간 초과 ' + server.output());
}

export async function fixture(name = '검증 프로젝트', id = 'cucumber-product', configuredPort = 18479, extraFrames = 0, htmlScreen, { a2ui = false, policies = [], policyAuthoring = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'canvas-cucumber-'));
  const project = join(directory, 'build');
  const local = join(directory, '.policy-canvas');
  const state = join(local, 'state');
  await mkdir(project);
  await mkdir(state, { recursive: true });
  const commit = 'a'.repeat(40);
  const html = htmlScreen ?? '<!doctype html><html><head><style>:root{--space-3:12px;--space-4:16px}</style></head><body><main><h1>대화 상세</h1></main></body></html>';
  const frame = { id: 'target', title: '대화 상세', surface: '제품 화면', device: '웹', notes: '대화 기록을 확인합니다.',
    commit, artifact: hash(html), html: true, gap: '등록된 HTML 화면', width: 1000, height: 650,
    sources: [{ path: 'fixture.html' }], policyIds: [] };
  const frames = [frame];
  for (let index = 1; index <= extraFrames; index++) {
    const id = 'frame-' + index;
    frames.push({ ...frame, id, title: '제품 화면 ' + index, artifact: hash(id), html: false });
  }
  const board = renderBoard(name, commit, { frames, policies, specimens: [] });
  const colors = { canvas: '--canvas', surface: '--surface', border: '--border', ink: '--ink', muted: '--muted', accent: '--accent' };
  const json = (path, value) => writeFile(path, JSON.stringify(value));
  await Promise.all([
    json(join(project, 'project.json'), { name, commit, artifact: hash(board), onboarding: { id }, canvas: { board: hash(board) },
      htmlScreens: [{ frameId: 'target', sha256: hash(html), spacing: { '--space-3': 12, '--space-4': 16 } }] }),
    writeFile(join(project, 'canvas.html'), board),
    writeFile(join(project, 'screen-target.html'), html),
    json(join(local, 'config.json'), { version: 1, port: configuredPort, projectBuild: 'build', scenarioBindings: {}, removalBindings: {} }),
    json(join(state, 'projects.json'), []),
    json(join(state, 'project-sources.json'), { designSystems: [
      { id: 'fixture', label: '테마', source: '합성', version: '1', file: 'theme.css', screenCatalog: 'catalog.json', defaultFor: id },
    ] }),
    writeFile(join(state, 'theme.css'), ':root{' + Object.values(colors).map(token => token + ':#123').join(';') + '}'),
    json(join(state, 'catalog.json'), { version: 1, ...(a2ui && { authoringProtocol: 'a2ui-1.0' }),
      layouts: a2ui ? ['stack', 'columns'] : ['stack'], colors, spacing: { '--space-3': 12, '--space-4': 16 },
      components: [{ id: 'properties', label: '속성 목록', kind: 'properties' }] }),
  ]);

  const fake = join(directory, 'codex');
  await writeFile(fake, '#!' + process.execPath + '\n' + `
const readline = require('node:readline');
if (process.argv.includes('--version')) {
  console.log('codex-cli 9999.0.0');
} else {
  let scopedContext;
  readline.createInterface({ input: process.stdin }).on('line', async line => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return;
    if (method === 'thread/start') scopedContext = params.config?.mcp_servers?.policy_canvas_context;
    if (method === 'mcpServerStatus/list' && scopedContext?.enabled) {
      try {
        const reply = await fetch(scopedContext.url, {
          method: 'POST',
          headers: { ...scopedContext.http_headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list', params: {} }),
        });
        if (!reply.ok) throw new Error('Scoped tool listing was rejected');
        const { result } = await reply.json();
        const tools = Object.fromEntries(result.tools.map(tool => [tool.name, tool]));
        console.log(JSON.stringify({ id, result: { data: [{ name: 'policy_canvas_context', tools }] } }));
      } catch {
        console.log(JSON.stringify({ id, error: { code: -32000, message: 'Could not list the scoped fixture tools' } }));
      }
      return;
    }
    const results = { 'account/read': { account: { type: 'chatgpt' } }, 'model/list': { data: [{ model: 'fixture-model', isDefault: true }] },
      'config/read': { config: {} },
      'thread/start': { thread: { id: 'fixture-thread' }, activePermissionProfile: { id: 'policy-canvas' } }, 'mcpServerStatus/list': { data: [] } };
    console.log(JSON.stringify({ id, result: results[method] ?? {} }));
    if (method === 'turn/start') {
      const prompt = JSON.stringify(params?.input ?? []);
      const a2uiScreen = Boolean(params.outputSchema?.properties?.screen?.anyOf?.[0]?.properties?.surface);
      if (a2uiScreen) require('node:fs').writeFileSync(require('node:path').join(__dirname, 'a2ui-request.json'),
        JSON.stringify({ schema: params.outputSchema, prompt }));
      const stockFile = prompt.includes('정책 파일 근거: 재고 주문');
      let fileReply;
      if (params.outputSchema?.properties?.story && params.outputSchema?.properties?.journey) {
        const promptText = params.input.find(item => item.type === 'text').text;
        const context = JSON.parse(promptText.split('\\n').at(-1));
        const last = context.dialogue.findLast(item => item.role === 'user')?.text;
        const question = last?.includes('목표를 아직 모름') ? '회의 녹음을 마친 사용자가 마지막에 무엇을 확인해야 하나요?' : null;
        fileReply = { reply: question || '같은 기록을 이어서 확인하는 흐름을 정리했습니다.', question,
          story: question ? null : { actor: '회의를 녹음한 사용자', goal: '저장부터 처리 완료까지 같은 회의를 이어서 확인한다',
            value: '재녹음하지 않고 같은 회의 기록의 처리 결과를 확인한다' },
          journey: question ? [] : ['기기에 녹음을 저장한다', '같은 회의의 처리 결과를 확인한다'] };
      } else if (params.outputSchema?.properties?.common && params.outputSchema?.properties?.screens) {
        const text = params.input.find(item => item.type === 'text').text;
        const context = JSON.parse(text.slice(text.indexOf('\\n{') + 1));
        const screens = context.requirement.includes('하나 누락') ? context.screens.slice(1) : context.screens;
        fileReply = {
          title: '회의 상태 공통 정책',
          question: null,
          common: { scenario: '공통으로 회의 상태 확인', given: '회의가 시작됐다', when: '대상 화면을 연다', then: '현재 상태를 표시한다' },
          screens: [...screens].reverse().map(({ id, title }) => ({
            frameId: id, contribution: title + '에서 같은 기록의 진행 상태를 확인한다',
            task: title + '에서 저장 상태를 표시한다',
            scenario: title + '의 상태 확인', given: title + '를 열었다', when: '저장이 끝난다', then: '"저장 완료" 및 다시 열 수 있는 시점을 표시한다',
          })),
        };
      } else if (params.outputSchema?.properties?.childOrder) {
        const text = params.input.find(item => item.type === 'text').text;
        const { request, htmlContext } = JSON.parse(text.split('\\n').at(-1));
        const areas = Object.entries(htmlContext.neighborhood);
        const parent = areas.find(([, area]) => area.label === 'action-row' && area.display === 'flex');
        const allowed = areas.find(([, area]) => area.label === '이 기기 허용' && area.bounds[2] > 0);
        const trigger = areas.find(([, area]) => area.tag === 'button' && area.label === '기기 승인');
        const value = areas.find(([, area]) => area.tag === 'strong' && area.label === '화자 1');
        if (request.startsWith('시트가 여러개')) {
          fileReply = { reply: '워크시트와 연결 열을 파일별로 선택합니다.', outcome: 'answer', styles: [],
            text: null, target: null, childOrder: null, interaction: null };
        } else if ((request === '선택기 너비를 190px로 바꿔 주세요' || request === '선택기 너비를 150px로 바꿔 주세요')) {
          fileReply = { reply: '선택기 너비를 바꾸는 시안입니다.', outcome: 'design',
            styles: [{ property: 'width', value: request.includes('150px') ? '150px' : '190px' }], text: null, target: null, childOrder: null, interaction: null };
        } else if (request === '거절을 이 기기 허용 옆으로 이동' && parent && allowed) {
          fileReply = { reply: '두 버튼을 나란히 놓았습니다.', outcome: 'design', styles: [],
            text: null, target: parent[0], childOrder: [0, 2, 1] };
        } else if (request === '이 기기 허용 버튼 문구 바꿔줘' && allowed) {
          fileReply = { reply: '기기 버튼의 문구를 바꿨습니다.', outcome: 'design', styles: [],
            text: '기기 승인', target: allowed[0], childOrder: null };
        } else if (request === '버튼 이름을 기기 승인으로 바꾸고 클릭하면 입력 시작' && allowed) {
          fileReply = { reply: '버튼 문구를 기기 승인으로 바꾸는 시안입니다.', outcome: 'design-and-policy', styles: [],
            text: '기기 승인', target: allowed[0], childOrder: null };
        } else if (request === 'Enter로 입력을 저장') {
          fileReply = { reply: 'Enter로 입력을 저장하도록 반영했습니다.', outcome: 'policy',
            styles: [], text: null, target: null, childOrder: null };
        } else if (request === '버튼을 누르면 화자 이름 위치에 입력창 표시' && trigger && value) {
          fileReply = { reply: '기존 화자 이름 자리에 입력란이 열립니다.', outcome: 'design',
            styles: [], text: null, target: null, childOrder: null,
            interaction: { kind: 'inline-edit', trigger: trigger[0], value: value[0], label: '화자 이름', saveOnBlur: true } };
        } else if (request === '이미 적용된 배치 지정') {
          fileReply = { reply: '블록 배치를 제안합니다.', outcome: 'design', styles: [{property: 'display', value: 'block'}],
            text: null, target: null, childOrder: null };
        } else {
          fileReply = { reply: '주변 영역을 찾을 수 없습니다.', outcome: 'clarify', styles: [],
            text: null, target: null, childOrder: null };
        }
      } else if (${policyAuthoring} && params.outputSchema?.properties?.proposal && !a2uiScreen) {
        const conversationText = params.input.find(item => item.type === 'text').text;
        const propose = conversationText.includes('"intent":"propose"');
        const settled = conversationText.includes('같은 화자의 이후 발언에 표시');
        const proposal = propose && settled ? {
          title: '화자 이름 변경 정책', scenario: '이후 발언에 이름이 표시된다',
          given: '같은 화자가 여러 번 발언했다', when: '사용자가 화자 이름을 수정한다',
          then: '수정한 발언부터 같은 화자의 이후 발언에 변경된 이름을 표시한다',
        } : null;
        fileReply = { reply: proposal ? '화자 이름 변경 기준을 초안에 담았습니다.'
          : propose ? '변경한 이름은 같은 화자의 어느 발언부터 표시할까요?' : '보내주신 조건을 확인했습니다.',
          proposal, readyToDraft: false, recommendedPolicyId: null, followUp: null, openQuestions: [] };
      } else if (a2uiScreen) {
        const bad = prompt.includes('잘못된 바인딩');
        const fromFile = prompt.includes('파일 근거: 시안에 37건을 표시한다.');
        const showPolicy = fromFile || prompt.includes('검토할 Gherkin도 함께 작성해 주세요.');
        const policy = showPolicy ? { title: '신청 표시 정책', scenario: '신청 상태 보기', given: '신청이 처리됐다',
          when: '신청 현황 화면을 연다', then: fromFile ? '접수 37건을 표시한다' : '신청 완료 상태를 표시한다' } : null;
        fileReply = { reply: '중첩 화면 시안을 만들었습니다.', screen: { title: '신청 현황', summary: '중첩 구성의 정적 시안입니다.', policy,
          surface: { version: '1.0', createSurface: { surfaceId: 'application', catalogId: 'urn:policy-canvas:screen:1',
            components: [{ id: 'root', component: 'Column', children: ['details', 'pair'] },
              { id: 'details', component: 'CanvasSection', componentId: 'properties', title: '신청 정보', text: null,
                items: [{ label: '번호', value: '123' }], spacing: '--space-4' },
              { id: 'pair', component: 'Row', children: ['status', 'note'] },
              { id: 'status', component: 'Text', text: { '@path': bad ? '/values/5' : '/values/0' } },
              { id: 'note', component: 'Text', text: '<b>그대로 표시</b>' }],
            dataModel: { values: [fromFile ? '접수 37건' : '신청 완료'] } } } } };
      } else if (prompt.includes('모델을 골라 보낼 메시지')) {
        fileReply = { reply: '정책 조건을 정리했습니다.', readyToDraft: true, proposal: null };
      } else if (prompt.includes('P0 화면 대상 확인')) {
        fileReply = { reply: '화면의 동작 조건을 정리했습니다.', readyToDraft: true,
          proposal: { title: '화면 대상 확인 정책', scenario: '기록이 비어 있다', given: '대화에 시각 기록이 없다',
            when: '사용자가 대화 상세를 연다', then: '시각 기록 없음 상태를 표시한다' } };
      } else if (prompt.includes('승인 대상 정책과 등록한 화면의 문구를 그대로 이어서 실행 프로토타입')) {
        fileReply = { reply: '이름 입력 동작을 준비했습니다.', form: { title: '신청 확인', summary: '이름을 입력합니다.', label: '이름', placeholder: '이름 입력',
          submit: '신청', error: '이름을 입력하세요.', success: '신청이 끝났습니다.' } };
      } else if (stockFile && prompt.includes('새 화면 시안을 만드세요')) {
        fileReply = {
          reply: '파일을 바탕으로 화면을 만들었습니다.',
          screen: { title: '재고 주문', summary: '품목과 수량을 보여 줍니다.\\n파일의 기준으로 주문을 검토합니다.', layout: 'stack', policy: null,
            sections: [{ componentId: 'properties', title: '품목', text: null, items: [{ label: '상품', value: '연필' }],
              spacing: prompt.includes('--pc-space-16') ? '--pc-space-16' : '--space-4' }] },
        };
      } else if (stockFile && prompt.includes('최대 37개') && prompt.includes('품목이 점검 중이면') &&
          prompt.includes('참고 파일에 적힌 그대로 유지하세요') && prompt.includes('결과가 유지되는 상황은 필수 전제로 바꾸지 말고') &&
          !prompt.includes('합성 데이터만 사용하세요')) {
        fileReply = { reply: '파일을 바탕으로 정책을 작성했습니다.', title: '재고 주문 정책', scenarios: [
          { name: '수량을 입력한다', given: '품목이 선택됐다', when: '37개 이하의 수량으로 제출한다', then: '주문을 저장한다' },
          { name: '수량이 비어 있다', given: '품목이 선택됐다', when: '수량 없이 제출한다', then: '수량을 요청한다' },
          { name: '품목 점검으로 주문 보류', given: '품목이 점검 중이다', when: '주문을 제출한다', then: '수량이 정상 범위여도 주문을 보류한다' },
        ] };
      }
      console.log(JSON.stringify({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: {
      status: 'completed', items: [{ type: 'agentMessage', text: JSON.stringify(fileReply ?? { reply: '시각 기록 없음 상태를 시안으로 만들었습니다.',
        screen: { title: '시각 기록 없음', summary: '시각 기록이 없는 대화의 상세 상태입니다.', layout: 'stack', policy: null,
          sections: [{ componentId: 'properties', title: '기록 상태', text: null, items: [{ label: '시각', value: '기록 없음' }], spacing: '--space-4' }] },
      }) }] } } }));
    }
  });
}
`);
  await chmod(fake, 0o700);
  const env = { ...process.env, PATH: directory + delimiter + process.env.PATH };
  const children = [];
  return {
    id, name, directory,
    launch(port = configuredPort, cucumber = false, { handoff = false } = {}) {
      const args = ['dev', '--port', String(port), ...(cucumber ? ['--cucumber', 'local'] : [])];
      const server = start('scripts/policy-canvas.mjs', args, {
        cwd: directory, env: handoff ? { ...env, POLICY_CANVAS_LOCAL_HANDOFF: '1' } : env,
      });
      children.push(server);
      return { ...server, origin: 'http://127.0.0.1:' + port, project: '/p/' + id, stop: () => stop(server) };
    },
    async close() {
      await Promise.all(children.map(stop));
      await rm(directory, { recursive: true, force: true });
    },
  };
}

export async function selectFixtureModel(page, trigger = '#model') {
  await page.locator(trigger).click();
  await page.locator('#model-options').getByRole('button', { name: 'fixture-model', exact: true }).click();
}

export async function api(server, route = '/api/workspace', body) {
  const auth = body && await api(server);
  const response = await fetch(server.origin + server.project + route, body && {
    method: 'POST', headers: { Origin: server.origin, 'Content-Type': 'application/json', 'X-Policy-Session': auth.requestKey },
    body: JSON.stringify({ revision: auth.state.revision, frameId: 'target', ...body }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(route + ' ' + response.status + ' ' + JSON.stringify(data));
  return data;
}

export async function approve(server) {
  const drafted = await api(server, '/api/draft', { input: sample });
  const { digest } = drafted.screens.target.draft;
  const { inspection } = await api(server, '/api/inspect-draft', { digest });
  return (await api(server, '/api/approve', { digest, inspection })).screens.target.approved;
}
