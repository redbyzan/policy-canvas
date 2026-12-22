import { isHtmlAreaPatch, type HtmlAreaChange, type HtmlAreaPatch,
  type RepeatedAreaCandidate } from '../../../../lib/composer-edit.mjs';

export function repeatedAreaPreview(
  current: HtmlAreaPatch | undefined,
  patch: HtmlAreaPatch,
  target: string | null,
  candidate: RepeatedAreaCandidate,
  change: HtmlAreaChange | undefined,
): { preview?: HtmlAreaPatch; unchanged?: true } {
  const { scope, primary, editableText, childCount } = candidate;
  if (!scope || !change || change.text !== undefined && !editableText ||
      change.childOrder && change.childOrder.length !== childCount) return {};
  const before = target === null ? current : current?.nearby?.[target];
  const properties = Object.keys(change.styles);
  function overwritten(property: string) {
    return properties.some(name => name === property || name === 'all' ||
      property.startsWith(name + '-') || name.startsWith(property + '-'));
  }
  const beforeStyles = Object.entries(before?.styles ?? {});
  const keep: HtmlAreaChange = {
    styles: Object.fromEntries(beforeStyles.filter(([key]) => !overwritten(key))),
    ...(before?.text !== undefined && change.text === undefined && { text: before.text }),
    ...(before?.childOrder && !change.childOrder && { childOrder: before.childOrder }),
  };
  const fallback: HtmlAreaChange = {
    styles: Object.fromEntries(beforeStyles.filter(([key]) => overwritten(key))),
    ...(before?.text !== undefined && change.text !== undefined && { text: before.text }),
    ...(before?.childOrder && change.childOrder && { childOrder: before.childOrder }),
  };

  const groups = patch.repeated ?? [];
  const last = groups.slice().reverse().find(group => JSON.stringify(group.scope) === JSON.stringify(scope));
  const orderMatches = (before: number[] | undefined) => JSON.stringify(before) === JSON.stringify(change.childOrder);
  const alreadyShared = last &&
    Object.entries(change.styles).every(([name, value]) => last.change.styles[name] === value) &&
    Object.entries(fallback.styles).every(([name, value]) => change.styles[name] === value) &&
    (change.text === undefined || change.text === last.change.text && (fallback.text === undefined || fallback.text === change.text)) &&
    (!change.childOrder || orderMatches(last.change.childOrder) && (!fallback.childOrder || orderMatches(fallback.childOrder)));
  if (alreadyShared) return { unchanged: true };
  const hasFallback = isHtmlAreaPatch(fallback);
  const nearby = { ...patch.nearby };
  if (target !== null) {
    if (isHtmlAreaPatch(keep)) nearby[target] = keep;
    else delete nearby[target];
  }
  const next: HtmlAreaPatch = {
    ...(target === null ? keep : { styles: patch.styles,
      ...(patch.text !== undefined && { text: patch.text }), ...(patch.childOrder && { childOrder: patch.childOrder }) }),
    ...(Object.keys(nearby).length && { nearby }),
    ...(patch.interaction && { interaction: patch.interaction }),
    repeated: [...groups, { scope, primary, change, ...(hasFallback && { primaryFallback: fallback }) }],
  };
  return isHtmlAreaPatch(next) ? { preview: next } : {};
}

export function describeScope(candidate: RepeatedAreaCandidate, target: string, supportsAll: boolean) {
  const labels = supportsAll ? candidate.labels : candidate.labels.slice(0, 3);
  const list = labels.join(', ') + (candidate.count > labels.length ? ' 등' : '');
  const group = `같은 섹션 ${candidate.count}곳(${list})에 ${target} 영역이 있습니다.`;
  return group + (supportsAll
    ? ' 선택한 곳만 수정할까요, 같은 섹션에도 함께 적용할까요?'
    : ' 모든 섹션에 같은 변경을 적용할 수 있는지 확인되지 않았습니다. 선택한 곳만 수정할까요?');
}
