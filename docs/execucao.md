# Execução da demonstração

Data de início 27 de novembro de 2026. O recorte E02–E11 usa uma loja, um estoque, operação online e dados fictícios. O PDV trabalha com produtos físicos vendidos por unidade e pagamentos em dinheiro. A disputa de estoque usa duas sessões de operadores na mesma loja.

As premissas da demonstração autorizadas no pedido satisfazem o pré-requisito de E02 para este recorte. A conta, a loja, os operadores e os produtos usados nos testes são fictícios.

## Cartões

| ID | Depende de | Responsável | Estado | Aceite que libera a integração |
| --- | --- | --- | --- | --- |
| E02 | Premissas da demonstração | Coordenação e `e02_infra` | Integrado | Interface, API e PostgreSQL sob Compose, CI e persistência após reinício |
| E03 | E02 | `e03_acesso` | Integrado | Loja, usuários e perfis, bloqueio e autorização direta na API |
| E04 | E03 | `e04_catalogo` | Integrado | Criar, editar, inativar e recusar SKU duplicado, preservando referências |
| E05 | E04 | `e04_catalogo` | Integrado | Buscar por nome, SKU ou código de barras, com paginação e filtro de ativos no PDV |
| E06 | E04 | `e02_infra` | Integrado | Estoque inicial e movimento rastreável, com repetição idempotente |
| E07 | E03 | `e03_acesso` | Integrado | Abrir caixa e registrar suprimento e sangria com valor, motivo e responsável |
| E08 | E05, E06 | `e04_catalogo` e coordenação | Integrado | Montar e editar rascunho, recalcular total e aplicar desconto autorizado sem baixar estoque |
| E09 | E07, E08 | `e03_acesso` | Integrado | Venda em dinheiro atômica, idempotente e com concorrência da última unidade |
| E10 | E07, E09 | `e02_infra` | Integrado | Fechamento com esperado, contado e diferença, bloqueando novos lançamentos comuns |
| E11 | E09, E10 | `e03_acesso` | Integrado | Estorno autorizado, compensatório, rastreável e idempotente |

## Integração e evidências

- E02, base local `faf4de6`. Build da API, TypeScript, build da interface, ESLint e `docker compose config --quiet` passaram. Docker Engine 29.9.2, Compose 5.6.1 e PostgreSQL 17.12. Os três serviços ficaram saudáveis. O aceite HTTP carregou o bundle e recebeu `200 {"status":"ok"}`. Alterei o nome fictício da loja para gravar um marcador, reiniciei `db api web`, consultei o mesmo marcador e restaurei o nome inicial.
- E02, handoff de `e02_infra`. Compose expõe a interface via loopback, Nginx encaminha a API, e o CI tem gatilhos para push e pull request. A sonda da API passou nos cenários HTTP 200 e 503.
- E03, migração `AccessAndUsers` aplicada em PostgreSQL pelo Compose. Build, TypeScript, lint, HTTP e Chrome passaram. A API devolveu 403 para acesso administrativo direto de caixa e 401 para cookies anteriores à mudança de perfil e ao bloqueio. A revisão independente de `e02_infra` identificou que o aceite inclui criar um perfil. O agente de E03 acrescentou perfis nomeados baseados em cinco conjuntos de permissões. O teste HTTP validou criação, duplicidade e atribuição e o Chrome percorreu criação de perfil e usuário, login e bloqueio.
- E04 e E07 começaram em paralelo após E03. E04 escreve somente `Modules/Catalog` e `areas/catalog`. E07 escreve somente `Modules/Cash` e `areas/cash`. Ambos usam o checkout `main` com caminhos exclusivos. A coordenação mantém migrações, registro dos módulos, estrutura comum e testes.
- E04, migração `CatalogProducts`. Build, TypeScript, lint, HTTP e Chrome passaram. A API recusou SKU duplicado mesmo com caixa e espaços diferentes e continuou devolvendo o mesmo produto após inativação. E05 (somente arquivos de busca) e E06 (somente `Modules/Stock` e `areas/stock`) foram atribuídos em paralelo após esse aceite.
- E07, migração `CashSessions`. A revisão independente de `e02_infra` confirmou o índice parcial e o bloqueio de linha e pediu idempotência de abertura e lançamento manual. `e03_acesso` implementou identificadores de operação e retorno do registro já gravado. Build, TypeScript, lint, HTTP e Chrome passaram. Duas aberturas para o mesmo operador retornaram 201 e 409. O mesmo suprimento reenviado manteve o ID e o caixa continuou com dois movimentos, um suprimento e uma sangria.
- E05, build, TypeScript, lint, HTTP e Chrome passaram. O teste HTTP percorreu três páginas, consultou nome, SKU e código de barras, e conferiu a interpretação literal de curingas. No Chrome, a busca pelo mesmo código exibiu apenas o produto ativo.
- E06, migração `StockOpening`. Build, TypeScript, lint, HTTP e Chrome passaram. Dois PUT simultâneos com o mesmo identificador retornaram a mesma resposta. Saldo 10, um movimento e autoria apareceram no estoque. Reuso em outro produto e alterações de quantidade retornaram 409. A revisão independente de `e03_acesso` conferiu a transação e identificou o risco de downgrade. A migração agora rejeita a reversão se houver movimentos, que exige restauração do banco completo.
- E08 atribuído depois de E05 e E06. `e04_catalogo` escreve somente `Modules/Sales` e `areas/sales`. A coordenação segue responsável pela migração e pelos testes.
- E08, migração `SaleDrafts`. API e Chrome passaram. Alterar quantidade e guardar rascunho recalcula o total no servidor e mantém as 10 unidades. O caixa recebeu 403 ao tentar desconto via API. A revisão independente de `e03_acesso` confirmou as regras e apontou a necessidade de conferir a versão do rascunho durante a confirmação.
- E09 atribuído somente após o aceite de E07 e E08. `e03_acesso` possui o endpoint de confirmação, a entidade de auditoria e o painel de confirmação. A coordenação mantém os vínculos entre venda, caixa e estoque no modelo compartilhado.
- E09, migração `CashSaleTransactions`. Build, TypeScript, lint, HTTP e Chrome passaram. A revisão independente de `e02_infra` confirmou a ordem dos bloqueios e a transação e pediu a revalidação da permissão de desconto no recebimento. O agente corrigiu e o aceite confirmou 403 para operador demovido a caixa. A confirmação verifica a versão do rascunho, a titularidade da sessão, a situação do produto e o saldo.
- E09, prova na pilha isolada. A venda de 2 unidades deixou 8 e registrou um recebimento de R$ 25,00 e um evento de auditoria mesmo após confirmação repetida. O PostgreSQL mostrou as duas requisições aguardando a mesma linha de produto. Após liberar a linha, vieram HTTP 200 e 409, saldo 0 e um único recebimento. Um gatilho temporário forçou erro no commit e a venda permaneceu rascunho sem baixa, recebimento ou evento de auditoria.
- E10 atribuído após E07 e E09. `e02_infra` escreve o contrato local de sessão e seu fechamento em `Modules/Cash` e `areas/cash`. A coordenação mantém a migração e o aceite.
- E10, migração `CashClosing`. Build, TypeScript, lint, HTTP e Chrome passaram. A abertura de R$ 100,00, o suprimento de R$ 30,25, a sangria de R$ 5,25 e a venda de R$ 25,00 deram R$ 150,00 esperados. A contagem de R$ 147,00 registrou −R$ 3,00. A repetição devolveu o mesmo fechamento, operações comuns novas receberam 409 e o teste de corrida com uma venda manteve a conciliação. A revisão independente de `e03_acesso` confirmou o uso do bloqueio da sessão e motivou a proteção de downgrade para caixas fechados.
- E11 atribuído após E09 e E10. `e03_acesso` possui o estorno em `Modules/Sales` e `areas/sales`, com coordenação do esquema e dos testes.
- E11, migração `SaleCancellations`. Build, TypeScript, lint, HTTP e Chrome passaram. Duas chamadas de estorno com a mesma venda e motivo registraram uma compensação de estoque, uma de caixa e um evento auditado. A venda original, o motivo e o operador estão no histórico. O teste restaurou 10 unidades de um produto inativado sem reativá-lo. A revisão independente de `e02_infra` aprovou a transação e a preservação do fechamento. A API e a interface distinguem estorno pré-fechamento de compensação posterior e o teste fez o estorno disputar o bloqueio com o fechamento.

## Instância entregue

Docker Compose serve a demonstração em [127.0.0.1:8080](http://127.0.0.1:8080), com os três serviços saudáveis. A venda fictícia `4E58E719` aparece em **Vendas**. O SKU `DEMO-AURORA-CAFE` registra a abertura de 10, a baixa de 2, o saldo de 8 e um recebimento de R$ 25,00. O caixa dessa venda fechou com R$ 125,00 esperados e contados. O SKU `DEMO-AURORA-CHA` tem 10 unidades disponíveis para repetir o percurso. O Chrome conferiu o histórico e o saldo na instância entregue e verificou a página de vendas em viewport de 390 px.

## Verificação final

| Fase | Evidência |
| --- | --- |
| Build | API Release com zero erros e avisos. As imagens de API e frontend foram construídas e os serviços ficaram saudáveis pelo Compose. |
| Tipos e formato | TypeScript sem erros, ESLint sem avisos e `dotnet format --verify-no-changes --no-restore --severity warn` aprovado. |
| Testes e cobertura | Os aceites focados de E02–E11 passaram, incluindo os percursos de E03–E11 no Chrome. A API instrumentada executou E03–E11 contra PostgreSQL 17.12, com 1.063 de 1.136 linhas cobertas (93,6%). O relatório em `.local/api-coverage.cobertura.xml` exclui migrações geradas e a fábrica de design do EF. |
| Segurança | A varredura dos arquivos de aplicação e as consultas de avisos de dependências NuGet transitivas e npm retornaram zero ocorrências. Os testes exercitaram 401 após revogação, 403 em API direta e revalidação de desconto na confirmação. |
| Código e migrações | Revisões independentes de acesso, estoque, rascunho, caixa, confirmação e estorno registradas acima. `git diff --cached --check` passou e o EF confirmou que o esquema atualizado corresponde ao modelo no commit `216ec7b`. Em banco isolado, o downgrade foi rejeitado e as nove migrações e os três estornos foram preservados. |
| Integração contínua | Evento `push` do commit `216ec7b` aprovado no Act 0.2.98 em Windows com Compose isolado. Passaram 10 grupos de aceite HTTP, 9 testes no Chromium e a checagem de persistência depois do reinício de `db`, `api` e `web`. A checagem confirmou venda, disputa, estorno, estoque e fechamento. O job terminou com código 0 e removeu a pilha de CI. Log em `.local/ci-act-push.log`. |

## Bloqueios

- E02, resolvido. O terminal padrão isolado não enxerga o Docker Desktop nem alcança os registros. A coordenação usou a conta Windows autorizada para iniciar o Docker já instalado e executar builds e testes locais.

- E08, resolvido. O subagente recebeu erro de créditos depois de gravar o backend. A coordenação assumiu a interface, a migração e o aceite a partir dos arquivos gravados.

- CI local, resolvido. O primeiro ensaio encontrou o cache relativo do Act incompatível com o caminho de trabalho no Windows. O ensaio seguinte detectou erro no reaproveitamento de cookies do cliente de teste após a troca de perfil. O caminho absoluto do cache e o tratamento de cookies foram confirmados na execução final.
