// The Feature description is the reviewable source for the story and the journey.
const fields = { actor: '사용자', goal: '목표', value: '사용자 가치' };

function line(value) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!text || text.length > 350 || /[\u0000-\u001f]/.test(text)) {
    throw new Error('사용자, 이루려는 일과 얻는 가치를 구체적인 문장으로 작성해 주세요.');
  }
  return text;
}

export function normalizePolicyStory(value) {
  return Object.fromEntries(Object.keys(fields).map(key => [key, line(value?.[key])]));
}

export function normalizeStoryPlan(value) {
  const story = normalizePolicyStory(value?.story);
  if (!Array.isArray(value?.journey) || !value.journey.length) {
    throw new Error('사용자가 목표에 이르는 흐름을 작성해 주세요.');
  }
  return { story, journey: value.journey.map(line) };
}

export function policyStoryLines(story, journey) {
  return [
    ...Object.entries(fields).map(([key, label]) => '  ' + label + ' · ' + story[key]),
    ...journey.map(step => '  흐름 · ' + line(step)),
  ];
}

export function readPolicyStory(description) {
  const rows = description.split(/\r?\n/).map(row => row.trim());
  const story = Object.fromEntries(Object.entries(fields).map(([key, label]) => {
    const prefix = label + ' · ';
    return [key, rows.find(row => row.startsWith(prefix))?.slice(prefix.length)];
  }));
  if (!Object.values(story).every(Boolean)) return null;
  const journey = rows.filter(row => row.startsWith('흐름 · ')).map(row => row.slice('흐름 · '.length));
  return { story, journey };
}

export function policyStoryQuestion(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 350) : '';
}
