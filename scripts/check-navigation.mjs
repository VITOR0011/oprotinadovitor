import fs from 'node:fs';

const app = fs.readFileSync('public/js/app.js', 'utf8');
const css = fs.readFileSync('public/styles.css', 'utf8');

const requiredApp = [
  "'aria-valuemin': '76'",
  "'aria-valuemax': '340'",
  "Math.max(76, Math.min(340",
  "sidebar-compact",
  "sidebar-hidden",
  "sideReveal",
  "data-icon",
  "aria-label",
  "class: 'skip-link'",
];
const requiredCss = [
  '.shell.sidebar-compact .side a::before',
  '.shell.sidebar-hidden .side',
  '.shell.sidebar-hidden .side-reveal',
  '.skip-link:focus',
  '@media (min-width: 821px)',
  '@media (max-width: 820px)',
];

for (const token of requiredApp) {
  if (!app.includes(token)) throw new Error('App navigation contract missing: ' + token);
}
for (const token of requiredCss) {
  if (!css.includes(token)) throw new Error('Navigation CSS contract missing: ' + token);
}
for (const [sourceName, source] of [['app.js', app], ['styles.css', css]]) {
  for (const obsolete of ['side-toggle', 'sidebar-collapsed', 'rotinas:sidebar-collapsed']) {
    if (source.includes(obsolete)) throw new Error(sourceName + ' still contains obsolete navigation: ' + obsolete);
  }
}

console.log('Navigation states, accessible labels and skip link are present.');
