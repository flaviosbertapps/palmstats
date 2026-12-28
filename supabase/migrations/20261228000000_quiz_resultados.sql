-- Quem terminou o quiz e quantos pontos fez. Uma linha por partida jogada.
-- Sem política de leitura: só o site (conexão direta) lê e grava; a página /admin mostra a lista.
create table quiz_resultados (
  id         bigint generated always as identity primary key,
  ano        int not null,
  nome       text not null check (char_length(nome) between 1 and 24),
  pontos     int not null check (pontos between 0 and 300),
  acertos    int not null check (acertos between 0 and 15),
  tentativa  int check (tentativa > 0),   -- contada no aparelho; NULL = o navegador não deixou contar
  criado_em  timestamptz not null default now()
);
create index on quiz_resultados (criado_em);
alter table quiz_resultados enable row level security;
