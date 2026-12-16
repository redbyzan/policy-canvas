import { useLayoutEffect, useRef, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

export type ManualAreaValueId =
  | 'text' | 'font-size' | 'font-weight' | 'text-align'
  | 'width' | 'height' | 'width-px' | 'height-px'
  | 'move-x' | 'move-y' | 'align-self' | 'left' | 'top'
  | 'background' | 'foreground' | 'border-radius'
  | 'padding-inline' | 'padding-block' | 'padding-top' | 'padding-bottom' | 'padding-left' | 'padding-right'
  | 'border-style' | 'border-width' | 'border-color'
  | 'gap' | 'align' | 'distribution';
export type ManualAreaHiddenId =
  | 'text-field' | 'resize-hint' | 'position' | 'pinned-position' | 'align-self-field'
  | 'layout' | 'enable' | 'layout-fields' | 'direction' | 'wrap-field' | 'reorder-hint';
export type ManualAreaColorName = 'background' | 'foreground' | 'border-color';
export type ManualAreaValue = string | number;
export type ManualAreaColorTokens = {
  /** Selected token (e.g. `--brand`) or '' for the disabled placeholder. */
  selected: string;
  /** Token keys (with leading `--`); labels are the key without it. */
  options: string[];
};
export type ManualAreaView = {
  /** Visibility of the #area-edit-fields root. */
  visible: boolean;
  /** Disables the whole #area-edit-inputs fieldset. */
  locked: boolean;
  values: Record<ManualAreaValueId, ManualAreaValue>;
  hidden: Record<ManualAreaHiddenId, boolean>;
  wrap: boolean;
  /** Current flex-direction; the matching direction button gets aria-pressed="true". */
  direction: string | undefined;
  alignLabel: string;
  distributionLabel: string;
  /** Spacing tokens for the #area-edit-gaps datalist. */
  gaps: number[];
  colors: Record<ManualAreaColorName, ManualAreaColorTokens>;
  /** Translate input placeholders (shown when the value is not a plain px offset). */
  placeholders: { x: string; y: string };
  /** Hides the "현재 설정" option of the width/height selects once a mode is known. */
  autoOptionHidden: { width: boolean; height: boolean };
};
export type ManualAreaPatch = Partial<Omit<ManualAreaView, 'values' | 'hidden' | 'colors' | 'autoOptionHidden' | 'placeholders'>> & {
  values?: Partial<ManualAreaView['values']>;
  hidden?: Partial<ManualAreaView['hidden']>;
  colors?: Partial<ManualAreaView['colors']>;
  autoOptionHidden?: Partial<ManualAreaView['autoOptionHidden']>;
  placeholders?: Partial<ManualAreaView['placeholders']>;
};

const hiddenIds: ManualAreaHiddenId[] = [
  'text-field', 'resize-hint', 'position', 'pinned-position', 'align-self-field',
  'layout', 'enable', 'layout-fields', 'direction', 'wrap-field', 'reorder-hint',
];
const valueIds: ManualAreaValueId[] = [
  'text', 'font-size', 'font-weight', 'text-align', 'width', 'height', 'width-px', 'height-px',
  'move-x', 'move-y', 'align-self', 'left', 'top', 'background', 'foreground', 'border-radius',
  'padding-inline', 'padding-block', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border-style', 'border-width', 'border-color', 'gap', 'align', 'distribution',
];
// Same initial state as the static markup: only these start visible.
const initiallyVisible: ManualAreaHiddenId[] = ['text-field', 'enable', 'direction', 'wrap-field'];

function initialView(): ManualAreaView {
  const color = (): ManualAreaColorTokens => ({ selected: '', options: [] });
  return {
    visible: false, locked: false,
    values: Object.fromEntries(valueIds.map(id => [id, id === 'align' || id === 'distribution' ? 'normal' : id === 'align-self' ? 'auto' : ''])) as ManualAreaView['values'],
    hidden: Object.fromEntries(hiddenIds.map(id => [id, !initiallyVisible.includes(id)])) as ManualAreaView['hidden'],
    wrap: false, direction: undefined, alignLabel: '정렬', distributionLabel: '요소 배치', gaps: [],
    colors: { background: color(), foreground: color(), 'border-color': color() },
    placeholders: { x: '', y: '' },
    autoOptionHidden: { width: false, height: false },
  };
}

function merge(view: ManualAreaView, patch: ManualAreaPatch): ManualAreaView {
  const { values, hidden, colors, autoOptionHidden, placeholders, ...rest } = patch;
  return {
    ...view, ...rest,
    values: values ? { ...view.values, ...values } as ManualAreaView['values'] : view.values,
    hidden: hidden ? { ...view.hidden, ...hidden } as ManualAreaView['hidden'] : view.hidden,
    colors: colors ? { ...view.colors, ...colors } as ManualAreaView['colors'] : view.colors,
    autoOptionHidden: autoOptionHidden ? { ...view.autoOptionHidden, ...autoOptionHidden } : view.autoOptionHidden,
    placeholders: placeholders ? { ...view.placeholders, ...placeholders } : view.placeholders,
  };
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Applies a value imperatively, like the old setEditField: a focused control keeps what the user is typing
 * unless `force` is set. Runs after every render so a blurred control is re-synchronized on the next view update.
 */
function useSynced<T extends Control>(value: ManualAreaValue, force = false) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const control = ref.current;
    if (!control) return;
    if (force ? control.value !== String(value) : control.ownerDocument.activeElement !== control && control.value !== String(value)) {
      control.value = String(value);
    }
  });
  return ref;
}

type Props = { view: ManualAreaView };
const text = (view: ManualAreaView, id: ManualAreaValueId) => view.values[id];

function NumberInput({ view, id, ...attrs }: Props & { id: ManualAreaValueId } & Omit<ComponentPropsWithoutRef<'input'>, 'id' | 'type'>) {
  const ref = useSynced<HTMLInputElement>(text(view, id));
  return <input ref={ref} id={`area-edit-${id}`} type="number" {...attrs} />;
}

function Select({ view, id, force, children, ...attrs }: Props & { id: ManualAreaValueId; force?: boolean; children: ReactNode } & Omit<ComponentPropsWithoutRef<'select'>, 'id'>) {
  const ref = useSynced<HTMLSelectElement>(text(view, id), force);
  return <select ref={ref} id={`area-edit-${id}`} {...attrs}>{children}</select>;
}

function ColorPair({ view, name, label, property, style }: Props & { name: ManualAreaColorName; label: string; property: string; style: string }) {
  const color = useSynced<HTMLInputElement>(text(view, name));
  const { selected, options } = view.colors[name];
  const picker = useSynced<HTMLSelectElement>(selected);
  return <div className="area-edit-color">
    <input ref={color} id={`area-edit-${name}`} type="color" data-style={style} />
    <select ref={picker} id={`area-edit-${name}-token`} aria-label={label} data-token={property} data-choices={options.join(',')}>
      <option value="" disabled>{options.length ? '색상 토큰' : '사용할 색상 토큰 없음'}</option>
      {options.map(key => <option key={key} value={key}>{key.slice(2)}</option>)}
    </select>
  </div>;
}

function Px() { return <span>px</span>; }

function SizeAxis({ view, axis, label }: Props & { axis: 'width' | 'height'; label: string }) {
  const px = `${axis}-px` as const;
  return <div className="area-edit-size">
    <label htmlFor={`area-edit-${axis}`}>{label}</label>
    <Select view={view} id={axis} force data-axis={axis}>
      <option value="" hidden={view.autoOptionHidden[axis]}>현재 설정</option>
      <option value="fit-content">내용에 맞춤</option><option value="100%">공간 채움</option><option value="fixed">크기 지정</option>
    </Select>
    <div className="area-edit-number">
      <NumberInput view={view} id={px} min="1" max="4096" aria-label={`${label === '너비' ? '너비' : '높이'} 픽셀`} data-size={axis} /><Px />
    </div>
  </div>;
}

function Gap({ view, id, label }: Props & { id: ManualAreaValueId; label: string }) {
  return <label>{label} <span className="area-edit-number">
    <NumberInput view={view} id={id} min="0" max="4096" data-length={id} list="area-edit-gaps" /><Px />
  </span></label>;
}

function ManualFields({ store }: { store: ReturnType<typeof createStore<ManualAreaView>> }) {
  const view = useSyncExternalStore(store.subscribe, store.get);
  const hidden = view.hidden;
  const textRef = useSynced<HTMLTextAreaElement>(text(view, 'text'));
  const wrapRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (wrapRef.current) wrapRef.current.checked = view.wrap; });

  return <>
    <fieldset id="area-edit-inputs" disabled={view.locked}>
      <section id="area-edit-text-field" className="area-edit-block" hidden={hidden['text-field']}>
        <label className="area-edit-text-label" htmlFor="area-edit-text">문구</label>
        <textarea ref={textRef} id="area-edit-text" rows={2} maxLength={1000} />
        <details className="area-edit-more">
          <summary>글자 모양</summary>
          <div className="area-edit-pair">
            <label>글자 크기 <span className="area-edit-number">
              <NumberInput view={view} id="font-size" min="8" max="160" data-length="font-size" /><Px />
            </span></label>
            <label>굵기 <Select view={view} id="font-weight" data-style="font-weight">
              <option value="">현재 설정</option><option value="400">보통</option><option value="500">중간</option><option value="600">약간 굵게</option><option value="700">굵게</option>
            </Select></label>
          </div>
          <label className="area-edit-text-align-label">문구 정렬
            <Select view={view} id="text-align" data-style="text-align">
              <option value="">현재 설정</option><option value="start">시작</option><option value="center">가운데</option><option value="end">끝</option>
            </Select>
          </label>
        </details>
      </section>

      <section className="area-edit-block" aria-labelledby="area-edit-size">
        <h3 id="area-edit-size">크기</h3>
        <div className="area-edit-pair">
          <SizeAxis view={view} axis="width" label="너비" />
          <SizeAxis view={view} axis="height" label="높이" />
        </div>
        <p className="screen-notes" id="area-edit-resize-hint" hidden={hidden['resize-hint']}>선택 테두리의 모서리를 끌어서 크기를 바꿀 수도 있습니다.</p>
      </section>

      <details id="area-edit-position" className="area-edit-block" hidden={hidden.position}>
        <summary>위치</summary>
        <div className="area-edit-appearance">
          <div className="area-edit-pair">
            <label>가로 이동 <span className="area-edit-number">
              <NumberInput view={view} id="move-x" min="-4096" max="4096" step="any" data-translate-axis="0" placeholder={view.placeholders.x} /><Px />
            </span></label>
            <label>세로 이동 <span className="area-edit-number">
              <NumberInput view={view} id="move-y" min="-4096" max="4096" step="any" data-translate-axis="1" placeholder={view.placeholders.y} /><Px />
            </span></label>
          </div>
          <p className="screen-notes">캔버스에서 선택한 요소를 직접 끌어서 이동할 수 있습니다.</p>
          <label id="area-edit-align-self-field" hidden={hidden['align-self-field']}>상위 영역 안에서 정렬
            <Select view={view} id="align-self" data-style="align-self">
              <option value="auto">상위 영역 설정 따르기</option><option value="start">시작</option>
              <option value="center">가운데</option><option value="end">끝</option><option value="stretch">채우기</option>
            </Select>
          </label>
          <div id="area-edit-pinned-position" className="area-edit-pair" hidden={hidden['pinned-position']}>
            <label>왼쪽에서 <span className="area-edit-number">
              <NumberInput view={view} id="left" min="-4096" max="4096" data-length="left" /><Px />
            </span></label>
            <label>위에서 <span className="area-edit-number">
              <NumberInput view={view} id="top" min="-4096" max="4096" data-length="top" /><Px />
            </span></label>
          </div>
        </div>
      </details>

      <details id="area-edit-appearance" className="area-edit-block">
        <summary>모양과 여백</summary>
        <div className="area-edit-appearance">
          <div className="area-edit-pair">
            <div><label htmlFor="area-edit-background">배경색</label>
              <ColorPair view={view} name="background" label="배경색 디자인 토큰" property="background-color" style="background-color" />
            </div>
            <div><label htmlFor="area-edit-foreground">글자색</label>
              <ColorPair view={view} name="foreground" label="글자색 디자인 토큰" property="color" style="color" />
            </div>
          </div>
          <label className="area-edit-radius">모서리 둥글기 <span className="area-edit-number">
            <NumberInput view={view} id="border-radius" min="0" max="4096" data-length="border-radius" /><Px />
          </span></label>
          <div className="area-edit-pair">
            <Gap view={view} id="padding-inline" label="좌우 안쪽 여백" />
            <Gap view={view} id="padding-block" label="위아래 안쪽 여백" />
          </div>
          <details className="area-edit-more">
            <summary>네 방향 여백 따로 설정</summary>
            <div className="area-edit-pair">
              <Gap view={view} id="padding-top" label="위" />
              <Gap view={view} id="padding-bottom" label="아래" />
              <Gap view={view} id="padding-left" label="왼쪽" />
              <Gap view={view} id="padding-right" label="오른쪽" />
            </div>
          </details>
        </div>
      </details>

      <details id="area-edit-border" className="area-edit-block">
        <summary>테두리</summary>
        <div className="area-edit-appearance">
          <div className="area-edit-pair">
            <label>선 모양
              <Select view={view} id="border-style" data-border-style="">
                <option value="">현재 설정</option><option value="none">없음</option><option value="solid">실선</option>
                <option value="dashed">파선</option><option value="dotted">점선</option><option value="double">이중선</option>
              </Select>
            </label>
            <label>굵기 <span className="area-edit-number">
              <NumberInput view={view} id="border-width" min="0" max="128" data-length="border-width" /><Px />
            </span></label>
          </div>
          <div>
            <label htmlFor="area-edit-border-color">테두리 색상</label>
            <ColorPair view={view} name="border-color" label="테두리 색상 디자인 토큰" property="border-color" style="border-color" />
          </div>
        </div>
      </details>

      <section id="area-edit-layout" className="area-edit-block" aria-labelledby="area-edit-layout-title" hidden={hidden.layout}>
        <div className="area-edit-heading">
          <h3 id="area-edit-layout-title">자동 배치</h3>
          <button type="button" id="area-edit-enable" className="secondary" hidden={hidden.enable}>켜기</button>
        </div>
        <div id="area-edit-layout-fields" hidden={hidden['layout-fields']}>
          <div id="area-edit-direction" className="area-edit-direction" role="group" aria-label="요소를 놓는 방향" hidden={hidden.direction}>
            <button type="button" data-style="flex-direction" value="column" aria-pressed={view.direction === 'column'}>↓ 세로</button>
            <button type="button" data-style="flex-direction" value="row" aria-pressed={view.direction === 'row'}>→ 가로</button>
          </div>
          <div className="area-edit-pair">
            <Gap view={view} id="gap" label="요소 사이 간격" />
            <label><span id="area-edit-align-label">{view.alignLabel}</span>
              <Select view={view} id="align" data-style="align-items">
                <option value="normal">기본</option><option value="start">시작</option><option value="center">가운데</option><option value="end">끝</option><option value="stretch">채우기</option>
              </Select>
            </label>
          </div>
          <label id="area-edit-wrap-field" className="area-edit-check" hidden={hidden['wrap-field']}>
            <input ref={wrapRef} id="area-edit-wrap" type="checkbox" /> 공간이 부족하면 줄바꿈
          </label>
          <details className="area-edit-more">
            <summary>요소를 모으는 위치</summary>
            <label><span id="area-edit-distribution-label">{view.distributionLabel}</span>
              <Select view={view} id="distribution" data-style="justify-content">
                <option value="normal">기본</option><option value="start">시작에 모으기</option><option value="center">가운데에 모으기</option><option value="end">끝에 모으기</option><option value="space-between">양끝까지 펼치기</option>
              </Select>
            </label>
          </details>
        </div>
        <p id="area-edit-layout-hint" className="screen-notes">문구나 크기가 바뀌면 주변 요소도 함께 옮겨집니다.</p>
        <p id="area-edit-reorder-hint" className="screen-notes" hidden={hidden['reorder-hint']}>이 영역 안에서 요소를 직접 끌어 순서를 바꾸세요. 요소에 키보드 초점을 두고 방향키로도 순서를 바꿀 수 있습니다.</p>
      </section>
    </fieldset>
    <datalist id="area-edit-gaps" data-values={view.gaps.join(',')}>
      {view.gaps.map(value => <option key={value} value={String(value)} />)}
    </datalist>
  </>;
}

/**
 * Renders the manual area-edit controls into the stable #area-edit-fields root. All element ids, data-* keys and
 * labels are unchanged, so the controller can keep native input/change/focusout delegation on `host`.
 * Controls are uncontrolled; `render` applies values synchronously (flushSync) like the old setEditField.
 */
export function mountManualAreaFields(host: HTMLElement) {
  const store = createStore(initialView());
  host.hidden = !store.get().visible;
  const root = createRoot(host);
  flushSync(() => root.render(<ManualFields store={store} />));
  return {
    render(patch: ManualAreaPatch) {
      const next = merge(store.get(), patch);
      host.hidden = !next.visible;
      store.set(next);
    },
  };
}
