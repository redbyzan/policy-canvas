const digest = /^[a-f0-9]{64}$/i;
const short = (value, limit) => typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null;
const stableNames = ['data-testid', 'data-id', 'data-anchor', 'name', 'aria-label', 'role'];

export const bridgeReviewLimit = 1024 * 1024;

export function parseBridgeReview(value) {
  if (value?.schemaVersion !== '1.0.0' || !value.document || !Array.isArray(value.comments)) {
    throw new Error('HTML Review Bridge에서 내보낸 review.json 파일을 선택해 주세요.');
  }
  const { contentHash, pageUrl } = value.document;
  const document = {
    contentHash: typeof contentHash === 'string' && digest.test(contentHash) ? contentHash.toLowerCase() : null,
    pageUrl: short(pageUrl, 2000),
  };
  const comments = [];
  for (const comment of value.comments) {
    if (comment?.status !== 'open' && comment?.status !== 'needs_reconfirm') continue;
    const text = typeof comment.body === 'string' && comment.body.trim();
    if (!text) continue;
    const source = comment.captureSource === 'dom_booster' && comment.status === 'open' ? comment.elementAnchor : null;
    const cssPath = short(source?.cssPath, 601);
    const anchor = cssPath && cssPath.length <= 600 && short(source.tagName, 30) ? {
      cssPath,
      stableId: short(source.stableId, 120),
      stableAttributes: Object.fromEntries(stableNames.flatMap(name => {
        const attribute = short(source.stableAttributes?.[name], 120);
        return attribute ? [[name, attribute]] : [];
      })),
      tagName: source.tagName.trim().slice(0, 30).toLowerCase(),
      textQuote: short(source.textQuote?.exact, 160),
    } : null;
    comments.push({ number: Number.isSafeInteger(comment.number) && comment.number > 0 ? comment.number : comments.length + 1,
      text, anchor });
  }
  if (!comments.length) throw new Error('이 파일에 가져올 미해결 코멘트가 없습니다.');
  return { document, comments };
}

export function matchesBridgeDocument(document, frame, projectPath, origin) {
  if (document.contentHash) return document.contentHash === frame.artifact;
  if (!document.pageUrl) return false;
  try {
    const url = new URL(document.pageUrl);
    if (url.origin !== origin) return false;
    if (url.pathname === projectPath + '/frame') return (url.searchParams.get('html') ?? url.searchParams.get('edit')) === frame.id;
    return [projectPath + '/', projectPath, projectPath + '/canvas', projectPath + '/canvas-board'].includes(url.pathname) &&
      url.searchParams.get('screen') === frame.id;
  } catch { return false; }
}

export function bridgeReviewTarget(review, comment, frame, projectPath, origin) {
  if (!review || !comment?.anchor || !frame) return null;
  const { document } = review;
  if (matchesBridgeDocument(document, frame, projectPath, origin)) return comment.anchor;
  // Bridge's desktop export can omit both identifiers for web captures. A user-initiated
  // lookup on the current screen still needs a unique path and a second element signal.
  if (!document.contentHash && !document.pageUrl &&
      (comment.anchor.textQuote || comment.anchor.stableId || Object.keys(comment.anchor.stableAttributes).length)) {
    return { ...comment.anchor, strictPath: true };
  }
  return null;
}
