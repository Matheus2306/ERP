# Vértice ERP

ERP piloto local de varejo para uma loja, com operação online e dados fictícios. Usa ASP.NET Core 10, React com TypeScript e PostgreSQL 17.

## Executar

Use Docker Desktop em modo Linux ou Docker Engine com o plugin Compose. Execute o comando na pasta do ERP.

```sh
docker compose up -d --build --wait
```

A interface abre em [http://127.0.0.1:8080](http://127.0.0.1:8080). O Compose publica a interface e a API no loopback, através do mesmo endereço. A API aplica as migrações do banco na inicialização. O PostgreSQL usa um volume nomeado para preservar os dados entre reinícios.

| Variável no Compose | Padrão para a demonstração |
| --- | --- |
| `ERP_PORT` | `8080` |
| `ERP_DB_PASSWORD` | `erp-demo-db` |
| `ERP_DEMO_ADMIN_EMAIL` | `admin@erp.local` |
| `ERP_DEMO_ADMIN_PASSWORD` | `VarejoDemo2026!` |

Defina as variáveis em `.env` antes da primeira inicialização, se precisar substituir os valores fictícios. O arquivo fica fora do Git. `docker compose stop` interrompe os serviços e mantém os dados.

## Operar a demonstração

1. Entre com a conta administrativa da tabela. Em **Loja e usuários**, cadastre operadores e atribua um perfil. Perfis nomeados usam os conjuntos de permissões de administrador, gerente, caixa, estoque ou financeiro.
2. Em **Produtos**, cadastre um item fictício com SKU único e preço. Em **Estoque**, selecione o produto e confirme a abertura de 10 unidades.
3. Em **Caixa**, abra uma sessão com o fundo de troco e o motivo. Em **Vendas**, procure o SKU, adicione 2 unidades, salve o rascunho e confirme em dinheiro.
4. Confira o saldo de 8 unidades e o recebimento na sessão do caixa. Feche a sessão com o valor contado. Um administrador ou gerente pode estornar a venda com motivo. O estoque e o caixa mostram os lançamentos compensatórios.

O [roteiro do piloto](docs/piloto.md) percorre compras, pagamentos, devoluções, inventário, importação, saldos de abertura e relatórios.

## Verificar

Com Node.js 24 ou superior e Chrome disponíveis, rode as suítes na stack local. O teste HTTP cria dados fictícios com identificadores próprios e imprime a prova da disputa pela última unidade.

```sh
node scripts/acceptance.mjs
npm --prefix frontend ci
npm --prefix frontend run test:ui
docker compose restart db api web
docker compose up -d --wait
node scripts/acceptance.mjs --persisted
```

Para apontar as suítes a outra porta, defina `ERP_URL` com a URL completa. Se substituir as credenciais no Compose, disponibilize `ERP_DEMO_ADMIN_EMAIL` e `ERP_DEMO_ADMIN_PASSWORD` também no terminal que roda os testes.

O workflow de CI usa uma pilha própria e define `ERP_TEST_PROJECT` com o nome do projeto Compose. Nesse modo, o teste espera as duas confirmações chegarem ao bloqueio de estoque do PostgreSQL e força um erro de commit para verificar a reversão da transação.

## Migrações e recuperação

A migração é aplicada na partida da API. Para guardar um ponto de recuperação antes de alterar o esquema, gere um dump completo e copie-o para um local fora do Git.

```powershell
New-Item -ItemType Directory -Force .local | Out-Null
docker compose exec -T db pg_dump -U erp -d erp -Fc -f /tmp/erp.dump
docker compose cp db:/tmp/erp.dump .local/erp.dump
```

O [procedimento de recuperação](docs/recuperacao.md) usa um projeto Docker Compose separado, confere os dados restaurados e mede RTO e RPO.

O [registro de execução](docs/execucao.md) acompanha os cartões e suas evidências.
