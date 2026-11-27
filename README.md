# Vértice ERP

Demonstração local de varejo para uma loja, com operação online e dados fictícios. Usa ASP.NET Core 10, React com TypeScript e PostgreSQL 17.

## Executar

Com Docker Desktop iniciado em modo Linux, ou Docker Engine com o plugin Compose, execute na pasta do ERP:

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

## Verificar

```sh
node scripts/acceptance.mjs --cards=E02
```

O [registro de execução](docs/execucao.md) acompanha os cartões e suas evidências.
