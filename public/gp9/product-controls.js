const configRoutes = new Map([
  ['תאורה בלבד', 'gp9-lighting'],
  ['תריסים בלבד', 'gp9-shutters'],
  ['2 תאורות + 2 תריסים', 'gp9-2lights-2shutters'],
  ['4 תאורות + תריס', 'gp9-4lights-shutter'],
]);
const colorButtons = [...document.querySelectorAll('[data-color]')];
const configButtons = [...document.querySelectorAll('[data-config]')];
const selection = document.getElementById('selection');
const copy = document.getElementById('copy');
const copyLabel = copy.textContent;
const heroPhoto = document.getElementById('gp9HeroPhoto');
const heroCaption = document.getElementById('gp9HeroCaption');
const heroSamples = {
  'שחור': { src: '/gp9/assets/gp9-retouched-05.jpg', alt: 'צילום התקנה אמיתי של מפסק Touchwand GP9 שחור על קיר אבן', caption: 'גימור שחור, צילום מתוך התקנה אמיתית. סמלי המגע משתנים לפי התצורה שהוזמנה.' },
  'לבן': { src: '/gp9/assets/gp9-retouched-01.jpg', alt: 'צילום התקנה אמיתי של מפסק Touchwand GP9 לבן עם סמלי מגע כחולים', caption: 'גימור לבן, צילום מתוך התקנה אמיתית. סמלי המגע משתנים לפי התצורה שהוזמנה.' },
};

heroPhoto?.addEventListener('error', () => heroPhoto.parentElement.classList.add('missing'));

let chosenColor = colorButtons[0].dataset.color;
let chosenConfig = configButtons[0].dataset.config;

function refreshSelection() {
  for (const button of [...colorButtons, ...configButtons]) {
    const active = button.dataset.color === chosenColor || button.dataset.config === chosenConfig;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  selection.firstChild.textContent = 'בחירה: ' + chosenColor + ' · ' + chosenConfig;
  copy.textContent = copyLabel;
  if (heroPhoto && heroSamples[chosenColor]) { heroPhoto.parentElement.classList.remove('missing'); heroPhoto.src = heroSamples[chosenColor].src; heroPhoto.alt = heroSamples[chosenColor].alt; }
  if (heroCaption && heroSamples[chosenColor]) heroCaption.textContent = heroSamples[chosenColor].caption;
}

function selectFromHash() {
  const match = [...configRoutes].find(([, route]) => location.hash === '#' + route);
  if (match) chosenConfig = match[0];
  refreshSelection();
}

for (const button of colorButtons) {
  button.addEventListener('click', () => {
    chosenColor = button.dataset.color;
    refreshSelection();
  });
}
for (const button of configButtons) {
  button.addEventListener('click', () => {
    chosenConfig = button.dataset.config;
    history.replaceState(null, '', '#' + configRoutes.get(chosenConfig));
    refreshSelection();
  });
}

function configurationText() {
  return 'GP9 | ' + chosenColor + ' | ' + chosenConfig;
}

copy.addEventListener('click', async () => {
  const text = configurationText();
  try {
    await navigator.clipboard.writeText(text);
    copy.textContent = 'התצורה הועתקה';
  } catch {
    window.prompt('העתיקו את הבחירה:', text);
  }
});

for (const id of ['quote', 'mobileQuote']) {
  document.getElementById(id).addEventListener('click', () => {
    navigator.clipboard?.writeText(configurationText()).catch(() => {});
    window.open('/contactus/', '_blank', 'noopener');
  });
}
window.addEventListener('hashchange', selectFromHash);
selectFromHash();
