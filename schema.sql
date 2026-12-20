-- Todos os dados do painel ficam em uma única tabela de registros.
-- updated_at vem do relógio do aparelho (vence o mais novo);
-- srv_ts vem do servidor (serve para sincronizar só o que mudou).
CREATE TABLE IF NOT EXISTS records (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0,
  srv_ts     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_srv ON records (srv_ts);

-- Limita tentativas de senha por IP.
CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts ON login_attempts (ip, ts);

CREATE TABLE IF NOT EXISTS ocr_log (ts INTEGER);

-- Inscrições de Web Push e controle contra lembretes duplicados.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  timezone   TEXT NOT NULL DEFAULT 'America/Bahia',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_sent (
  id      TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_sent_time ON push_sent (sent_at);
