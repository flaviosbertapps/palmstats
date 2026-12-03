# Brasileirão 2027: acompanhamento e projeção

> Plano aberto em 03/12/2026. Decisão do dono: **xG da liga inteira é requisito**; modelo só com gols foi descartado por ser fraco demais com amostra curta.

## Objetivo

Seção do site que acompanha o Palmeiras no Brasileirão 2027 rodada a rodada:

1. Aproveitamento atual.
2. Projeção de pontos e probabilidades (título, G4/Libertadores, rebaixamento) do Palmeiras e dos rivais, considerando a força dos adversários restantes.
3. Destaques do time no campeonato.
4. Alertas (estatísticas coletivas e individuais se deteriorando).
5. Outros acompanhamentos (ver abaixo).

## Bloqueio atual (03/12/2026): FotMob exige cabeçalho assinado

Desde **02/12/2026** toda chamada a `www.fotmob.com/api/data/*` responde **401** com `x-mas-rejected: missing`. Vale para o endpoint de time que a carga já usava, não só para o de liga.

- A carga diária segue "verde" porque o passo do FotMob não derruba o workflow; `xg.py` reaproveita o cache. **O xG de jogos do Palmeiras a partir de 02/12 não está sendo coletado.**
- O cabeçalho `x-mas` é uma assinatura gerada pelo JavaScript do site. Reproduzi-lo é contornar um controle de acesso deliberado do FotMob, e foi deixado para decisão do dono (ver "Opções").
- Até essa decisão, o endpoint de liga (`leagues?id=268`) não pôde ser testado: não se sabe se lista temporadas anteriores nem se traz xG de todos os jogos.

### Opções

| Opção | Prós | Contras |
|---|---|---|
| A. Reproduzir o `x-mas` | Mantém o FotMob (xG por jogo, por jogador e mapa de chutes) | Contorna proteção explícita; pode quebrar a qualquer atualização do site; risco de bloqueio do IP do Actions |
| B. Outra fonte de xG da liga | Sem contornar nada | Sofascore e FBref bloqueiam IP de datacenter; Understat não cobre o Brasil; não há fonte aberta conhecida com xG do Brasileirão |
| C. Fonte paga/cadastrada (API-Football, etc.) | Uso permitido | Contraria "sem custos" se o plano gratuito não trouxer xG; precisa testar |
| D. Coleta manual/semiautomática fora do datacenter | Sem contornar nada | Trabalho recorrente; não escala para 380 jogos |

**football-data.org testada em 03/12/2026 (conta gratuita):** traz o Brasileirão (380 jogos de 2025, placar, rodada, intervalo), mas nenhuma estatística de jogo: sem xG, chutes ou escalação. Descartada para xG; o placar a ESPN já dá.

**API-Football testada em 03/12/2026 (plano Free, 100 req/dia):** `fixtures/statistics` traz `expected_goals` por time em jogos do Brasileirão (liga 71), além de chutes, chutes na área e posse. **O plano Free só libera as temporadas 2022–2024**; 2025, 2026 e 2027 exigem plano pago. Com o Free dá para fazer o backtest (3 temporadas × 380 jogos ≈ 1.140 requisições, ~12 dias no limite diário), mas não o acompanhamento de 2027.

Sem xG da liga, a projeção fica suspensa (decisão do dono). As partes 1, 3, 4 (com o xG que existir) e 5 seguem possíveis.

## Dados necessários

- **Placar de todos os jogos da liga**: ESPN, liga `bra.1` (scoreboard por data). Tabela nova `liga_partidas` (mandante, visitante, data, rodada, placar, `espn_id`, `fotmob_id`), separada de `partidas` para não misturar com as regras de participações.
- **xG de todos os jogos da liga**: tabela `liga_xg` (partida, xG mandante, xG visitante, fonte). NULL quando ausente.
- **Temporada 2026 completa**, com xG, para backtest e para o ponto de partida (prior) de 2027. Urgente: se a fonte só listar a temporada corrente, perde-se quando 2027 começar.
- **Pré-requisito operacional**: a carga diária já leva 30–40 min por reprocessar todos os brutos. Corrigir isso antes de somar 380 jogos por temporada.

## Modelo de projeção

1. **Forças por time**: regressão de Poisson ajustando todos os times ao mesmo tempo (família Dixon-Coles):
   `xG_pró(i contra j) ≈ exp(base + ataque_i − defesa_j + mando)`.
   O ajuste pela qualidade do adversário sai do próprio modelo, sem ponderação manual (resolve a circularidade "a força do adversário depende de quem ele enfrentou").
2. **Recência**: decaimento exponencial dos pesos por data (meia-vida a calibrar no backtest), não janela fixa.
3. **Prior**: força no fim de 2026 encolhida para a média; promovidos com prior próprio abaixo da média da Série A. O dado de 2027 assume aos poucos.
4. **Gols + xG**: calibrar no backtest se vale misturar gols reais ao xG (ex.: 70/30).
5. **Simulação**: Monte Carlo (10 mil temporadas) dos jogos restantes com Poisson pelas forças → pontos esperados, distribuição de posição, P(título), P(G4), P(rebaixamento), "pontos necessários".
6. **Validação obrigatória antes de publicar**: backtest rodada a rodada em 2026, Brier score/log-loss contra (a) pontos por jogo até a rodada e (b) odds de mercado se houver. Se não bater (a), não publica.
7. **Limites declarados na página**: não modela rodízio por Libertadores/Copa do Brasil, lesões nem troca de técnico; xG é estimativa de modelo próprio da fonte.

## Destaques

Por 90 minutos com mínimo de minutos, seguindo as convenções do site (amostra pequena, NULL ≠ 0, xG como estimativa). Base: gols, assistências, xG, xA, minutos, participações em gols, saldo de xG em campo (`lib/escalacao.ts`). A ESPN não traz passes nem desarmes por jogador.

## Alertas

Regra geral: comparar com a própria linha de base do time/jogador e com faixa de incerteza, nunca só com a sequência recente.

- Coletivos: xG pró e contra ajustados ao adversário (resíduo do modelo) nas últimas N rodadas fora da faixa da temporada.
- Individuais: queda de volume (xG + xA por 90, minutos), não gols abaixo do xG (instável demais).
- Antes de publicar, rodar as regras sobre 2026 e contar falsos alarmes.

## Outros acompanhamentos (ordem de valor)

1. Ritmo comparado às campanhas de título (2016, 2018, 2022, 2023) rodada a rodada. Dados já existem.
2. Pendurados e suspensos (cartões já no banco; conferir regra de suspensão de 2027).
3. Pontos − pontos esperados por xG ("sorte") do Palmeiras e dos rivais.
4. Dificuldade da tabela restante.
5. Dias de descanso antes de cada jogo vs. adversário.

## Fases

1. **Até o fim de 2026**: resolver a fonte de xG (bloqueio acima); coletar a liga 2026 completa; acelerar a carga diária.
2. **Antes de 2027**: modelo + backtest em 2026; `tecnicos.csv` de 2026/27 conferido.
3. **Estreia**: aproveitamento, ritmo vs. campanhas de título, pendurados, destaques.
4. **~5ª rodada**: projeção, se o backtest passou.
5. **Depois**: alertas, validados contra 2026.
