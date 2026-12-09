const html = value => String(value).replace(/[&<>"']/g,
  character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export function screenGallery(screens, name = 'U NAD Agent', prefix = '') {
  const groups = new Map();
  for (const screen of screens) {
    if (!groups.has(screen.surface)) groups.set(screen.surface, []);
    groups.get(screen.surface).push(screen);
  }
  const sections = [...groups.entries()].map(([title, items], index) => {
    const id = 'group-' + (index + 1);
    const cards = items.map(screen => {
      const url = screen.imageUrl?.startsWith('/agent-screens/') ? prefix + screen.imageUrl : screen.imageUrl;
      const picture = url ? '<a href="' + html(url) + '" aria-label="' + html(screen.title + ' 이미지 크게 보기') + '">' +
        '<img src="' + html(url) + '" alt="" loading="lazy" decoding="async" width="' + html(screen.width) +
        '" height="' + html(screen.height) + '"></a>' : '';
      return '<article><h3>' + html(screen.title) + '</h3><p>' + html(screen.device) + '</p>' +
        picture + '<a href="' + prefix + '/?screen=' + encodeURIComponent(screen.id) + '">캔버스에서 열기</a></article>';
    }).join('');
    return { title, id, section: '<section id="' + id + '"><h2>' + html(title) + '</h2><div class="gallery-grid">' + cards.join('') + '</div></section>' };
  });
  return '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + html(name) + ' 화면 목록 · 정책 캔버스</title><link rel="stylesheet" href="/styles.css">' +
    '<body class="screen-gallery"><header><a href="' + prefix + '/">정책 캔버스</a><h1>' + html(name) + ' 화면 목록</h1></header>' +
    '<nav aria-label="화면 분류">' + sections.map(section => '<a href="#' + section.id + '">' + html(section.title) + '</a>').join('') +
    '</nav><main>' + (sections.length ? sections.map(section => section.section).join('') : '<p>등록된 화면이 없습니다.</p>') + '</main></body></html>';
}
