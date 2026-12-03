-- Jogos da liga inteira (todos os times), para o modelo de projeção do
-- Brasileirão. Fonte inicial: API-Football (backtest 2022–2024, plano Free).
-- Separada de `partidas`: não segue as regras de participações e eventos.
-- Sem política de leitura: uso interno até decidir o que o site mostra.
create table liga_jogos (
  fonte            text not null,          -- 'api-football'
  fonte_id         bigint not null,
  competicao       text not null,          -- 'brasileirao'
  temporada        int not null,
  rodada           text,
  data             timestamptz not null,
  status           text not null,
  mandante         text not null,
  visitante        text not null,
  mandante_fonte_id  bigint,
  visitante_fonte_id bigint,
  gols_mandante    int,
  gols_visitante   int,
  xg_mandante      numeric,                -- NULL quando a fonte não traz
  xg_visitante     numeric,
  chutes_mandante  int,
  chutes_visitante int,
  chutes_gol_mandante  int,
  chutes_gol_visitante int,
  chutes_area_mandante  int,
  chutes_area_visitante int,
  posse_mandante   numeric,
  estatisticas     jsonb,                  -- resposta bruta de estatísticas
  estatisticas_em  timestamptz,            -- NULL = ainda não coletadas
  primary key (fonte, fonte_id)
);
create index on liga_jogos (competicao, temporada);
alter table liga_jogos enable row level security;
