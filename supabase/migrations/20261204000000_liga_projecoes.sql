-- Brasileirão: jogos da liga com campo neutro, leitura pública e projeções diárias.
alter table liga_jogos add column neutro boolean not null default false;
create policy leitura_publica on liga_jogos for select to anon, authenticated using (true);

-- Projeção de cada time a partir de uma data-base (jogos até aquele dia, horário
-- de Brasília). Uma linha por time e data-base, para mostrar a evolução.
-- Modelo e validação: docs/brasileirao-2027.md e analise/.
create table liga_projecoes (
  competicao        text not null,
  temporada         int not null,
  data_base         date not null,
  time_fonte_id     bigint not null,     -- id ESPN do time
  time              text not null,
  jogos             int not null,
  pontos            int not null,
  vitorias          int not null,
  saldo             int not null,
  gols_pro          int not null,
  pontos_esperados  numeric not null,
  pontos_p10        numeric not null,
  pontos_p90        numeric not null,
  p_titulo          numeric not null,
  p_g4              numeric not null,
  p_g6              numeric not null,
  p_z4              numeric not null,
  ataque            numeric not null,    -- forças do modelo (log; 0 = média)
  defesa            numeric not null,
  calculado_em      timestamptz not null default now(),
  primary key (competicao, temporada, data_base, time_fonte_id)
);
alter table liga_projecoes enable row level security;
create policy leitura_publica on liga_projecoes for select to anon, authenticated using (true);
