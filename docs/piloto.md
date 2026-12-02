# Ensaio do piloto

O piloto usa uma loja, um estoque, operação online e dados fictícios. Os quatro papéis de operação foram exercitados por automação no Compose. O ensaio usa teclado e Chrome e confirma os pagamentos externos com referências simuladas. A trilha fiscal e os periféricos de uma loja são condições de uma futura operação real.

## Papéis

| Perfil | Responsabilidade no ensaio |
| --- | --- |
| Gerência | Conferir o catálogo e os saldos iniciais, aprovar o ajuste e conciliar os relatórios. |
| Caixa | Registrar vendas, identificar o cliente quando necessário e registrar a contagem do caixa. |
| Estoque | Receber a compra, conferir o saldo e lançar o motivo da divergência. |
| Financeiro | Confirmar as saídas e os recebimentos externos, conferir referências e conciliar os saldos. |
| Suporte | Guardar as evidências, simular a falha e conferir a restauração em outro volume. |

O administrador cadastra os usuários e atribui os perfis. Os papéis humanos e as responsabilidades de aceite de uma loja podem ser acordados quando houver um piloto real.

## Percurso para repetir o ensaio

1. Em **Importar catálogo**, use um CSV UTF-8 com as colunas `sku;nome;categoria;unidade;preco;codigo_barras`. Confira a prévia antes de gravar. Cadastre o fornecedor fictício em **Compras e fornecedores** e o cliente em **Clientes**.
2. Abra 10 unidades a R$ 25,00 em **Estoque**. Em **Saldos de abertura**, informe a origem e a data de corte da simulação. Inclua as mesmas 10 unidades, um título a pagar de R$ 80,00 e um a receber de R$ 30,00. Confira que a abertura existente foi conciliada e que cada título conservou o vínculo com a carga.
3. Em **Caixa**, abra com R$ 100,00. Venda duas unidades em dinheiro e confira saldo 8 e recebimento de R$ 50,00. Feche o caixa com contagem de R$ 149,00. O esperado é R$ 150,00 e a diferença é −R$ 1,00.
4. Em **Compras e fornecedores**, receba seis unidades com custo unitário de R$ 20,00. Em **Contas a pagar**, registre R$ 40,00 de saída sobre a obrigação de R$ 120,00. Confira saldo R$ 80,00, conta e histórico.
5. Faça uma venda de três unidades no cartão com cliente vinculado. Em **Cartões a receber**, registre a liquidação de R$ 75,00 com taxa de R$ 3,00. Confirme R$ 72,00 líquidos. Faça outra venda de uma unidade com Pix externo e registre o crédito já conferido.
6. Inicie uma contagem. Em **Vendas**, devolva uma unidade íntegra da venda de cartão. Confira a reposição e os R$ 25,00 pendentes. Confirme manualmente a restituição. A movimentação invalida a contagem iniciada. Descarte o documento obsoleto, faça nova contagem de 10 unidades, informe o motivo e aprove o ajuste de −1.
7. Em **Relatórios operacionais**, compare os documentos do cenário. A venda líquida é R$ 125,00 e o recebimento líquido é R$ 122,00. Confira estoque 10, obrigação da compra R$ 80,00, título inicial a receber de R$ 30,00 e caixa contado de R$ 149,00. A posição das pendências usa a data final do filtro. Os recebíveis iniciais ficam em consulta na carga e no relatório. **Cartões a receber** liquida os recebíveis das vendas de cartão registradas no ERP.
8. Execute a restauração do [procedimento de recuperação](recuperacao.md). Confira o resultado, registre ocorrências e aceite o encerramento quando os documentos e valores estiverem conciliados.

## Verificação automatizada

Na raiz do ERP, com a pilha do piloto em execução, use `node scripts/acceptance.mjs --cards=E25`. Defina `ERP_URL` para a porta da pilha e `ERP_TEST_PROJECT` para seu projeto Compose. A execução integral com `node scripts/acceptance.mjs` grava o estado usado por `--persisted`, com IDs dos documentos do ensaio, tempos locais e a ocorrência de recontagem.

O [registro de execução](execucao.md) reúne os resultados do Chrome, a conciliação final e a medição da recuperação.
