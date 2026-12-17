const storageKey = 'policy-canvas.start-screen';
const destinations = { conversations: '/conversations', canvas: '/canvas' } as const;
type StartScreen = keyof typeof destinations;

function isStartScreen(value: unknown): value is StartScreen {
  return typeof value === 'string' && Object.hasOwn(destinations, value);
}

export function startScreenPath(preference: unknown) {
  if (isStartScreen(preference)) return destinations[preference];
}

export function readStartScreen() {
  try {
    const preference = localStorage.getItem(storageKey);
    if (isStartScreen(preference)) return preference;
  } catch { /* The start screen remains usable without browser storage. */ }
}

export function saveStartScreen(preference: unknown) {
  if (!isStartScreen(preference)) return false;
  try {
    localStorage.setItem(storageKey, preference);
    return true;
  } catch {
    return false;
  }
}
