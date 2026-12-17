import { useLayoutEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';
import { workspacePanelTabs } from '@policy-canvas/contracts/canvas';

import type {
  WorkspaceDraftPresentation, WorkspaceShellControls, WorkspaceShellHost, WorkspaceShellNavigation, WorkspaceShellSlots, WorkspaceShellView,
} from '@policy-canvas/contracts/canvas';

type State = {
  controls: WorkspaceShellControls;
  navigation: WorkspaceShellNavigation;
  libraryNewDisabled: boolean;
  draftPresentation: WorkspaceDraftPresentation;
};

const initial: State = {
  controls: {
    overviewHidden: true,
    screenEdit: { hidden: true, disabled: false, pressed: false, label: 'AI로 화면 수정' },
    resumeEdit: { hidden: true, disabled: false, title: '' },
    reviewImport: { hidden: true, disabled: false },
    noLinkedPolicyHidden: true,
    draft: { title: '작성한 정책', status: '', approved: false, readHidden: false, disabled: false, note: '' },
    staleReview: { hidden: true },
    records: { hidden: true, previousHidden: true, historyHidden: true, historyHref: '' },
    policyActions: { editHidden: true, writeDisabled: true, sendHidden: true, sendDisabled: false },
  },
  navigation: {
    compact: false, tab: 'screen', propertiesOpen: false, policyWork: false, conversation: false,
    title: '선택한 화면', screenType: '', screenTypeHidden: false, returnChatHidden: true,
  },
  libraryNewDisabled: true,
  draftPresentation: { cardHidden: true, documentHidden: true },
};

export function mountWorkspaceShell(slots: WorkspaceShellSlots, host: WorkspaceShellHost): WorkspaceShellView {
  const store = createStore<State>(initial);
  const useControls = () => useSyncExternalStore(store.subscribe, () => store.get().controls);
  const useNavigation = () => useSyncExternalStore(store.subscribe, () => store.get().navigation);
  const useDraft = () => useSyncExternalStore(store.subscribe, () => store.get().draftPresentation);

  // The panels host independently mounted controls. Project shell visibility onto
  // the existing nodes so their dialogs, scroll positions and focus are retained.
  function HostEffects() {
    const { overviewHidden } = useControls();
    const { cardHidden } = useDraft();
    const { tab, compact, propertiesOpen, policyWork, conversation } = useNavigation();
    useLayoutEffect(() => {
      for (const panel of workspacePanelTabs) host.panels[panel].hidden = panel !== tab;
    }, [tab]);
    useLayoutEffect(() => { host.overview.hidden = overviewHidden; }, [overviewHidden]);
    useLayoutEffect(() => { host.draftCard.hidden = cardHidden; }, [cardHidden]);
    useLayoutEffect(() => { host.documentBody.toggleAttribute('data-compact', compact); }, [compact]);
    useLayoutEffect(() => { host.workspace.toggleAttribute('data-properties', propertiesOpen); }, [propertiesOpen]);
    useLayoutEffect(() => { host.workspace.toggleAttribute('data-policy-work', policyWork); }, [policyWork]);
    useLayoutEffect(() => { host.inspector.toggleAttribute('data-conversation', conversation); }, [conversation]);
    return null;
  }

  function Toolbar() {
    const { screenEdit, resumeEdit, reviewImport } = useControls();
    return <>
      <button id="edit-screen" type="button" className="secondary" aria-pressed={screenEdit.pressed}
        hidden={screenEdit.hidden} disabled={screenEdit.disabled}>{screenEdit.label}</button>
      <button id="resume-screen-edit" type="button" className="primary" hidden={resumeEdit.hidden}
        disabled={resumeEdit.disabled} title={resumeEdit.title}>수정 이어가기</button>
      <button id="review-bridge-import" type="button" className="tool" hidden={reviewImport.hidden}
        disabled={reviewImport.disabled}>검토 가져오기</button>
    </>;
  }

  function LibraryNew() {
    return <button type="button" className="primary" id="conversation-library-new"
      disabled={useSyncExternalStore(store.subscribe, () => store.get().libraryNewDisabled)}>새 대화</button>;
  }

  function ReturnChat() {
    return <button type="button" className="tool" id="conversation-library-return-chat"
      hidden={useNavigation().returnChatHidden}>대화로 돌아가기</button>;
  }

  function Heading() {
    const navigation = useNavigation();
    return <>
      <HostEffects />
      <p id="screen-type" className="eyebrow" hidden={navigation.screenTypeHidden || undefined}>{navigation.screenType}</p>
      <h1 id="screen-title" tabIndex={-1}>{navigation.title}</h1>
    </>;
  }

  function StaleReview() {
    const { hidden, current } = useControls().staleReview;
    return <div className="section" id="policy-link-change" hidden={hidden}>
      <p role="status">이 링크가 가리키는 정책 버전이 바뀌었습니다.</p>
      <a id="current-version-link" className="secondary" hidden={!current} href={current?.href}>{current?.label ?? '현재 버전 검토'}</a>
    </div>;
  }

  function NoLinkedPolicy() {
    return <p id="no-linked-policy" className="screen-notes" hidden={useControls().noLinkedPolicyHidden}>
      이 화면에 연결된 정책이 없습니다.
    </p>;
  }

  function DraftHeading() {
    const { draft } = useControls();
    return <>
      <p className="policy-card-status" id="policy-status" data-approved={draft.approved ? '' : undefined}>{draft.status}</p>
      <h2 id="draft-policy-title">{draft.title}</h2>
    </>;
  }

  function ReadDraft() {
    const { draft } = useControls();
    const { documentHidden } = useDraft();
    return <>
      <button type="button" id="read-draft" className="secondary policy-document-button" aria-haspopup="dialog"
        hidden={draft.readHidden} disabled={draft.disabled}>승인할 정책 보기</button>
      <button type="button" id="open-draft-policy-document" className="secondary policy-document-button"
        aria-haspopup="dialog" hidden={documentHidden}>정책 내용 보기</button>
    </>;
  }

  function DraftNote() {
    return <p id="review-note">{useControls().draft.note}</p>;
  }

  /** `#previous-source` is mounted by a controller: React renders it childless and never writes its content. */
  function Records() {
    const { records } = useControls();
    return <details className="policy-utility" id="policy-records" hidden={records.hidden}>
      <summary>정책 기록 및 개발 요청</summary>
      <details id="previous" hidden={records.previousHidden}>
        <summary>이전 정책 내용</summary>
        <div id="previous-source" className="policy-document-content"></div>
      </details>
      <div className="policy-card-actions">
        <a id="review-history" hidden={records.historyHidden} href={records.historyHref || undefined}>승인 기록 보기</a>
      </div>
    </details>;
  }

  function PolicyActions() {
    const actions = useControls().policyActions;
    return <>
      <button type="button" id="send-development-request" className="secondary" aria-haspopup="dialog"
        hidden={actions.sendHidden} disabled={actions.sendDisabled}>개발 요청</button>
      <button type="button" id="edit-policy-draft" className="secondary" hidden={actions.editHidden}>초안 수정</button>
      <button type="button" id="write-with-ai" className="secondary" disabled={actions.writeDisabled}>AI와 정책 작성</button>
      <button type="button" id="write-manually" disabled={actions.writeDisabled}>직접 초안 작성</button>
    </>;
  }

  flushSync(() => {
    createRoot(slots.toolbar).render(<Toolbar />);
    createRoot(slots.libraryNew).render(<LibraryNew />);
    createRoot(slots.returnChat).render(<ReturnChat />);
    createRoot(slots.heading).render(<Heading />);
    createRoot(slots.staleReview).render(<StaleReview />);
    createRoot(slots.noLinkedPolicy).render(<NoLinkedPolicy />);
    createRoot(slots.draftHeading).render(<DraftHeading />);
    createRoot(slots.readDraft).render(<ReadDraft />);
    createRoot(slots.draftNote).render(<DraftNote />);
    createRoot(slots.records).render(<Records />);
    createRoot(slots.policyActions).render(<PolicyActions />);
  });

  return {
    setControls(controls) { store.set({ controls }); },
    setNavigation(navigation) { store.set({ navigation: { ...store.get().navigation, ...navigation } }); },
    setLibraryNewDisabled(libraryNewDisabled) { store.set({ libraryNewDisabled }); },
    setDraftPresentation(draftPresentation) { store.set({ draftPresentation }); },
  };
}
