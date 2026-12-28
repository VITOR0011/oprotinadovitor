// Datas e formatos. A semana começa na segunda e termina no domingo.
export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const dow = (d) => (d.getDay() + 6) % 7; // 0 = segunda
// A semana começa no domingo (padrão do site).
export const weekStart = (d) => {
  const x = addDays(d, -d.getDay());
  x.setHours(0, 0, 0, 0);
  return x;
};
export const SEMANA_DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const SEMANA_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
export const DIAS_LONGOS = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export function fmtH(min) {
  const t = Math.max(0, Math.round(min));
  return `${Math.floor(t / 60)}h${pad(t % 60)}`;
}
export const fmtClock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
export const fmtDate = (s) => (s ? parseYmd(s).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '') : '');
export const fmtLong = (d) => d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtTime = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// "HH:MM" -> minutos desde 00:00
export const toMin = (t) => {
  if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
// Horas dormidas entre deitar e acordar (passa da meia-noite quando preciso)
export const sleepMinutes = (bed, wake) => {
  const b = toMin(bed);
  const w = toMin(wake);
  if (b == null || w == null) return null;
  return (w - b + 1440) % 1440;
};

export const sum = (arr) => arr.reduce((a, b) => a + b, 0);
export const byKey = (k) => (a, b) => String(a[k] ?? '').localeCompare(String(b[k] ?? ''), 'pt-BR');
