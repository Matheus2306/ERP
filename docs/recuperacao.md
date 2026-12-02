# E24 · Recuperação e suporte

O ensaio usa uma loja fictícia, operação online e dois projetos Docker Compose locais. A origem é `erp-piloto`, na porta `18084`, e a restauração ocorre em `erp-recuperacao`, na porta `18085`. Cada projeto usa seu próprio volume PostgreSQL.

## Executar e conferir o ensaio

Na raiz do ERP, inicie a origem e execute os cenários de operação do piloto antes de gerar o backup. Deixe a porta de destino livre e use um nome de projeto sem volumes ou contêineres anteriores.

```powershell
$env:ERP_PORT = '18084'
docker compose -p erp-piloto up --build -d --wait
./scripts/pilot-recovery.ps1
```

O script exporta um snapshot PostgreSQL comum ao `pg_dump` e ao manifesto da origem. No destino, sobe as mesmas imagens, restaura o arquivo em transação, testa a interface e a saúde da API e confere a quantidade de linhas e o SHA-256 do conteúdo de cada tabela. Essa conferência cobre também saldos, documentos, eventos e seus vínculos.

A pasta `.local/recovery-*` contém `erp.dump`, os manifestos `source.json` e `restored.json`, a configuração das imagens `compose.images.json` e `report.json`. O relatório registra os volumes montados, o hash do backup, os horários em UTC e o resultado da conferência. O aceite exige `status` igual a `passed`, `matchingTables` igual a `true` e HTTP 200 na interface e na API.

- O **RTO observado** vai da declaração de falha simulada até a interface, a API e as tabelas do destino estarem conferidas.
- O **RPO observado** é o intervalo entre o snapshot recuperado e a falha simulada. Ele mede a janela de operações a conciliar. Os registros introduzidos nessa janela precisam ser conferidos individualmente.
- Os limites locais são de **300 segundos** para cada métrica e podem ser ajustados por `-MaxRtoSeconds` e `-MaxRpoSeconds`. A medição pressupõe Docker ativo, imagens já disponíveis, backup acessível e o volume de dados do ensaio.

## Atender uma falha

1. O operador anota o horário, a tela, o erro e os identificadores dos últimos documentos visíveis e comunica o suporte do piloto. O gerente pausa a operação e registra o horário da pausa. Se houve Pix ou cartão externo, o financeiro reúne as referências operacionais e os comprovantes correspondentes.
2. O suporte registra o incidente, consulta `docker compose ps`, `docker compose logs --since 15m db api web` no projeto afetado e testa `/api/health` pela porta publicada. Se a origem voltar a responder, confira os últimos documentos e saldos antes da retomada. Se for preciso restaurar, separe o backup íntegro mais recente, anote seu horário e compare seu SHA-256 ao `backupSha256` em `report.json`.
3. Restaure em projeto, porta e volume novos. A origem do ensaio continua disponível enquanto o destino é verificado. Para usar um backup já arquivado, aponte `$pasta` para o resultado do ensaio e use as imagens indicadas no arquivo de configuração gerado. Confira os códigos de saída à medida que executar os comandos.

   ```powershell
   $pasta = 'caminho-da-pasta-de-evidencias'
   $resgate = 'erp-retomada-piloto'
   $env:ERP_PORT = '18088'
   $config = Join-Path $pasta 'compose.images.json'
   $arquivo = Join-Path $pasta 'erp.dump'
   docker compose -p $resgate -f compose.yaml -f $config up -d --no-build --pull never --wait db
   docker compose -p $resgate -f compose.yaml -f $config cp $arquivo db:/tmp/erp-dump.pgdump
   docker compose -p $resgate -f compose.yaml -f $config exec -T db pg_restore -U erp -d erp --no-owner --no-privileges --exit-on-error --single-transaction /tmp/erp-dump.pgdump
   docker compose -p $resgate -f compose.yaml -f $config exec -T db rm -f /tmp/erp-dump.pgdump
   docker compose -p $resgate -f compose.yaml -f $config up -d --no-build --pull never --wait
   ```

4. O suporte valida a interface, `/api/health` e os documentos de amostra. O gerente confere o saldo e o fechamento de caixa. O estoque compara os últimos movimentos e quantidades. O financeiro concilia títulos, recebíveis e pagamentos externos com a janela posterior ao snapshot antes de autorizar qualquer ajuste. Cada correção fica vinculada ao documento e ao incidente.
5. O gerente autoriza a retomada após a conferência, registra horário, RTO, RPO, pendências e responsáveis. Se houver divergência ou os limites forem excedidos, o suporte preserva os artefatos e o gerente mantém a operação pausada até decidir com os responsáveis como conciliar.

Ao terminar a inspeção da cópia, `docker compose -p erp-recuperacao stop` para seus contêineres e conserva o volume e os arquivos de evidência.
