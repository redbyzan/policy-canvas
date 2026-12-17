import { readCanvasRoute } from './canvas-routes.js';
import { readStartScreen, saveStartScreen, startScreenPath } from './start-preference.js';

const { projectUrl } = readCanvasRoute(location);
const chooser = document.getElementById('start-chooser')!;

function openStartScreen() {
  const destination = location.hash ? '/canvas' + location.hash : startScreenPath(readStartScreen());
  if (destination) {
    location.replace(projectUrl(destination));
    return;
  }
  chooser.hidden = false;
}

for (const button of chooser.querySelectorAll<HTMLButtonElement>('[data-start]')) {
  button.addEventListener('click', () => {
    const preference = button.dataset.start;
    const path = startScreenPath(preference);
    if (!path) return;
    saveStartScreen(preference);
    location.replace(projectUrl(path));
  });
}

window.addEventListener('pageshow', event => {
  if (event.persisted) openStartScreen();
});
openStartScreen();
