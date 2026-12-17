// Serialized into the board page with toString(): it may use only its own locals and browser globals.
function installBoardCamera(): void {
  const v = document.getElementById('policy-canvas-viewport') as HTMLElement;
  const w = document.getElementById('canvas-world') as HTMLElement;
  const o = document.querySelector('.canvas-tools output') as HTMLElement;
  let z = 1;
  let x = 0;
  let y = 0;
  const apply = (): void => {
    w.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')';
    v.style.setProperty('--camera-zoom', String(z));
    o.textContent = Math.round(z * 100) + '%';
  };
  const zoomAt = (requested: number, cx: number, cy: number): void => {
    const next = Math.max(.03, Math.min(2, requested));
    x = cx - (cx - x) * next / z;
    y = cy - (cy - y) * next / z;
    z = next;
    apply();
  };
  v.addEventListener('wheel', e => {
    e.preventDefault();
    const b = v.getBoundingClientRect();
    if (e.ctrlKey) zoomAt(z * Math.exp(-e.deltaY / 300), e.clientX - b.left, e.clientY - b.top);
    else { x -= e.deltaX; y -= e.deltaY; apply(); }
  }, { passive: false });
  const step = (factor: number): void => {
    const b = v.getBoundingClientRect();
    zoomAt(z * factor, b.width / 2, b.height / 2);
  };
  document.getElementById('canvas-zoom-in')!.addEventListener('click', () => step(1.25));
  document.getElementById('canvas-zoom-out')!.addEventListener('click', () => step(.8));
  apply();
}

export function boardCameraSource(): string {
  return `(${installBoardCamera.toString()})();`;
}
