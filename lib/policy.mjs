import { createHash } from 'node:crypto';
import { AstBuilder, GherkinClassicTokenMatcher, Parser, compile } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';

export const contract = {
  component: 'unad_chat_composer',
  token: '--text-chat',
  interaction: 'send-and-complete',
};
export const expectedAnswer = '이 요청의 검토를 마쳤습니다.';
export const hash = value => createHash('sha256').update(value).digest('hex');

function line(value, maximum) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum ||
      /[\r\n\u0000-\u001f"]|수\s*있|가능하|가능할/.test(value)) {
    throw new Error('제목과 검수 문구는 한 줄의 구체적인 표현으로 작성해 주세요.');
  }
  return value.trim();
}

export function draftFrom(proposal, project) {
  if (!proposal || !project) throw new Error('기존 제품 프레임을 먼저 연결해 주세요.');
  for (const key of Object.keys(contract)) {
    if (proposal[key] !== contract[key] || project.contract?.[key] !== contract[key]) {
      throw new Error('현재 프레임에 등록된 입력창, 토큰과 검수 동작만 사용합니다.');
    }
  }
  const title = line(proposal.title, 90);
  const scenario = line(proposal.scenario, 100);
  const sample = line(proposal.sampleMessage, 140);
  if (sample.includes(expectedAnswer)) throw new Error('검수 메시지를 최종 답변과 구분해 주세요.');
  const source = [
    '# language: ko',
    '기능: ' + title,
    '',
    '  시나리오: ' + scenario,
    '    조건 일반 챗봇의 기존 대화를 열었다',
    '    만일 사용자가 "' + sample + '"을 전송한다',
    '    그리고 챗봇 응답이 완료된다',
    '    그러면 전송한 질문과 최종 답변을 같은 대화에 표시한다',
    '',
  ].join('\n');
  const ids = IdGenerator.incrementing();
  const ast = new Parser(new AstBuilder(ids), new GherkinClassicTokenMatcher()).parse(source);
  const pickles = compile(ast, 'chat.feature', ids);
  if (pickles.length !== 1 || pickles[0].steps.length !== 4) throw new Error('실행할 Gherkin 시나리오를 확인해 주세요.');
  const manifest = { ...contract, commit: project.commit, artifact: project.artifact, sample, expectedAnswer };
  return { title, source, manifest, digest: hash(JSON.stringify({ source, manifest })) };
}

export function buildPrompt(history, intent, draft) {
  const instructions = [
    '당신은 독립 정책캔버스의 정책 작성 파트너입니다. 한국어로 답하고 도구를 호출하지 마세요.',
    '시범 범위는 일반 챗봇의 기존 대화에서 새 질문을 보내고 응답을 완료하면 두 메시지를 같은 대화에 표시하는 동작입니다.',
    '사용자의 목적을 확인하고 변경 의미와 검수 메시지를 구체화하세요. 요구사항이 불명확하면 짧게 질문하세요.',
    '제안하기 요청에서 이 범위가 합의됐으면 proposal을 작성하고, 범위 밖의 새 동작은 지원 범위를 설명하고 proposal을 null로 두세요.',
    '대화하기 요청에서는 reply로 답하고 proposal은 null로 두세요.',
    'proposal의 title과 scenario는 90자 이내 단정형 한 줄로 작성하세요. 샘플은 짧고 합성된 질문 한 줄입니다.',
    '제목, 시나리오, 샘플에 큰따옴표나 줄바꿈을 넣지 마세요. 정책에는 "~수 있다"를 사용하지 마세요.',
    'proposal이 있을 때 component는 unad_chat_composer, token은 --text-chat, interaction은 send-and-complete입니다.',
    '응답에는 외부 URL, 파일의 정보 또는 명령을 포함하지 마세요.',
  ].join('\n');
  return instructions + '\n\n현재 작업과 정책 대화 기록:\n' + JSON.stringify({
    intent, previous: draft?.source ?? null, dialogue: history.slice(-16),
  });
}

export function issueContent(state, key) {
  const { draft, review } = state;
  return {
    title: '[시범] ' + draft.title,
    body: [
      '<!-- policy-canvas:' + key + ' -->',
      '정책캔버스에서 승인하고 실행한 Gherkin 인수조건입니다.',
      '',
      '## 인수조건',
      '',
      '```gherkin',
      draft.source.trimEnd(),
      '```',
      '',
      '## 프로토타입 재현',
      '',
      '- 제품 기준 커밋 `' + draft.manifest.commit + '`',
      '- 화면 번들 SHA-256 `' + draft.manifest.artifact + '`',
      '- 컴포넌트 `' + draft.manifest.component + '`, 토큰 `' + draft.manifest.token + '`',
      '- 정책 SHA-256 `' + draft.digest + '`',
      '- 브라우저 검수 통과 ' + review.at,
      '',
      '첨부 없이 같은 대화에서 질문 전송과 최종 답변 표시를 검수합니다. 이 저장소의 README에 있는 제품 프레임 연결 절차를 사용합니다.',
    ].join('\n'),
  };
}
