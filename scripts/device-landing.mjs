import { readFileSync } from 'node:fs';

const copy = {
  ko: {
    title: '정책 캔버스',
    language: '언어',
    description: '제품 화면과 도구·API의 동작을 Gherkin으로 정의하고, 승인한 정책을 프로젝트에서 검수하세요.',
    access: '캔버스 열기',
    required: '이 브라우저에서 기기 연결이 필요합니다.',
    connecting: '기기를 연결하고 있습니다.',
    failed: '기기를 연결하지 못했습니다. 아래에서 다시 연결해 주세요.',
    reconnect: '기기 연결하기',
    tablet: '갤럭시 탭에서는 Tailscale을 켜고 Chrome에서 연결해 주세요.',
    docs: '사용 가이드',
    readme: 'README.md',
  },
  en: {
    title: 'Policy Canvas',
    language: 'Language',
    description: 'Define how product screens, tools, and APIs behave in Gherkin, then verify approved policies in your project.',
    access: 'Open the canvas',
    required: 'Connect this device to continue in this browser.',
    connecting: 'Connecting your device.',
    failed: 'Connection failed. Select Connect device to try again.',
    reconnect: 'Connect device',
    tablet: 'On a Galaxy Tab, turn on Tailscale and connect in Chrome.',
    docs: 'User guide',
    readme: 'README.en.md',
  },
};

export const landingStyle = ['colors.css', 'device-landing.css']
  .map(file => readFileSync(new URL('../public/' + file, import.meta.url), 'utf8')).join('\n');

export function renderLanding(path, language, pairingAddress) {
  const content = copy[language];
  const readme = 'https://github.com/redbyzan/policy-canvas/blob/main/' + content.readme;
  const pairing = new URL(pairingAddress);
  if (path === '/screens') pairing.searchParams.set('view', 'screens');
  if (language === 'en') pairing.searchParams.set('lang', 'en');
  const pairingHref = pairing.href.replaceAll('&', '&amp;');
  const languageLink = (lang, href, label) =>
    `<a href="${href}" lang="${lang}" hreflang="${lang}"${lang === language ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <title>${content.title}</title>
    <link rel="stylesheet" href="/_device/landing.css">
    <script src="/_device/connect.js" defer></script>
  </head>
  <body>
    <header class="landing-header">
      <a class="identity" href="${language === 'en' ? '/?lang=en' : '/'}">${content.title}</a>
      <nav class="language" aria-label="${content.language}">
        ${languageLink('ko', path, '한국어')}
        ${languageLink('en', path + '?lang=en', 'English')}
      </nav>
    </header>
    <main>
      <h1>${content.title}</h1>
      <p class="description">${content.description}</p>
      <section aria-labelledby="access-title">
        <h2 id="access-title">${content.access}</h2>
        <p id="status" role="status" data-connecting="${content.connecting}" data-failed="${content.failed}">${content.required}</p>
        <a id="reconnect" class="connect" href="${pairingHref}">${content.reconnect}</a>
        <p class="tablet">${content.tablet}</p>
      </section>
      <a class="docs" href="${readme}">${content.docs}</a>
    </main>
  </body>
</html>`;
}
