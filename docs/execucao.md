# Execução da demonstração

Data de início 27 de novembro de 2026. O recorte E02–E11 usa uma loja, um estoque, operação online e dados fictícios. O PDV trabalha com produtos físicos vendidos por unidade e pagamentos em dinheiro. A disputa de estoque usa duas sessões de operadores na mesma loja.

As premissas da demonstração autorizadas no pedido satisfazem o pré-requisito de E02 para este recorte. A conta, a loja, os operadores e os produtos usados nos testes são fictícios.

## Cartões

| ID | Depende de | Responsável | Estado | Aceite que libera a integração |
| --- | --- | --- | --- | --- |
| E02 | Premissas da demonstração | Coordenação e agente de infraestrutura | Em execução | Interface, API e PostgreSQL sob Compose, CI e persistência após reinício |
| E03 | E02 | A definir | Aguardando | Loja, usuários e perfis, bloqueio e autorização direta na API |
| E04 | E03 | A definir | Aguardando | Criar, editar, inativar e recusar SKU duplicado, preservando referências |
| E05 | E04 | A definir | Aguardando | Buscar por nome, SKU ou código de barras, com paginação e filtro de ativos no PDV |
| E06 | E04 | A definir | Aguardando | Estoque inicial e movimento rastreável, com repetição idempotente |
| E07 | E03 | A definir | Aguardando | Abrir caixa e registrar suprimento e sangria com valor, motivo e responsável |
| E08 | E05, E06 | A definir | Aguardando | Montar e editar rascunho, recalcular total e aplicar desconto autorizado sem baixar estoque |
| E09 | E07, E08 | A definir | Aguardando | Venda em dinheiro atômica, idempotente e com concorrência da última unidade |
| E10 | E07, E09 | A definir | Aguardando | Fechamento com esperado, contado e diferença, bloqueando novos lançamentos comuns |
| E11 | E09, E10 | A definir | Aguardando | Estorno autorizado, compensatório, rastreável e idempotente |

## Integração e evidências

- E02 em execução. Checkout inicialmente vazio. Coordenação mantém o modelo, as migrações, o ponto de entrada e os contratos comuns. O agente de infraestrutura possui apenas Compose, Dockerfiles, proxy e CI.

## Bloqueios

O terminal padrão não enxerga a instalação por usuário do Docker Desktop nem acessa os registros de dependências. A conta Windows usada para as verificações autorizadas detectou Docker Desktop e WSL 2 e alcançou npm, NuGet e Docker Hub. A coordenação está iniciando a instalação já presente.
