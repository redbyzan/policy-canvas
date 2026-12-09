// Trusted, packaged board markup. Manifest values reach the page only as escaped text or as
// JSON in a data block; product HTML and scripts are never embedded or executed.
const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const json = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
const short = value => value.slice(0, 8);

const style = `*{box-sizing:border-box}html,body{height:100%;margin:0}body{font:13px system-ui,sans-serif;color:var(--pc-ink,#eee);background:var(--pc-canvas,#111)}
.canvas-layout{display:block;height:100%}.canvas-stage{position:relative;height:100%}.canvas-viewport{position:relative;overflow:hidden;height:100%;touch-action:none}
.canvas-world{position:absolute;left:0;top:0;transform-origin:0 0;display:grid;grid-template-columns:repeat(5,max-content);gap:65px 56px;padding:48px;align-items:start}
.screen-pair{position:relative}.canvas-artboard{display:block}.artboard-text{display:grid;gap:4px;margin-bottom:10px;max-width:520px}
.canvas-frame-title{font-size:13px}.artboard-text span{color:var(--pc-muted,#aaa);font-size:11px;line-height:1.4;overflow-wrap:anywhere}
.artboard-preview{position:relative;background:var(--pc-surface,#222)}.artboard-preview img{display:block;max-width:none;height:auto}
.artboard-gap{width:420px;min-height:160px;padding:14px;border:1px dashed var(--pc-muted,#888);color:var(--pc-muted,#aaa);overflow-wrap:anywhere}
.frame-hit{position:absolute;inset:0;border:0;background:transparent;cursor:pointer}.canvas-tools{position:absolute;right:12px;bottom:12px;z-index:2;display:flex;gap:6px;align-items:center}
.canvas-tools button{min-width:32px;min-height:32px}.canvas-header{display:none}`;

const htmlFrameStyle = '.artboard-preview [hidden]{display:none}.inline-frame{display:block;border:0}.inline-controls:not(:empty){display:flex;align-items:center;gap:8px}';

const camera = `(()=>{const v=document.getElementById('policy-canvas-viewport'),w=document.getElementById('canvas-world'),o=document.querySelector('.canvas-tools output');
let z=1,x=0,y=0;const apply=()=>{w.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';v.style.setProperty('--camera-zoom',String(z));o.textContent=Math.round(z*100)+'%'};
const zoomAt=(next,cx,cy)=>{next=Math.max(.03,Math.min(2,next));x=cx-(cx-x)*next/z;y=cy-(cy-y)*next/z;z=next;apply()};
v.addEventListener('wheel',e=>{e.preventDefault();const b=v.getBoundingClientRect();if(e.ctrlKey)zoomAt(z*Math.exp(-e.deltaY/300),e.clientX-b.left,e.clientY-b.top);else{x-=e.deltaX;y-=e.deltaY;apply()}},{passive:false});
const step=f=>{const b=v.getBoundingClientRect();zoomAt(z*f,b.width/2,b.height/2)};
document.getElementById('canvas-zoom-in').addEventListener('click',()=>step(1.25));document.getElementById('canvas-zoom-out').addEventListener('click',()=>step(.8));apply()})();`;

function artboard(frame) {
  const display = frame.capture ? Math.min(frame.width, 480) : 0;
  const revision = '리비전 ' + short(frame.commit) +
    (frame.html ? ' · HTML ' + short(frame.artifact) : frame.capture ? ' · 캡처 ' + short(frame.artifact) : ' · 캡처 없음');
  const media = frame.capture
    ? '<img alt="' + esc(frame.title) + '" width="' + display + '" height="' + Math.round(frame.height * display / frame.width) + '" src="' + frame.image + '">'
    : '<div class="artboard-gap">' + (frame.html ? '등록된 HTML 화면' : '캡처 공백 · ' + esc(frame.gap)) + '</div>';
  return '<div class="screen-pair"><article class="canvas-artboard" data-frame-id="' + esc(frame.id) + '">' +
    '<div class="artboard-text"><strong class="canvas-frame-title">' + esc(frame.title) + '</strong>' +
    '<span>' + esc(frame.surface) + ' · ' + esc(revision) + '</span>' +
    '<span>출처 ' + esc(frame.sources.map(source => source.path).join(', ')) + '</span><div class="inline-controls"></div></div>' +
    '<div class="artboard-preview">' + media + '<button type="button" class="frame-hit" aria-label="' + esc(frame.title) + ' 선택"></button></div></article></div>';
}

export function renderBoard(name, commit, catalog) {
  const embedsHtml = catalog.frames.some(frame => frame.html);
  const rows = catalog.frames.map(frame => '<div data-choice-key="' + esc(frame.id) + '"><button type="button" class="choice-list-button">' +
    '<strong>' + esc(frame.title) + '</strong><span>' + esc(frame.surface) + '</span></button></div>').join('');
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + esc(name) + ' 정책 캔버스</title>' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:;' +
    (embedsHtml ? " frame-src 'self';" : '') + ' style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">' +
    '<style>' + style + (embedsHtml ? htmlFrameStyle : '') + '</style></head><body class="policy-canvas"><div class="canvas-layout">' +
    '<header class="canvas-header"></header><nav class="canvas-navigation" id="canvas-navigation"><div class="pane-heading"><h2 id="screens-heading"></h2></div>' +
    '<div id="canvas-screens">' + rows + '</div></nav><section class="canvas-stage"><div class="canvas-tools">' +
    '<button type="button" id="canvas-zoom-out" aria-label="축소">−</button><output>100%</output><button type="button" id="canvas-zoom-in" aria-label="확대">+</button></div>' +
    '<div id="policy-canvas-viewport" class="canvas-viewport" tabindex="0"><div id="canvas-world" class="canvas-world">' +
    catalog.frames.map(artboard).join('') + '</div></div></section><aside id="policy-inspector"></aside></div>' +
    '<script type="application/json" id="policy-canvas-data">' + json({ ...catalog, frames: catalog.frames.map(({ image, ...frame }) => frame) }) + '</script>' +
    '<script>' + camera + '</script></body></html>\n';
}
