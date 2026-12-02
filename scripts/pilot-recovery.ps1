#requires -Version 7.0

[CmdletBinding()]
param(
    [ValidatePattern('^[a-z0-9][a-z0-9_-]*$')]
    [string]$SourceProject = 'erp-piloto',
    [ValidateRange(1, 65535)]
    [int]$SourcePort = 18084,
    [ValidatePattern('^[a-z0-9][a-z0-9_-]*$')]
    [string]$TargetProject = 'erp-recuperacao',
    [ValidateRange(1, 65535)]
    [int]$TargetPort = 18085,
    [string]$OutputPath = (Join-Path $PSScriptRoot '../.local'),
    [ValidateRange(1, 86400)]
    [int]$MaxRtoSeconds = 300,
    [ValidateRange(1, 86400)]
    [int]$MaxRpoSeconds = 300
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

if ($SourceProject -eq $TargetProject -or $SourcePort -eq $TargetPort -or 'erp-demo' -in @($SourceProject, $TargetProject)) {
    throw 'Use projetos distintos com portas distintas. O projeto erp-demo está reservado.'
}

$docker = (Get-Command docker -CommandType Application | Select-Object -First 1).Source
$projectDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$compose = @('compose', '--project-directory', $projectDirectory, '-f', (Join-Path $projectDirectory 'compose.yaml'))
$source = $compose + @('-p', $SourceProject)
$target = $compose + @('-p', $TargetProject)
$services = @('db', 'api', 'web')
$originalPort = $env:ERP_PORT

function Invoke-DockerCommand {
    param([string[]]$Arguments, [string]$InputText)

    if ($PSBoundParameters.ContainsKey('InputText')) {
        $output = @($InputText | & $docker @Arguments 2>&1)
    } else {
        $output = @(& $docker @Arguments 2>&1)
    }
    $code = $LASTEXITCODE
    if ($code -ne 0) {
        throw "Docker retornou $code ao executar $($Arguments -join ' '). $($output -join [Environment]::NewLine)"
    }
    $output | ForEach-Object { $_.ToString() }
}

function Assert-ProjectPort {
    param([string[]]$Arguments, [int]$Port)

    $binding = (Invoke-DockerCommand ($Arguments + @('port', 'web', '80'))) -join ''
    if ($binding -cne "127.0.0.1:$Port") {
        throw "A porta publicada deve ser 127.0.0.1:$Port. Encontrada $binding."
    }
}

function Assert-FreshTarget {
    $containers = @(Invoke-DockerCommand ($target + @('ps', '-a', '-q')))
    $projectVolumes = @(Invoke-DockerCommand @('volume', 'ls', '-q', '--filter', "label=com.docker.compose.project=$TargetProject"))
    $allVolumes = @(Invoke-DockerCommand @('volume', 'ls', '-q'))
    if ($containers.Count -gt 0 -or $projectVolumes.Count -gt 0 -or "${TargetProject}_pgdata" -in $allVolumes) {
        throw "O destino $TargetProject já tem contêineres ou um volume. Use outro nome de projeto."
    }
}

function Get-ProjectDataVolume {
    param([string[]]$Arguments, [string]$Project)

    $containers = @(Invoke-DockerCommand ($Arguments + @('ps', '-q', 'db')))
    if ($containers.Count -ne 1) {
        throw "O projeto $Project deve ter exatamente um contêiner PostgreSQL em execução."
    }
    $mountFormat = '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Type}}|{{.Name}}{{end}}{{end}}'
    $mount = (Invoke-DockerCommand @('inspect', '--format', $mountFormat, $containers[0])) -join ''
    $expectedVolume = "${Project}_pgdata"
    if ($mount -cne "volume|$expectedVolume") {
        throw "Volume PostgreSQL inesperado em $Project. Encontrado $mount."
    }
    $expectedVolume
}

function Start-SnapshotSession {
    $startInfo = [Diagnostics.ProcessStartInfo]::new($docker)
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $startInfo.RedirectStandardInput = $true
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    foreach ($argument in ($source + @('exec', '-T', 'db', 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'erp', '-d', 'erp'))) {
        $startInfo.ArgumentList.Add($argument)
    }
    [Diagnostics.Process]::Start($startInfo)
}

function Get-TableManifest {
    param([string[]]$Arguments, [string]$SnapshotId)

    $snapshotSql = ''
    if ($SnapshotId) {
        $snapshotSql = "SET TRANSACTION SNAPSHOT '$SnapshotId';"
    }
    $query = @"
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
$snapshotSql
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle TO 'ISO, YMD';
SELECT format(`$query`$
    SELECT %L, count(*), encode(sha256(convert_to(
        coalesce(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex')
    FROM (
        SELECT encode(sha256(convert_to(to_jsonb(row_data)::text, 'UTF8')), 'hex') AS row_hash
        FROM %I.%I AS row_data
    ) AS hashes;
`$query`$, tablename, schemaname, tablename)
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename COLLATE "C"
\gexec
COMMIT;
"@
    $lines = @(Invoke-DockerCommand -Arguments ($Arguments + @('exec', '-T', 'db', 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'erp', '-d', 'erp')) -InputText $query)
    if ($lines.Count -eq 0) {
        throw 'Nenhuma tabela encontrada no banco do ERP.'
    }
    foreach ($line in $lines) {
        if ($line -cnotmatch '^([A-Za-z0-9_]+)\|([0-9]+)\|([0-9a-f]{64})$') {
            throw "Linha inesperada no manifesto PostgreSQL. $line"
        }
        [pscustomobject]@{ table = $Matches[1]; rows = [long]$Matches[2]; sha256 = $Matches[3] }
    }
}

$mutex = [Threading.Mutex]::new($false, "erp-e24-recovery-$TargetProject")
$hasLock = $false
$runDirectory = $null
$report = $null
$clock = $null
try {
    try {
        $hasLock = $mutex.WaitOne(0)
    } catch [Threading.AbandonedMutexException] {
        $hasLock = $true
    }
    if (!$hasLock) {
        throw "Já há um ensaio em andamento para $TargetProject."
    }

    $env:ERP_PORT = [string]$SourcePort
    Assert-ProjectPort $source $SourcePort
    Assert-FreshTarget
    $sourceVolume = Get-ProjectDataVolume -Arguments $source -Project $SourceProject

    $imageIds = [ordered]@{}
    foreach ($service in $services) {
        $containers = @(Invoke-DockerCommand ($source + @('ps', '-q', $service)))
        if ($containers.Count -ne 1) {
            throw "A origem deve ter exatamente um contêiner em execução do serviço $service."
        }
        $state = Invoke-DockerCommand @('inspect', '--format', '{{.State.Status}}|{{.State.Health.Status}}|{{.Image}}', $containers[0])
        if ($state -cnotmatch '^running\|healthy\|(sha256:[0-9a-f]{64})$') {
            throw "O serviço $service da origem deve estar saudável. Encontrado $state."
        }
        $imageIds[$service] = $Matches[1]
    }

    $runId = [Guid]::NewGuid().ToString('N')
    $runTime = [DateTimeOffset]::UtcNow.ToString('yyyyMMddTHHmmssZ')
    $runDirectory = (New-Item -ItemType Directory -Path (Join-Path $OutputPath "recovery-$runTime-$TargetProject-$runId") -Force).FullName
    $reportPath = Join-Path $runDirectory 'report.json'
    $dumpPath = Join-Path $runDirectory 'erp.dump'
    $tempDump = "/tmp/erp-recovery-$runId.dump"
    $baseUrl = "http://127.0.0.1:$TargetPort"
    $report = [ordered]@{
        scenario = 'simulated-unavailability-local-fictional-data'; status = 'running'
        sourceProject = $SourceProject; sourcePort = $SourcePort; sourceImages = $imageIds; sourceVolume = $sourceVolume
        targetProject = $TargetProject; targetPort = $TargetPort; targetUrl = $baseUrl
        targetVolume = $null
        snapshotAtUtc = $null; failureAtUtc = $null; recoveredAtUtc = $null
        backupBytes = $null; backupSha256 = $null
        rtoSeconds = $null; maxRtoSeconds = $MaxRtoSeconds
        rpoSeconds = $null; maxRpoSeconds = $MaxRpoSeconds
        webStatusCode = $null; apiStatusCode = $null
        comparedTables = 0; matchingTables = $null; divergentTables = @(); error = $null
    }

    $pinnedServices = [ordered]@{}
    foreach ($service in $services) {
        $tag = "erp-local-recovery-${service}:$runId"
        Invoke-DockerCommand @('image', 'tag', $imageIds[$service], $tag) | Out-Null
        $pinnedServices[$service] = @{ image = $tag; pull_policy = 'never' }
    }
    $overridePath = Join-Path $runDirectory 'compose.images.json'
    @{ services = $pinnedServices } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $overridePath -Encoding utf8
    $restoreCompose = $target + @('-f', $overridePath)

    Write-Host "Gerando backup e manifesto da origem $SourceProject."
    $capture = Start-SnapshotSession
    $captureErrors = $capture.StandardError.ReadToEndAsync()
    try {
        $capture.StandardInput.WriteLine('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;')
        $capture.StandardInput.WriteLine("SELECT pg_export_snapshot() || '|' || extract(epoch from transaction_timestamp())::text;")
        $capture.StandardInput.Flush()
        $snapshotLine = $capture.StandardOutput.ReadLineAsync()
        if (!$snapshotLine.Wait([TimeSpan]::FromSeconds(30)) -or $snapshotLine.Result -cnotmatch '^([0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9A-Fa-f]+)\|([0-9]+(?:\.[0-9]+)?)$') {
            throw 'O PostgreSQL não retornou um snapshot válido da origem.'
        }
        $snapshotId = $Matches[1]
        $snapshotEpoch = [double]::Parse($Matches[2], [Globalization.CultureInfo]::InvariantCulture)
        $snapshotAt = [DateTimeOffset]::UnixEpoch.AddSeconds($snapshotEpoch)
        $report.snapshotAtUtc = $snapshotAt.ToString('o')

        try {
            Invoke-DockerCommand ($source + @('exec', '-T', 'db', 'pg_dump', '-U', 'erp', '-d', 'erp', '-Fc', '--no-owner', '--no-privileges', "--snapshot=$snapshotId", "--file=$tempDump")) | Out-Null
            Invoke-DockerCommand ($source + @('cp', "db:$tempDump", $dumpPath)) | Out-Null
        } finally {
            Invoke-DockerCommand ($source + @('exec', '-T', 'db', 'rm', '-f', $tempDump)) | Out-Null
        }
        $sourceManifest = @(Get-TableManifest -Arguments $source -SnapshotId $snapshotId)
        $capture.StandardInput.WriteLine('COMMIT;')
        $capture.StandardInput.Close()
        if (!$capture.WaitForExit(30000) -or $capture.ExitCode -ne 0) {
            $details = if ($captureErrors.IsCompletedSuccessfully) { $captureErrors.Result } else { '' }
            throw "A sessão de snapshot não encerrou normalmente. $details"
        }
    } finally {
        if (!$capture.HasExited) {
            $capture.Kill($true)
        }
        $capture.Dispose()
    }

    $report.backupBytes = (Get-Item -LiteralPath $dumpPath).Length
    if ($report.backupBytes -le 0) {
        throw 'O arquivo de backup está vazio.'
    }
    $report.backupSha256 = (Get-FileHash -LiteralPath $dumpPath -Algorithm SHA256).Hash.ToLowerInvariant()
    ConvertTo-Json -InputObject $sourceManifest -Depth 4 | Set-Content -LiteralPath (Join-Path $runDirectory 'source.json') -Encoding utf8

    $env:ERP_PORT = [string]$TargetPort
    Assert-FreshTarget
    $failureAt = [DateTimeOffset]::UtcNow
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $report.failureAtUtc = $failureAt.ToString('o')
    $report.rpoSeconds = [Math]::Round(($failureAt - $snapshotAt).TotalSeconds, 3)
    Write-Host "Iniciando a recuperação no projeto isolado $TargetProject."
    Invoke-DockerCommand ($restoreCompose + @('up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '120', 'db')) | Out-Null
    $report.targetVolume = Get-ProjectDataVolume -Arguments $restoreCompose -Project $TargetProject
    Invoke-DockerCommand ($restoreCompose + @('cp', $dumpPath, "db:$tempDump")) | Out-Null
    try {
        Invoke-DockerCommand ($restoreCompose + @('exec', '-T', 'db', 'pg_restore', '-U', 'erp', '-d', 'erp', '--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', $tempDump)) | Out-Null
    } finally {
        Invoke-DockerCommand ($restoreCompose + @('exec', '-T', 'db', 'rm', '-f', $tempDump)) | Out-Null
    }

    Invoke-DockerCommand ($restoreCompose + @('up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '120')) | Out-Null
    Assert-ProjectPort $restoreCompose $TargetPort
    $web = Invoke-WebRequest "$baseUrl/" -NoProxy -TimeoutSec 10
    $api = Invoke-WebRequest "$baseUrl/api/health" -NoProxy -TimeoutSec 10
    $report.webStatusCode = $web.StatusCode
    $report.apiStatusCode = $api.StatusCode
    if ($web.StatusCode -ne 200 -or $api.StatusCode -ne 200 -or ($api.Content | ConvertFrom-Json).status -cne 'ok') {
        throw 'A interface e a API do destino não passaram na checagem HTTP.'
    }

    $restoredManifest = @(Get-TableManifest -Arguments $restoreCompose)
    ConvertTo-Json -InputObject $restoredManifest -Depth 4 | Set-Content -LiteralPath (Join-Path $runDirectory 'restored.json') -Encoding utf8
    $differences = @(Compare-Object -ReferenceObject $sourceManifest -DifferenceObject $restoredManifest -Property table, rows, sha256 -CaseSensitive)
    $report.comparedTables = $sourceManifest.Count
    $report.matchingTables = ($differences.Count -eq 0)
    if (!$report.matchingTables) {
        $report.divergentTables = @($differences.table | Sort-Object -Unique)
        throw "Tabelas divergentes na restauração. $($report.divergentTables -join ', ')."
    }

    $clock.Stop()
    $report.recoveredAtUtc = [DateTimeOffset]::UtcNow.ToString('o')
    $report.rtoSeconds = [Math]::Round($clock.Elapsed.TotalSeconds, 3)
    if ($report.rtoSeconds -gt $MaxRtoSeconds -or $report.rpoSeconds -lt 0 -or $report.rpoSeconds -gt $MaxRpoSeconds) {
        throw "RTO ou RPO observado fora dos limites do ensaio. RTO $($report.rtoSeconds) s e RPO $($report.rpoSeconds) s."
    }
    $report.status = 'passed'
    Write-Host "Restauração conferida em $($report.comparedTables) tabelas. RTO $($report.rtoSeconds) s e RPO $($report.rpoSeconds) s."
} catch {
    if ($null -ne $report) {
        $report.status = 'failed'
        $report.error = $_.Exception.Message
    }
    throw
} finally {
    try {
        if ($null -ne $report) {
            if ($null -ne $clock -and $clock.IsRunning) {
                $report.elapsedSinceFailureSeconds = [Math]::Round($clock.Elapsed.TotalSeconds, 3)
            }
            $report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $reportPath -Encoding utf8
            Write-Host "Relatório gravado em $reportPath"
        }
    } finally {
        $env:ERP_PORT = $originalPort
        if ($hasLock) {
            $mutex.ReleaseMutex()
        }
        $mutex.Dispose()
    }
}
