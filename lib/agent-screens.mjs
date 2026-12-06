import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from './policy.mjs';

const idPattern = /^agent-(pc|phone)-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sha256Pattern = /^[a-f0-9]{64}$/;
const commitPattern = /^[a-f0-9]{40}$/;
const emptyImage = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function addImage(images, frame, filename, bytes, type) {
  images.set(filename, { bytes, type });
  frame.imageUrl = '/agent-screens/' + filename;
  frame.image = emptyImage;
}

export function attachAgentScreens(board, root) {
  const folder = resolve(root, 'agent-screens');
  let index;
  try {
    index = JSON.parse(readFileSync(resolve(folder, 'index.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { board, images: new Map(), inventory: null };
    throw error;
  }
  if (!commitPattern.test(index.commit) || !Array.isArray(index.frames) || !index.frames.length) {
    throw new Error('제품 화면 목록의 출처를 확인해 주세요.');
  }
  const embedded = /<script type="application\/json" id="policy-canvas-data">([^<]*)<\/script>/.exec(board);
  if (!embedded) throw new Error('Canvas artboards missing');
  const data = JSON.parse(embedded[1]);
  const policyIds = new Set(data.policies.map(rule => rule.id));
  const docs = index.policies;
  if (!commitPattern.test(docs?.commit) || !Array.isArray(docs.documents) || !Array.isArray(docs.unlinked)) {
    throw new Error('등록 정책 출처를 확인해 주세요.');
  }
  for (const rule of docs.documents) {
    const { id, title, markdown, source, status } = rule;
    if (!/^registry:[a-z0-9.-]+$/.test(id) || policyIds.has(id) || typeof title !== 'string' ||
        !title.trim() || typeof markdown !== 'string' || !markdown.trim() || status !== '등록 정책' ||
        !/^unad-agent\/policies(?:\/[a-z0-9-]+)+\.feature\.md$/.test(source)) {
      throw new Error('등록 정책의 원문 메타데이터를 확인해 주세요.');
    }
    policyIds.add(id);
    data.policies.push({ id, title, markdown, source, status, scenarios: [] });
  }
  const frames = new Set(data.frames.map(frame => frame.id));
  const images = new Map();
  for (const frame of data.frames) {
    const image = /^data:image\/png;base64,([a-z0-9+/=]+)$/i.exec(frame.image);
    if (!/^[a-z0-9-]+$/.test(frame.id) || !image) throw new Error('기존 화면 이미지 형식을 확인해 주세요.');
    addImage(images, frame, frame.id + '.png', Buffer.from(image[1], 'base64'), 'image/png');
  }
  for (const frame of index.frames) {
    const { id, title, surface, device, notes, width, height, policyIds: links, sha256, component } = frame;
    if (!idPattern.test(id) || frames.has(id) || ![title, surface, device, notes].every(s => typeof s === 'string' && s.trim()) ||
        ![width, height].every(n => Number.isInteger(n) && n >= 100 && n <= 2400) ||
        !Array.isArray(links) || links.some(link => !policyIds.has(link)) || !sha256Pattern.test(sha256)) {
      throw new Error('등록한 화면 설명과 정책 연결을 확인해 주세요.');
    }
    const file = readFileSync(resolve(folder, id + '.webp'));
    if (file.toString('ascii', 0, 4) !== 'RIFF' || file.toString('ascii', 8, 12) !== 'WEBP' || hash(file) !== sha256) {
      throw new Error('제품 화면 이미지와 지문이 일치하지 않습니다.');
    }
    frames.add(id);
    const screen = { id, title, surface, device, notes, width, height, policyIds: links, component, commit: index.commit, artifact: sha256, capture: true };
    addImage(images, screen, id + '.webp', file, 'image/webp');
    data.frames.push(screen);
  }
  const next = JSON.stringify(data).replaceAll('<', '\\u003c');
  return {
    board: board.replace("img-src data: blob:;", "img-src 'self' data: blob:;")
      .replace(embedded[0], () => embedded[0].replace(embedded[1], () => next)),
    images,
    inventory: { commit: index.commit, policyCommit: docs.commit, screens: index.frames.length, total: frames.size,
      registeredPolicies: docs.documents.length, registeredWithoutScreen: docs.unlinked,
      withoutPolicy: data.frames.filter(frame => !frame.policyIds.length).length },
  };
}
