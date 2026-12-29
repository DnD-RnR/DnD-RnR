# Zadanie codziennej kopii w Harmonogramie zadań Windows.
# Bez argumentu -Zarejestruj tylko sprawdza warunki i pokazuje, co by powstało.
# Z tym argumentem tworzy zadanie WYŁĄCZONE. Włącza je dopiero osobne polecenie.
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-z0-9-]+$')][string]$ProjectId,
  [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')][string]$Godzina = '18:00',
  [string]$PlikEnv = (Join-Path $env:USERPROFILE '.dnd-rnr\kopia.env'),
  [switch]$Zarejestruj
)
$ErrorActionPreference = 'Stop'
$nazwa = 'DnD RnR - codzienna kopia'
$aplikacja = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$skrypt = Join-Path $aplikacja 'scripts\ops\daily-backup.mjs'
$problemy = @()

$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { $problemy += 'Nie znaleziono Node.js.' }
if (-not (Test-Path (Join-Path $aplikacja 'node_modules\firebase-admin'))) { $problemy += 'Brak zależności. Uruchom: npm ci --omit=dev' }
if (-not (Test-Path $PlikEnv)) { $problemy += "Brak pliku z konfiguracją: $PlikEnv" }

# Zadanie działa bez nadzoru z dostępem do prawdziwych danych. Kod ani
# konfiguracji nie może więc zmieniać żadne inne konto, także piaskownica agenta AI.
$zaufane = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544', 'S-1-3-0')
$zapis = [Security.AccessControl.FileSystemRights]'WriteData, AppendData, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership'
function Get-ObceKonta([string]$Sciezka, [int]$Prawa) {
  (Get-Acl -LiteralPath $Sciezka).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) |
    Where-Object { $_.AccessControlType -eq 'Allow' -and $zaufane -notcontains $_.IdentityReference.Value -and (([int]$_.FileSystemRights -band $Prawa) -ne 0 -or [int]$_.FileSystemRights -lt 0) } |
    ForEach-Object { $_.IdentityReference.Value } | Select-Object -Unique
}
$katalogNode = if ($node) { Split-Path $node }
foreach ($sciezka in @($node, $katalogNode, $aplikacja, $PSScriptRoot, $skrypt, (Join-Path $aplikacja 'server'), (Join-Path $aplikacja 'node_modules'))) {
  if ($sciezka -and (Test-Path -LiteralPath $sciezka)) {
    $obce = @(Get-ObceKonta $sciezka ([int]$zapis))
    if ($obce.Count) { $problemy += "Inne konta mogą zmieniać: $sciezka ($($obce -join ', '))" }
  }
}
if (Test-Path $PlikEnv) {
  $obce = @(Get-ObceKonta $PlikEnv ([int][Security.AccessControl.FileSystemRights]::FullControl))
  if ($obce.Count) { $problemy += "Inne konta mają dostęp do: $PlikEnv ($($obce -join ', '))" }
}

$argumenty = "--env-file=`"$PlikEnv`" `"$skrypt`" --production=$ProjectId"
if ($node) {
  $akcja = New-ScheduledTaskAction -Execute $node -Argument $argumenty -WorkingDirectory $aplikacja
  $wyzwalacz = New-ScheduledTaskTrigger -Daily -At $Godzina
  $ustawienia = New-ScheduledTaskSettingsSet -Disable -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)
  $konto = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  $zadanie = New-ScheduledTask -Action $akcja -Trigger $wyzwalacz -Settings $ustawienia -Principal $konto
}
Write-Output "Zadanie: $nazwa"
Write-Output "Kiedy: codziennie o $Godzina, a po przegapieniu przy najbliższej okazji"
Write-Output "Konto: $env:USERNAME, tylko po zalogowaniu, bez uprawnień administratora i bez zapisanego hasła"
Write-Output "Polecenie: $node $argumenty"
Write-Output "Katalog: $aplikacja"
if ($problemy.Count) {
  Write-Output 'Do poprawienia przed rejestracją:'
  $problemy | ForEach-Object { Write-Output " - $_" }
}
if (-not $Zarejestruj) { Write-Output 'To tylko podgląd. Niczego nie utworzono.'; exit 0 }
if ($problemy.Count) { Write-Output 'Nie utworzono zadania.'; exit 1 }
if (Get-ScheduledTask -TaskName $nazwa -ErrorAction SilentlyContinue) { Write-Output 'Zadanie o tej nazwie już istnieje. Niczego nie zmieniono.'; exit 1 }

Register-ScheduledTask -TaskName $nazwa -InputObject $zadanie | Out-Null
Write-Output "Utworzono zadanie WYŁĄCZONE. Aby je włączyć: Enable-ScheduledTask -TaskName '$nazwa'"
