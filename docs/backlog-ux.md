# Backlog de melhorias da interface do Vértice ERP

A auditoria de 1º de dezembro de 2026 percorreu as 15 áreas do perfil administrador no Chrome, com verificações em larguras de 1366, 768, 390 e 320 px. A numeração indica a ordem sugerida de implementação. Use as caixas de seleção para acompanhar o aceite de cada ajuste.

## Prioridade alta

### 1. Preservar a venda em montagem

Em **Vendas**, adicione duas unidades de **Café Aurora 250 g** e aplique R$ 3,00 de desconto. O total fica em R$ 22,00. Abra **Caixa** e volte para **Vendas**. A montagem fica vazia e o total volta a R$ 0,00. Acionar **Nova venda** com itens em tela também limpa a montagem imediatamente.

Preserve a montagem ao trocar de módulo. Ao iniciar outra venda com alterações pendentes, peça confirmação explícita de descarte.

- [x] O retorno de **Caixa** ou de outro módulo recupera os itens, as quantidades e o desconto da venda em montagem.
- [x] **Nova venda** com alterações pendentes oferece **Continuar venda** e **Descartar e iniciar nova venda**.
- [x] Com a montagem vazia, **Nova venda** abre diretamente.

### 2. Exibir a ação Adicionar na venda pelo celular

Em **Vendas**, abra a consulta de produtos em 390 px. A tabela tem 445 px de conteúdo em uma área de 316 px. Parte do preço fica cortada e **Adicionar** só aparece depois da rolagem lateral.

Em telas estreitas, apresente cada resultado com nome, saldo disponível, preço e **Adicionar** juntos. Permita identificar o produto associado a cada botão pelo seu nome acessível.

- [x] Em 320 e 390 px, nome, saldo, preço e **Adicionar** aparecem juntos, sem rolagem lateral.
- [x] Acionar **Adicionar** por toque ou teclado atualiza os itens e o total da venda.

## Prioridade média

### 3. Mostrar o início da tela ao trocar de módulo

Em 1366 × 768 px, abra **Vendas**, role cerca de 250 px e acione **Estoque** no menu com Enter. A tela mantém parte da rolagem anterior, o título fica acima da área visível e o foco permanece no menu.

Ao selecionar outro módulo pelo menu, mostre o topo do conteúdo e direcione o foco para o título da nova tela.

- [x] Ao abrir **Estoque** depois de rolar **Vendas**, o título de **Estoque** aparece na área visível com mouse e teclado.
- [x] Pelo teclado, o título recebe foco e o próximo Tab avança para o primeiro controle do conteúdo.

### 4. Retomar o rascunho depois de consultar o caixa

Com o caixa fechado, abra um rascunho salvo em **Vendas**, selecione **Dinheiro** e siga **Ir para o caixa**. Ao usar **Voltar** no navegador, **Vendas** mostra uma montagem vazia. Para continuar, é preciso buscar e reabrir o rascunho no histórico.

Mantenha a referência do rascunho nesse percurso e ofereça **Voltar à venda** na tela **Caixa**.

- [x] **Voltar à venda** reabre o rascunho de origem com seus itens e valores salvos.
- [x] Se o caixa foi aberto nesse percurso, a venda recuperada reconhece a sessão disponível para pagamento em dinheiro.
- [x] Se o operador decidir voltar com o caixa ainda fechado, consegue retomar o mesmo rascunho.

### 5. Atualizar a lista ao limpar a busca de produtos

Em **Buscar produtos**, pesquise um termo inexistente. Com o foco no campo, pressione Esc. O campo fica vazio e a mensagem **Nenhum produto ativo encontrado** permanece até uma nova submissão.

Ao limpar a busca, limpe o filtro aplicado e recarregue os produtos ativos.

- [x] Limpar o campo com Esc atualiza a lista para a consulta sem filtro.
- [x] A mensagem do filtro anterior desaparece durante a atualização.
- [x] Uma nova pesquisa por nome, SKU ou código de barras atualiza a lista com o novo filtro.

### 6. Explicar o motivo da rejeição de um período

Em **Relatórios operacionais**, use 01/12/2026 como data inicial e 27/11/2026 como data final. Ao aplicar, a mensagem destaca o limite de 366 dias e a data de hoje. O erro desse intervalo é a ordem das datas.

Mostre a mensagem junto ao campo a corrigir. Para datas invertidas, use **A data final deve ser igual ou posterior à data inicial**. Use mensagens específicas para datas futuras e períodos que excedam o limite.

- [x] Datas invertidas exibem a orientação sobre a ordem do intervalo junto ao campo **Data final**.
- [x] Data futura e intervalo acima do limite recebem orientações próprias.
- [x] Corrigir as datas e reaplicar remove o aviso e atualiza o período exibido no resumo.

## Melhorias de orientação

### 7. Dar destaque às tarefas de início de operação

Em 390 × 844 px, o menu de 15 itens ocupa 375 px de altura. Na **Visão geral**, o primeiro atalho começa a 748 px do topo, e tarefas como abrir o caixa competem com todos os outros atalhos.

Use um menu recolhível em telas estreitas e agrupe as entradas por operação. Destaque **Abrir caixa**, **Nova venda** e **Consultar estoque** na **Visão geral**, respeitando as permissões do perfil.

- [x] Em 390 × 844 px, as primeiras ações operacionais ficam visíveis ao abrir **Visão geral**.
- [x] O menu recolhível abre e fecha por toque e teclado e identifica a área atual.

### 8. Tornar o fluxo de compras encontrável

No perfil administrador, o registro de compras começa em **Fornecedores**. Quando a lista está vazia, a mensagem informa apenas que nenhum fornecedor foi encontrado. Falta indicar como começar uma compra.

Use **Compras e fornecedores** no menu e no título. Na tela vazia, explique que cadastrar um fornecedor é o primeiro passo. Com fornecedores já cadastrados, indique que abrir um fornecedor dá acesso às compras vinculadas.

- [x] O menu identifica o módulo pela palavra **Compras**.
- [x] A tela vazia orienta a cadastrar um fornecedor e oferece acesso a essa ação.
- [x] A lista com registros indica onde iniciar a compra vinculada.

## Validação das correções

Em 1º de dezembro de 2026, os nove cenários do backlog passaram no Chrome, incluindo toque e teclado em 320 e 390 px, o menu em 768 px e a troca de módulo com foco em 1366 × 768 px. A suíte completa passou com 30 testes no Chrome e 23 grupos de aceite da API no Docker Compose. Lint e build com TypeScript também passaram.

Na instância da porta 8080, as 15 áreas receberam foco no título em 1366, 768, 390 e 320 px. A montagem do Café Aurora voltou do Caixa com duas unidades, desconto de R$ 3,00 e total de R$ 22,00.
