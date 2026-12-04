# Atelier – quotas : installe l'extension Chrome dans un dossier fixe et la garde à jour toute seule (Windows).
# Installation, une seule fois, dans PowerShell :
#   irm https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension.ps1 | iex
# Ensuite, une tâche planifiée relance ce script avec -MiseAJour toutes les 30 minutes et à l'ouverture de session,
# sans aucune fenêtre, et l'extension se recharge d'elle-même quand une nouvelle version est arrivée dans le dossier.
# Pour enlever une fenêtre qui s'ouvrait et se refermait (versions d'avant) : relancer la commande ci-dessus, une fois.
# Pas de bloc « param » : il échoue quand le script est collé avec « | iex ». L'option arrive dans $args.
$MiseAJour = $args -contains '-MiseAJour'
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Dossier = Join-Path $env:LOCALAPPDATA 'AtelierExtension'
$Script  = Join-Path $env:LOCALAPPDATA 'AtelierExtension-mise-a-jour.ps1'
$Archive = 'https://github.com/mizou5532/atelier/archive/refs/heads/main.zip'
$CeScript = 'https://raw.githubusercontent.com/mizou5532/atelier/main/outils/installer-extension.ps1'
$ManifesteDistant = 'https://raw.githubusercontent.com/mizou5532/atelier/main/extension/manifest.json'
$Tache   = 'Atelier - mise a jour de l extension'

function Lire-Version([string]$dossier) {
  $m = Join-Path $dossier 'manifest.json'
  if (Test-Path $m) { return (Get-Content $m -Raw | ConvertFrom-Json).version }
  return ''
}

function Mettre-AJour {
  # D'abord la version en ligne (un tout petit fichier) : on ne télécharge tout que s'il y a du nouveau.
  $locale = Lire-Version $Dossier
  try {
    $distante = ((Invoke-WebRequest -Uri $ManifesteDistant -UseBasicParsing -Headers @{ 'Cache-Control' = 'no-cache' }).Content | ConvertFrom-Json).version
    if ($distante -and $distante -eq $locale) { return $locale }
  } catch { } # pas de réponse : on essaie l'archive complète
  $tmp = Join-Path $env:TEMP ('atelier-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'atelier.zip'
    Invoke-WebRequest -Uri $Archive -OutFile $zip -UseBasicParsing
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $racine = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'extension\manifest.json') } | Select-Object -First 1
    if (-not $racine) { throw "Le dossier « extension » est introuvable dans l'archive." }
    $nouvelle = Join-Path $racine.FullName 'extension'
    $version = Lire-Version $nouvelle
    if ($version -ne (Lire-Version $Dossier)) {
      New-Item -ItemType Directory -Path $Dossier -Force | Out-Null
      Get-ChildItem -Path $Dossier -Force | Remove-Item -Recurse -Force
      Copy-Item -Path (Join-Path $nouvelle '*') -Destination $Dossier -Recurse -Force
    }
    return $version
  } finally {
    Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

if ($MiseAJour) {
  try { Mettre-AJour | Out-Null } catch { } # silencieux : on réessaie dans 30 minutes
  return
}

$ErrorActionPreference = 'Stop'
Write-Host ''
Write-Host 'Installation de l''extension Atelier – quotas…'
$dejaInstallee = (Lire-Version $Dossier) -ne ''
$version = Mettre-AJour
Write-Host "  Version $version copiée dans $Dossier"

Invoke-WebRequest -Uri $CeScript -OutFile $Script -UseBasicParsing
# Sans fenêtre : PowerShell seul (même « -WindowStyle Hidden ») fait apparaître une fenêtre de terminal une fraction
# de seconde, que Windows ouvre avant que PowerShell puisse la cacher. « conhost.exe --headless » le lance sans
# aucune fenêtre (Windows 10 version 1809 et plus récent, et Windows 11).
$arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Script`" -MiseAJour"
$conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
if ((Test-Path $conhost) -and [Environment]::OSVersion.Version.Build -ge 17763) {
  $action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless powershell.exe $arguments"
} else {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
}
$declencheur = @(
  (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30)),
  (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME)
)
$reglages = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $Tache -Action $action -Trigger $declencheur -Settings $reglages -Description 'Garde l''extension Chrome Atelier – quotas à jour.' -Force | Out-Null
Write-Host '  Mises à jour automatiques activées (toutes les 30 minutes et à chaque ouverture de session), sans fenêtre.'

# Pas de « return » ici : le script est souvent collé avec « | iex ».
if ($dejaInstallee) {
  Write-Host ''
  Write-Host 'C''est tout : l''extension était déjà installée dans Chrome, rien d''autre à faire.'
  Write-Host ''
} else {
  Set-Clipboard -Value $Dossier
  Write-Host ''
  Write-Host 'Dernière étape (une seule fois), dans Chrome :'
  Write-Host '  1. Va à chrome://extensions et retire l''ancienne « Atelier – quotas » si elle est là.'
  Write-Host '  2. Active « Mode développeur » (en haut à droite).'
  Write-Host '  3. Clique « Charger l''extension non empaquetée », colle le chemin (déjà copié) dans la barre du haut, puis « Sélectionner un dossier ».'
  Write-Host "     Chemin : $Dossier"
  Write-Host ''
  try { Start-Process 'chrome.exe' 'chrome://extensions' } catch { }
}
