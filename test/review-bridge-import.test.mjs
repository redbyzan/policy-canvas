import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bridgeReviewTarget, matchesBridgeDocument, parseBridgeReview } from '../lib/review-bridge-import.mjs';

const artifact = 'a'.repeat(64);
const frame = { id: 'login', artifact };
const projectPath = '/p/fixture';
const origin = 'http://127.0.0.1:18579';
const openComment = {
  number: 1, status: 'open', captureSource: 'dom_booster', body: '로그인 버튼을 더 크게 바꿔 주세요.',
  elementAnchor: { cssPath: 'main > form > button.primary', tagName: 'button', stableId: 'sign-in',
    stableAttributes: { 'data-testid': 'submit', onclick: 'ignored' }, textQuote: { exact: '로그인' } },
};

test('HTML Review Bridge v1 imports actionable comments and usable element anchors', () => {
  const source = parseBridgeReview({ schemaVersion: '1.0.0', document: { contentHash: artifact.toUpperCase() },
    comments: [openComment, { ...openComment, status: 'resolved' },
      { ...openComment, number: 3, captureSource: 'screen_overlay' },
      { ...openComment, number: 4, status: 'needs_reconfirm' }] });
  assert.equal(source.document.contentHash, artifact);
  assert.deepEqual(source.comments.map(({ number, anchor }) => [number, anchor]), [[1, {
    cssPath: 'main > form > button.primary', tagName: 'button', stableId: 'sign-in',
    stableAttributes: { 'data-testid': 'submit' }, textQuote: '로그인',
  }], [3, null], [4, null]]);
});

test('HTML Review Bridge document identity controls automatic area selection', () => {
  const pageUrl = origin + projectPath + '/frame?html=login';
  assert.equal(matchesBridgeDocument({ contentHash: artifact, pageUrl: 'file:///test.html' }, frame, projectPath, origin), true);
  assert.equal(matchesBridgeDocument({ contentHash: 'b'.repeat(64), pageUrl }, frame, projectPath, origin), false);
  assert.equal(matchesBridgeDocument({ pageUrl }, frame, projectPath, origin), true);
  assert.equal(matchesBridgeDocument({ pageUrl: origin + projectPath + '/?screen=login' }, frame, projectPath, origin), true);
  assert.equal(matchesBridgeDocument({ pageUrl: origin + projectPath + '/canvas?screen=login' }, frame, projectPath, origin), true);
  assert.equal(matchesBridgeDocument({ pageUrl: origin + projectPath + '/canvas?screen=home' }, frame, projectPath, origin), false);
  assert.equal(matchesBridgeDocument({ pageUrl: origin + projectPath + '/?screen=home' }, frame, projectPath, origin), false);
  assert.equal(matchesBridgeDocument({ pageUrl: origin + '/p/other/frame?html=login' }, frame, projectPath, origin), false);
  assert.equal(matchesBridgeDocument({ pageUrl: 'https://other.example' + projectPath + '/frame?html=login' }, frame, projectPath, origin), false);
});

test('HTML Review Bridge import rejects unrelated files and reviews with no open comments', () => {
  assert.throws(() => parseBridgeReview({ schemaVersion: '9.0.0', document: {}, comments: [openComment] }), /review.json/);
  assert.throws(() => parseBridgeReview({ schemaVersion: '1.0.0', document: {}, comments: [{ ...openComment, status: 'dismissed' }] }),
    /미해결 코멘트/);
});

test('web captures without document identity can be located explicitly on the current screen', () => {
  const review = parseBridgeReview({ schemaVersion: '1.0.0', document: {}, comments: [openComment] });
  const [comment] = review.comments;
  assert.deepEqual(bridgeReviewTarget(review, comment, frame, projectPath, origin), { ...comment.anchor, strictPath: true });
  const unrelated = { ...review, document: { contentHash: 'b'.repeat(64) } };
  assert.equal(bridgeReviewTarget(unrelated, comment, frame, projectPath, origin), null);
  const pathOnly = { ...comment, anchor: { ...comment.anchor, textQuote: null, stableId: null, stableAttributes: {} } };
  assert.equal(bridgeReviewTarget(review, pathOnly, frame, projectPath, origin), null);
});
