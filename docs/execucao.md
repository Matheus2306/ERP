# Execução do ERP local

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
| E12 | E03 | Coordenação | Integrado | Localizar, usar e inativar fornecedor com os documentos vinculados preservados |
| E13 | E04, E06, E12 | Compras e coordenação | Integrado | Entrada de seis unidades e obrigação vinculada, com rascunho e repetição seguros |
| E14 | E13 | Compras e coordenação | Integrado | Pagamento parcial com saldo, conta de saída e histórico |
| E15 | E13, E14 | Compras e coordenação | Integrado | Correção com estoque, obrigação e crédito conciliados |
| E16 | E03, E08 | Clientes e coordenação | Integrado | Cadastro, busca e vínculo opcional de cliente |
| E17 | E09, decisões do piloto | Coordenação e interface | Integrado | Pix externo confirmado e cartão em uma parcela |
| E18 | E17 | Financeiro e coordenação | Integrado | Liquidação do cartão com bruto, taxa e líquido |
| E19 | E11, E14, E17, E18 | Coordenação | Integrado | Devolução parcial por destino e confirmação de restituição externa |
| E20 | E06, E13, E19 | Estoque e coordenação | Integrado | Contagem, aprovação e ajuste rastreável |
| E21 | E10, E14, E18, E19, E20 | Relatórios e coordenação | Integrado | Indicadores conciliáveis com as origens |
| E22 | E04, formato do piloto | Importação e coordenação | Integrado | CSV com prévia, erros e confirmação idempotente |
| E23 | E06, E14, E18, E22 | Abertura e coordenação | Integrado | Carga por origem e data de corte sem duplicação |
| E24 | E02, operações disponíveis | Recuperação e coordenação | Integrado | Recuperação isolada, métricas e procedimento de suporte |
| E25 | E21–E24 | Coordenação | Integrado | Ensaio local acompanhado com conciliação e registro de ocorrências |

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

## Verificação final de E02–E11

| Fase | Evidência |
| --- | --- |
| Build | API Release com zero erros e avisos. As imagens de API e frontend foram construídas e os serviços ficaram saudáveis pelo Compose. |
| Tipos e formato | TypeScript sem erros, ESLint sem avisos e `dotnet format --verify-no-changes --no-restore --severity warn` aprovado. |
| Testes e cobertura | Os aceites focados de E02–E11 passaram, incluindo os percursos de E03–E11 no Chrome. A API instrumentada executou E03–E11 contra PostgreSQL 17.12, com 1.063 de 1.136 linhas cobertas (93,6%). O relatório em `.local/api-coverage.cobertura.xml` exclui migrações geradas e a fábrica de design do EF. |
| Segurança | A varredura dos arquivos de aplicação e as consultas de avisos de dependências NuGet transitivas e npm retornaram zero ocorrências. Os testes exercitaram 401 após revogação, 403 em API direta e revalidação de desconto na confirmação. |
| Código e migrações | Revisões independentes de acesso, estoque, rascunho, caixa, confirmação e estorno registradas acima. `git diff --cached --check` passou e o EF confirmou que o esquema atualizado corresponde ao modelo no commit `216ec7b`. Em banco isolado, o downgrade foi rejeitado e as nove migrações e os três estornos foram preservados. |
| Integração contínua | Evento `push` do commit `216ec7b` aprovado no Act 0.2.98 em Windows com Compose isolado. Passaram 10 grupos de aceite HTTP, 9 testes no Chromium e a checagem de persistência depois do reinício de `db`, `api` e `web`. A checagem confirmou venda, disputa, estorno, estoque e fechamento. O job terminou com código 0 e removeu a pilha de CI. Log em `.local/ci-act-push.log`. |

## E12 em 30 de novembro de 2026

Em **Fornecedores**, o cadastro usa código interno único e nome. A busca paginada aceita nome ou código e permite consultar ativos e inativos. Administrador e gerente mantêm o cadastro. Estoque pode consultar e criar rascunhos de compra. Financeiro consulta cadastros e documentos.

O vínculo é demonstrado criando um rascunho em **Compras vinculadas**. O rascunho guarda a referência da compra, a autoria e o código e nome do fornecedor na criação. A chave estrangeira restritiva mantém a ligação com o cadastro. Novos rascunhos exigem fornecedor ativo. A migração `SuppliersAndPurchaseDrafts` acrescenta as tabelas `suppliers` e `purchases` e roda na partida da API.

| Operação | API |
| --- | --- |
| Buscar e abrir cadastro | `GET /api/suppliers` com `q`, `status`, `page` e `pageSize`, e `GET /api/suppliers/{id}` |
| Cadastrar, editar e inativar | `POST /api/suppliers`, `PUT /api/suppliers/{id}` e `POST /api/suppliers/{id}/inactivate` |
| Vincular e consultar compras | `PUT /api/purchases/{id}` com `supplierId` e `reference`, `GET /api/purchases/{id}` e `GET /api/purchases?supplierId={id}` |

- A pilha isolada `erp-e12` passou em **11 grupos de aceite HTTP** e **10 testes no Chrome** com PostgreSQL 17.12. O aceite de E12 verificou busca, paginação, código duplicado, permissões com HTTP 403 e repetição concorrente do vínculo. A API retornou HTTP 409 para novo rascunho após a inativação. O documento anterior continuou acessível, com o código e o nome usados antes da edição.
- O teste de interface percorreu cadastro, busca, vínculo, edição, inativação e consulta ao histórico. Depois do reinício de `db`, `api` e `web`, o teste HTTP recuperou o mesmo fornecedor inativo e o mesmo documento. Uma tentativa de downgrade na pilha isolada foi rejeitada com os registros preservados.
- Build Release com zero erros e avisos, TypeScript, ESLint, formatação .NET e verificação do modelo EF passaram. `node scripts/acceptance.mjs --cards=E12` e `npm --prefix frontend run test:ui -- --grep E12` executam os aceites focados na pilha indicada por `ERP_URL`.
- A instância da porta 8080 recebeu a migração no banco existente. A venda fictícia `4E58E719` continuou presente. O Chrome abriu **Fornecedores** em 390 px e a API devolveu HTTP 200. Os três serviços ficaram saudáveis.

## Piloto local E13–E25

Premissas confirmadas em 30 de novembro de 2026. Uma loja e um estoque, operação online, dados fictícios e registro manual de Pix externo e cartão em uma parcela. A rodada usa Chrome e Docker Compose local. A empresa não indicou arquivo de catálogo nem data de corte anterior. O piloto oferece um CSV próprio e registra a data de corte informada em cada carga.

A coordenação manteve as migrações, o roteamento, os vínculos de estoque e a suíte de aceite. Compras, clientes, importação e recuperação tiveram responsáveis com arquivos exclusivos no checkout. E14 e E18 passaram antes da atribuição de E15 e E23 e do início de E19. E20 começou após o aceite de E19.

- E13. O recebimento de seis unidades levou um produto de 10 a 16 e criou uma obrigação de R$ 90,00. A submissão concorrente repetiu a resposta e deixou um movimento. O rascunho não alterou o estoque. API e Chrome passaram.
- E14. A baixa concorrente repetida registrou uma saída bancária de R$ 40,00 e deixou R$ 60,00 de um título de R$ 100,00. A API protegeu operação, perfil e limite, e o Chrome exibiu conta e histórico.
- E15. A compra de R$ 100,00 corrigida preservou os itens e a baixa de R$ 40,00. Compensou quatro unidades, encerrou a parte a pagar e gerou crédito de R$ 40,00. O Chrome percorreu correção e liquidação. Testes por API confirmaram recusa sem efeitos quando havia estoque insuficiente. A checagem adicional de concorrência repetiu quatro vezes a disputa entre pagamento e correção e reconciliou um único crédito em cada compra.
- E16. A API e o Chrome passaram na busca e no vínculo opcional. A edição do cadastro preservou o nome que consta na venda confirmada.
- E17–E18. O Pix entrou após confirmação manual do crédito. O cartão de R$ 100,00 ficou pendente até a liquidação com taxa de R$ 3,00 e crédito líquido de R$ 97,00. API e Chrome confirmaram os estados. As chamadas concorrentes registraram um crédito único.
- E19. A devolução de uma de três unidades gerou R$ 25,00 a restituir. A peça avariada ficou registrada sem reposição. O caixa manteve os valores esperados e contados após compensações posteriores. A API testou concorrência, repetição, perfis e a divisão cumulativa de R$ 29,00 em R$ 9,67, R$ 9,66 e R$ 9,67. O Chrome registrou destino e confirmou a restituição. Revisões independentes conferiram a ordem de bloqueios e o rateio.
- E20. Uma venda seguida de estorno invalidou a contagem porque os movimentos haviam mudado, embora o saldo fosse o mesmo. Ajustar de 14 para 13 exigiu motivo e aprovação. Duas aprovações distintas sobre a mesma posição deram HTTP 200 e 409 e geraram um ajuste. A revisão independente apontou a falta de produtos inativos na busca do inventário. A consulta de estoque passou a incluí-los com permissão própria e o PDV manteve sua lista de ativos.
- E21. O relatório do cartão mostrou separadamente R$ 75,00 vendidos, R$ 3,00 de taxa e R$ 72,00 recebidos. Um cartão pendente ficou a receber. A venda em dinheiro e seu cancelamento geraram lançamentos opostos. A devolução, o título de R$ 60,00 em aberto, o ajuste e o caixa levaram aos documentos. O saldo de estoque é o atual e seus movimentos usam o período. As pendências usam a posição na data final. A revisão independente identificou a transição histórica do horário de verão de São Paulo, agora coberta por teste API. A revisão no Chrome também abriu devolução, liquidação, baixa, carga inicial, contagem e fechamento em 390 px.
- E22. A prévia mostrou erros antes da gravação e a confirmação repetida preservou um produto por SKU. API e Chrome passaram com CSV UTF-8 separado por ponto e vírgula.
- E23. A carga conciliou a abertura de 10 sem alterar o saldo de 8 após uma venda e registrou outro saldo de 4. O ensaio registrou R$ 100,00 a pagar e R$ 80,50 a receber com origem e corte. A baixa do título de abertura deixou R$ 60,00 em aberto. A concorrência entre carga e venda com a mesma referência deixou uma única operação. API e Chrome, inclusive em 390 px, confirmaram o histórico.
- E24. A restauração final usou `erp-piloto_pgdata` como origem e `erp-recuperacao_pgdata` como destino. Os manifestos de 31 tabelas coincidiram. A autenticação e o relatório da cópia deram os mesmos dados da origem, incluindo 48 lançamentos de vendas, 138 movimentos de estoque, 33 pendências e 6 fechamentos. O RTO observado foi 13,819 s e o RPO observado 1,458 s, dentro dos limites locais de 300 s. O relatório está em `.local/recovery-20261130T164928Z-erp-recuperacao-226db9df5aa94ca691fc7fd1849be222/report.json`. [Recuperação e suporte](recuperacao.md)
- E25. Caixa, estoque, financeiro e gerência foram exercitados por automação local. O estoque saiu de 10 para 8 na venda em dinheiro e terminou em 10 depois de compra, vendas externas, devolução e ajuste. O caixa fechou com R$ 150,00 esperados e R$ 149,00 contados. A obrigação da compra ficou em R$ 80,00, a venda líquida em R$ 125,00 e o recebimento líquido em R$ 122,00. A devolução tornou uma contagem obsoleta. A API retornou 409, o operador simulado descartou a contagem e a gerência aprovou o novo ajuste. O estado com os documentos do ensaio e a ocorrência está em `.local/piloto-acceptance-state.json`. [Roteiro do piloto](piloto.md)

## Verificação do piloto

| Fase | Resultado |
| --- | --- |
| API em Docker Compose | 23 grupos de aceite passaram, de E02 a E23 e E25. E24 passou separadamente com restauração. |
| Chrome | 21 percursos passaram, de E03 a E23. Revisões independentes também conferiram E20 a 430 px e E21 e E23 a 390 px. |
| Persistência | Depois de reiniciar `db`, `api` e `web`, a consulta confirmou venda, disputa, estorno, fornecedor e os documentos do piloto. |
| Build e esquema | Release da API sem avisos ou erros e formatação C# aprovada. Build da interface com TypeScript e lint passaram. O EF confirmou que o modelo corresponde à última migração. |
| Cobertura | A API instrumentada cobriu 3.177 de 3.495 linhas (90,9%) nos casos E03–E23 e E25, excluídas as migrações geradas e a fábrica de design. Evidência em `.local/pilot-api-coverage.cobertura.xml`. |
| Permissões e revisão | Os aceites da API passaram com perfis permitidos e recusados, incluindo estoque, baixa, devolução e relatório. Revisões independentes conferiram os fluxos de correção, restituição, contagem, carga, relatório e recuperação. |
| Desempenho observado | Com 120 SKUs no CSV e quatro perfis simulados, a prévia levou 76 ms, a importação 209 ms, a confirmação da venda 98 ms, o recebimento da compra 52 ms e a consulta simultânea dos quatro perfis 79 ms. São medições da execução local. |

A instância habitual no [endereço da porta 8080](http://127.0.0.1:8080) recebeu as migrações no volume anterior. O backup anterior à atualização está em `.local/erp-demo-antes-do-piloto-20261130T164823Z.dump`. O Chrome em 390 px conferiu o novo menu de relatórios. O produto `DEMO-AURORA-CAFE` continuou com estoque 8, e a venda `4E58E719` continuou vinculada a um recebimento. A [pilha do ensaio](http://127.0.0.1:18084) conserva os documentos e saldos usados nos testes do piloto.

## Bloqueios

- E02, resolvido. O terminal padrão isolado não enxerga o Docker Desktop nem alcança os registros. A coordenação usou a conta Windows autorizada para iniciar o Docker já instalado e executar builds e testes locais.

- E08, resolvido. O subagente recebeu erro de créditos depois de gravar o backend. A coordenação assumiu a interface, a migração e o aceite a partir dos arquivos gravados.

- CI local, resolvido. O primeiro ensaio encontrou o cache relativo do Act incompatível com o caminho de trabalho no Windows. O ensaio seguinte detectou erro no reaproveitamento de cookies do cliente de teste após a troca de perfil. O caminho absoluto do cache e o tratamento de cookies foram confirmados na execução final.

- E20, resolvido. A primeira consulta de contagem no Compose retornou HTTP 500 porque o EF não traduziu um filtro depois da projeção. Filtrar e ordenar a entidade antes da projeção resolveu. A revisão e o novo teste confirmaram também a seleção de produto inativo no inventário.
