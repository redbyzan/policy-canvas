export type NavigationTab = 'screen' | 'policy' | 'prototype' | 'ai';
export type NavigationView = {
  zoom: string;
  screensOpen: boolean;
  screensDisabled: boolean;
  fitDisabled: boolean;
  canvasViewDisabled: boolean;
  screenTabLabel: string;
  reviewOpen: boolean;
  reviewDisabled: boolean;
  chatOpen: boolean;
  chatDisabled: boolean;
  chatLabel: string;
  chatTabLabel: string;
  closeLabel: string;
  tab: NavigationTab;
};
export type NavigationActions = {
  screens: () => void;
  zoom: (increment: -1 | 1) => void;
  arrange: () => void;
  fit: (target: 'all' | 'selected') => void;
  chat: () => void;
  review: () => void;
  close: () => void;
  tab: (tab: NavigationTab) => void;
};

export type NavigationSlots = {
  view: HTMLElement; arrange: HTMLElement; work: HTMLElement; close: HTMLElement; tabs: HTMLElement;
};
export declare function mountCanvasNavigation(slots: NavigationSlots, actions: NavigationActions): {
  set: (patch: Partial<NavigationView>) => void;
  isChatOpen: () => boolean;
  focus: (button: 'screens' | 'chat' | 'review') => void;
};

export type ChatPosition = { key: string; end: true } | { key: string; message: Element; offset: number };
