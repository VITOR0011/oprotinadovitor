// Regenera as cópias embutidas (INLINE_*) no Worker a partir de public/.
// Rode `node scripts/inline.mjs` sempre que mudar um desses arquivos. Use --check para só verificar.
import { readFileSync, writeFileSync } from 'node:fs';
const MAP = {
  INLINE_STYLES: 'styles.css', INLINE_SW: 'sw.js', INLINE_UI: 'js/ui.js', INLINE_CENTRAL: 'js/views/central.js',
  INLINE_CADERNO: 'js/views/caderno.js', INLINE_FORMS: 'js/forms.js', INLINE_NOTIFICATIONS: 'js/notifications.js',
  INLINE_HABITS: 'js/views/habits.js', INLINE_GOALS: 'js/views/goals.js', INLINE_TODAY: 'js/views/today.js',
  INLINE_SETTINGS: 'js/views/settings.js',
};
const path = new URL('../worker/index.js', import.meta.url);
let src = readFileSync(path, 'utf8');
let stale = [];
for (const [name, file] of Object.entries(MAP)) {
  const content = readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
  const re = new RegExp(`^const ${name} = .*;$`, 'm');
  if (!re.test(src)) { console.error('não achei', name); process.exit(1); }
  const line = `const ${name} = ${JSON.stringify(content)};`;
  if (src.match(re)[0] !== line) stale.push(name);
  src = src.replace(re, () => line);
}
if (process.argv.includes('--check')) { console.log(stale.length ? 'desatualizados: ' + stale.join(', ') : 'tudo em dia'); process.exit(stale.length ? 1 : 0); }
writeFileSync(path, src);
console.log(stale.length ? 'atualizados: ' + stale.join(', ') : 'nada a atualizar');
