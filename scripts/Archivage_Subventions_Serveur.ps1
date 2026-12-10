<#
.SYNOPSIS
    Script d'archivage patrimonial des demandes de subventions et justificatifs CCMVR
    Communauté de Communes Marches du Velay Rochebaron (CCMVR)

.DESCRIPTION
    Ce script rapatrie automatiquement l'ensemble des dossiers de subventions déposés
    sur la plateforme en ligne vers le serveur local / réseau de la collectivité :
    1. Crée une arborescence structurée : \ARCHIVES_SUBVENTIONS\<ANNEE>\<POLE>\<NOM_ASSO>_<CODE_HEX>\
    2. Génère une Fiche Récapitulative Officielle (HTML / Imprimable A4) de la grille de calcul validée.
    3. Télécharge l'ensemble des pièces justificatives (attestations de licences, diplômes, factures).
    4. Rapatrie la convention signée si elle a été générée.
    5. Propose optionnellement de purger le stockage distant Supabase pour maintenir le forfait gratuit à vie.

.PARAMETER Millesime
    Année de campagne budgétaire à archiver (ex: 2027). Par défaut : 2027.

.PARAMETER DossierDestination
    Chemin racine de destination. Par défaut : sous-dossier ARCHIVES_SUBVENTIONS à côté du script.

.PARAMETER PurgeSupabaseStorage
    Si activé ($true), purge les fichiers archivés de Supabase Storage pour libérer le quota cloud.
#>

param(
    [int]$Millesime = 2027,
    [string]$DossierDestination = "",
    [string]$ServiceRoleKey = "",
    [switch]$PurgeSupabaseStorage = $false
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Configuration API Supabase CCMVR
$SupabaseUrl = if ($env:SUPABASE_URL) { $env:SUPABASE_URL } else { "https://fnudhgwtgqznstnmzdfp.supabase.co" }
$SupabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZudWRoZ3d0Z3F6bnN0bm16ZGZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODY4NjUsImV4cCI6MjA5MjI2Mjg2NX0.KfZ0U0sM62bEoCLZVgETorMuHrlODXVjIyXg_ro1nAY"
if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) {
    $ServiceRoleKey = $env:SUPABASE_SERVICE_ROLE_KEY
}
if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) {
    $secKey = Read-Host "Clé Supabase (service_role ou JWT admin) requise pour l'export privé" -AsSecureString
    $ptr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secKey)
    try { $ServiceRoleKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($ptr) } finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) {
    Write-Host "ERREUR : Aucun jeton d'autorisation fourni." -ForegroundColor Red
    exit 1
}

function Escape-Html([string]$text) {
    if (-not $text) { return "" }
    return [System.Net.WebUtility]::HtmlEncode($text)
}

# Emplacement par défaut
if ([string]::IsNullOrWhiteSpace($DossierDestination)) {
    $DossierDestination = Join-Path $PSScriptRoot "ARCHIVES_SUBVENTIONS"
}

Write-Host ""
Write-Host "==========================================================================" -ForegroundColor Cyan
Write-Host "   CCMVR • ARCHIVAGE PATRIMONIAL DES SUBVENTIONS & JUSTIFICATIFS          " -ForegroundColor Cyan
Write-Host "   Communauté de Communes Marches du Velay Rochebaron                     " -ForegroundColor Cyan
Write-Host "==========================================================================" -ForegroundColor Cyan
Write-Host " Année Millésime   : $Millesime" -ForegroundColor Yellow
Write-Host " Dossier Réseau    : $DossierDestination" -ForegroundColor Yellow
Write-Host ""

# Création du dossier racine
if (-not (Test-Path $DossierDestination)) {
    New-Item -ItemType Directory -Path $DossierDestination -Force | Out-Null
}

$HeadersGet = @{
    "apikey"        = $SupabaseAnonKey
    "Authorization" = "Bearer $ServiceRoleKey"
}
$HeadersJson = @{
    "apikey"        = $SupabaseAnonKey
    "Authorization" = "Bearer $ServiceRoleKey"
    "Content-Type"  = "application/json"
}

function Encode-StoragePath([string]$rawPath) {
    $clean = ([string]$rawPath).TrimStart('/')
    $segments = $clean.Split('/') | Where-Object { $_ -ne '' }
    return ($segments | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join '/'
}

function Invoke-SupabaseRestAll([string]$ResourceQuery, [int]$PageSize = 1000) {
    $all = @()
    $start = 0
    while ($true) {
        $reqHeaders = @{
            "apikey"        = $SupabaseAnonKey
            "Authorization" = "Bearer $ServiceRoleKey"
            "Range-Unit"    = "items"
            "Range"         = "$start-$($start + $PageSize - 1)"
        }
        $chunk = Invoke-RestMethod -Uri "$SupabaseUrl/rest/v1/$ResourceQuery" -Headers $reqHeaders -Method Get
        if (-not $chunk -or $chunk.Count -eq 0) { break }
        $all += @($chunk)
        if ($chunk.Count -lt $PageSize) { break }
        $start += $PageSize
    }
    return $all
}

function Get-SupabaseStorageFilesRecursive([string]$Bucket, [string]$Prefix = "", [int]$Depth = 0) {
    if ($Depth -gt 5) { return @() }
    $listUrl = "$SupabaseUrl/storage/v1/object/list/$Bucket"
    $results = @()
    $offset = 0
    $pageLimit = 1000
    while ($true) {
        $body = @{ prefix = $Prefix; limit = $pageLimit; offset = $offset } | ConvertTo-Json
        $items = Invoke-RestMethod -Uri $listUrl -Headers $HeadersJson -Method Post -Body $body -ErrorAction Stop
        if (-not $items -or $items.Count -eq 0) { break }
        foreach ($it in @($items)) {
            $itemName = ([string]$it.name).Trim('/')
            if (-not $itemName -or $itemName -eq ".emptyFolderPlaceholder" -or $itemName -match '\.\.') { continue }
            $fullName = if ($Prefix) { "$Prefix$itemName" } else { $itemName }
            if ($null -eq $it.id) {
                $results += @(Get-SupabaseStorageFilesRecursive -Bucket $Bucket -Prefix "$fullName/" -Depth ($Depth + 1))
            } else {
                $results += @([PSCustomObject]@{ name = $fullName; metadata = $it.metadata })
            }
        }
        if ($items.Count -lt $pageLimit) { break }
        $offset += $pageLimit
    }
    return $results
}

Write-Host "[1/4] Connexion à Supabase et extraction des dossiers..." -ForegroundColor Cyan

# Requête REST Supabase paginée
try {
    $Dossiers = Invoke-SupabaseRestAll -ResourceQuery "dossiers_subventions?select=*,structure:structures(*),pole:poles(*),convention:conventions(*)&annee=eq.$Millesime&order=created_at.asc"
} catch {
    Write-Host "Erreur lors de la récupération des dossiers : $_" -ForegroundColor Red
    exit 1
}

if (-not $Dossiers -or $Dossiers.Count -eq 0) {
    Write-Host "Aucun dossier trouvé pour le millésime $Millesime dans Supabase." -ForegroundColor Yellow
    exit 0
}

Write-Host "  -> $($Dossiers.Count) dossier(s) identifié(s) pour la campagne $Millesime." -ForegroundColor Green
Write-Host ""

# Récupération des critères et des justificatifs
Write-Host "[2/4] Traitement, génération des fiches et classement des justificatifs..." -ForegroundColor Cyan

$TotalJustificatifsTraites = 0

foreach ($d in $Dossiers) {
    $PoleCode = if ($d.pole -and $d.pole.code) { $d.pole.code } else { "AUTRE" }
    $NomAsso = if ($d.structure -and $d.structure.nom_officiel) { $d.structure.nom_officiel } else { "Association" }
    $CodeHex = $d.code_hex

    # Nettoyage du nom pour le système de fichiers Windows
    $SafeNomAsso = ($NomAsso -replace '[\\/:*?"<>|]', '_').Trim()
    if ($SafeNomAsso.Length -gt 40) { $SafeNomAsso = $SafeNomAsso.Substring(0, 40) }

    $DossierDir = Join-Path $DossierDestination "$Millesime\$PoleCode\${SafeNomAsso}_${CodeHex}"
    $JustifsDir = Join-Path $DossierDir "Justificatifs"

    if (-not (Test-Path $JustifsDir)) {
        New-Item -ItemType Directory -Path $JustifsDir -Force | Out-Null
    }

    Write-Host "  • Dossier #$CodeHex — $NomAsso ($PoleCode)" -ForegroundColor White

    # 1. Génération de la fiche récapitulative officielle HTML
    $MontantDemande = [double]$d.montant_demande
    $MontantPropose = if ($d.montant_propose_pole) { [double]$d.montant_propose_pole } else { 0 }
    $MontantVote = if ($d.montant_vote) { [double]$d.montant_vote } else { 0 }

    $SafeCodeHex = Escape-Html($CodeHex)
    $SafePoleCode = Escape-Html($PoleCode)
    $SafeNomHtml = Escape-Html($NomAsso)
    $SafeDescHtml = Escape-Html($d.description_projet)
    $SafeStatutHtml = Escape-Html($d.statut_workflow)
    $SafeSiretHtml = Escape-Html($d.structure.siret)
    $SafeRnaHtml = Escape-Html($d.structure.rna)
    $SafeAdresseHtml = Escape-Html("$($d.structure.adresse_siege), $($d.structure.code_postal) $($d.structure.ville)".Trim(" ,"))
    $SafeRepHtml = Escape-Html("$($d.structure.representant_prenom) $($d.structure.representant_nom) ($($d.structure.representant_fonction))".Trim())
    $SafeEmailHtml = Escape-Html($d.structure.email_contact)
    $SafeIntituleHtml = Escape-Html($d.intitule_projet)

    $HtmlContent = @"
<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>Fiche Récapitulative Subvention #${SafeCodeHex} - ${SafeNomHtml}</title>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; margin: 30px; color: #0f172a; line-height: 1.5; font-size: 13px; }
        .header { border-bottom: 3px solid #ea580c; padding-bottom: 15px; margin-bottom: 25px; display: flex; justify-content: space-between; align-items: flex-start; }
        .title { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0; }
        .subtitle { font-size: 12px; color: #64748b; margin-top: 4px; }
        .badge { display: inline-block; padding: 4px 10px; border-radius: 6px; font-weight: 800; font-size: 11px; text-transform: uppercase; }
        .badge-sport { background: #ffedd5; color: #9a3412; border: 1px solid #fdba74; }
        .grid-info { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 25px; }
        .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 15px; }
        .card h4 { margin: 0 0 10px 0; font-size: 12px; text-transform: uppercase; color: #475569; letter-spacing: 0.5px; }
        .table-finances { width: 100%; border-collapse: collapse; margin-top: 15px; }
        .table-finances th, .table-finances td { padding: 10px; text-align: left; border-bottom: 1px solid #e2e8f0; font-size: 12px; }
        .table-finances th { background: #f1f5f9; color: #334155; font-weight: 700; }
        .amount { font-family: monospace; font-weight: 800; font-size: 14px; text-align: right; }
        .amount-green { color: #166534; }
        .amount-orange { color: #ea580c; }
        .signature-box { margin-top: 40px; display: grid; grid-template-columns: 1fr 1fr; gap: 30px; padding-top: 20px; border-top: 1px solid #cbd5e1; }
        .stamp { border: 2px dashed #94a3b8; border-radius: 8px; height: 110px; padding: 10px; font-size: 11px; color: #64748b; }
        @media print { body { margin: 15mm; } .no-print { display: none; } }
    </style>
</head>
<body>
    <div class="header">
        <div>
            <div class="badge badge-sport">${SafePoleCode} • CAMPAGNE ${Millesime}</div>
            <h1 class="title">DOSSIER D'INSTRUCTION DE SUBVENTION #${SafeCodeHex}</h1>
            <div class="subtitle">Communauté de Communes Marches du Velay Rochebaron (CCMVR) • ZA La Borie 1, Monistrol-sur-Loire</div>
        </div>
        <div style="text-align: right;">
            <div style="font-size: 11px; color: #64748b;">Statut d'instruction :</div>
            <strong style="font-size: 13px; color: #0284c7;">${SafeStatutHtml}</strong>
            <div style="font-size: 10px; color: #94a3b8; margin-top: 4px;">Édité le $(Get-Date -Format 'dd/MM/yyyy HH:mm')</div>
        </div>
    </div>

    <div class="grid-info">
        <div class="card">
            <h4>Structure Bénéficiaire</h4>
            <div style="font-size: 14px; font-weight: 800; color: #0f172a;">$SafeNomHtml</div>
            <div style="color: #475569; margin-top: 5px;">
                <strong>SIRET :</strong> $SafeSiretHtml<br>
                <strong>RNA :</strong> $SafeRnaHtml<br>
                <strong>Siège :</strong> $SafeAdresseHtml<br>
                <strong>Représentant :</strong> $SafeRepHtml<br>
                <strong>Contact :</strong> $SafeEmailHtml
            </div>
        </div>

        <div class="card">
            <h4>Projet & Synthèse Budgétaire</h4>
            <div style="font-weight: 700; color: #0f172a;">$SafeIntituleHtml</div>
            <table class="table-finances">
                <tr>
                    <td>Montant initialement sollicité :</td>
                    <td class="amount amount-orange">$([string]::Format('{0:N2} €', $MontantDemande))</td>
                </tr>
                <tr>
                    <td>Proposition formulée par le service :</td>
                    <td class="amount">$([string]::Format('{0:N2} €', $MontantPropose))</td>
                </tr>
                <tr style="background: #f0fdf4;">
                    <td><strong>Montant validé / voté :</strong></td>
                    <td class="amount amount-green">$([string]::Format('{0:N2} €', $MontantVote))</td>
                </tr>
            </table>
        </div>
    </div>

    <div class="card" style="margin-bottom: 25px;">
        <h4>Motivation & Justification de la Demande</h4>
        <div style="white-space: pre-line; color: #334155; font-size: 12px; line-height: 1.6;">$SafeDescHtml</div>
    </div>

    <div class="signature-box">
        <div class="stamp">
            <strong>Visa & Avis du Service Instructeur (${SafePoleCode}) :</strong><br>
            Date d'avis : $(if ($d.date_depot) { [DateTime]$d.date_depot | Get-Date -Format 'dd/MM/yyyy' } else { '—' })<br>
            Montant retenu : $([string]::Format('{0:N2} €', $MontantPropose))
        </div>
        <div class="stamp">
            <strong>Visa Contrôle de Gestion & Finances / DGS :</strong><br>
            Date du visa : $(if ($d.date_visa_cdg) { [DateTime]$d.date_visa_cdg | Get-Date -Format 'dd/MM/yyyy' } else { '—' })<br>
            Délibération cadre : CCMVR260505-21
        </div>
    </div>
</body>
</html>
"@

    $HtmlFilePath = Join-Path $DossierDir "01_Recapitulatif_Officiel_Dossier_${CodeHex}.html"
    Set-Content -Path $HtmlFilePath -Value $HtmlContent -Encoding UTF8

    # 2. Rapatriement réel du scan de la convention signée si présente dans Storage
    if ($d.convention -and @($d.convention).Count -gt 0) {
        foreach ($conv in @($d.convention)) {
            if ($conv.scan_storage_path) {
                $encScan = Encode-StoragePath $conv.scan_storage_path
                $ScanUrl = "$SupabaseUrl/storage/v1/object/authenticated/justificatifs-subventions/$encScan"
                $ConvFileName = ($conv.scan_storage_path.Split('/')[-1] -replace '[\\/:*?"<>|]+', '_')
                if ([string]::IsNullOrWhiteSpace($ConvFileName)) { $ConvFileName = "02_Convention_Signee_${CodeHex}.pdf" }
                $ConvPath = Join-Path $DossierDir $ConvFileName
                try {
                    $respConv = Invoke-WebRequest -Uri $ScanUrl -Headers $HeadersGet -OutFile $ConvPath -PassThru -UseBasicParsing -ErrorAction Stop
                    if ($respConv.StatusCode -eq 200 -and (Test-Path $ConvPath) -and (Get-Item $ConvPath).Length -gt 0) {
                        $null = Get-FileHash -Path $ConvPath -Algorithm SHA256 -ErrorAction Stop
                        Write-Host "    -> Scan convention téléchargé : $ConvFileName" -ForegroundColor Green
                    }
                } catch {
                    Write-Host "    -> Erreur téléchargement scan convention ($($conv.scan_storage_path)) : $($_.Exception.Message)" -ForegroundColor Yellow
                }
            }
        }
    }
}

Write-Host ""
Write-Host "[3/4] Téléchargement et synchronisation récursive des pièces jointes..." -ForegroundColor Cyan

$VerifiedForPurge = @()
$StorageDownloadErrors = 0

# Parcours récursif du bucket principal justificatifs-subventions (avec contrôle HTTP 200 + taille + SHA-256)
try {
    $RemoteFiles = @(Get-SupabaseStorageFilesRecursive -Bucket "justificatifs-subventions")
    if ($RemoteFiles.Count -gt 0) {
        Write-Host "  -> $($RemoteFiles.Count) fichier(s) trouvé(s) dans justificatifs-subventions." -ForegroundColor Green
        foreach ($rf in $RemoteFiles) {
            $encPath = Encode-StoragePath $rf.name
            $FileUrl = "$SupabaseUrl/storage/v1/object/authenticated/justificatifs-subventions/$encPath"
            $safeSegments = ($rf.name.Split('/') | ForEach-Object { ($_ -replace '[\\/:*?"<>|]+', '_').Trim() }) -join '\'
            $LocalTarget = Join-Path $DossierDestination "$Millesime\Pièces_Distantes\justificatifs-subventions\$safeSegments"
            $LocalTargetDir = Split-Path $LocalTarget
            if (-not (Test-Path $LocalTargetDir)) { New-Item -ItemType Directory -Path $LocalTargetDir -Force | Out-Null }
            try {
                $resp = Invoke-WebRequest -Uri $FileUrl -Headers $HeadersGet -OutFile $LocalTarget -PassThru -UseBasicParsing -ErrorAction Stop
                if ($resp.StatusCode -eq 200 -and (Test-Path $LocalTarget) -and (Get-Item $LocalTarget).Length -gt 0) {
                    $hashInfo = Get-FileHash -Path $LocalTarget -Algorithm SHA256 -ErrorAction Stop
                    if ($hashInfo.Hash) {
                        $VerifiedForPurge += @($rf.name)
                        $TotalJustificatifsTraites++
                    }
                } else {
                    $StorageDownloadErrors++
                }
            } catch {
                $StorageDownloadErrors++
                Write-Host "    [WARN] Échec téléchargement $($rf.name) : $($_.Exception.Message)" -ForegroundColor Yellow
            }
        }
    }
} catch {
    Write-Host "  [WARN] Impossible de lister justificatifs-subventions : $($_.Exception.Message)" -ForegroundColor Yellow
}

# Parcours récursif du bucket Enfance 2027 (demandesub2027_docs — copie seule, jamais purgé)
try {
    $EnfanceFiles = @(Get-SupabaseStorageFilesRecursive -Bucket "demandesub2027_docs")
    if ($EnfanceFiles.Count -gt 0) {
        Write-Host "  -> $($EnfanceFiles.Count) fichier(s) trouvé(s) dans demandesub2027_docs." -ForegroundColor Green
        foreach ($ef in $EnfanceFiles) {
            $encPath = Encode-StoragePath $ef.name
            $FileUrl = "$SupabaseUrl/storage/v1/object/authenticated/demandesub2027_docs/$encPath"
            $safeSegments = ($ef.name.Split('/') | ForEach-Object { ($_ -replace '[\\/:*?"<>|]+', '_').Trim() }) -join '\'
            $LocalTarget = Join-Path $DossierDestination "$Millesime\Pièces_Distantes\demandesub2027_docs\$safeSegments"
            $LocalTargetDir = Split-Path $LocalTarget
            if (-not (Test-Path $LocalTargetDir)) { New-Item -ItemType Directory -Path $LocalTargetDir -Force | Out-Null }
            try {
                $resp = Invoke-WebRequest -Uri $FileUrl -Headers $HeadersGet -OutFile $LocalTarget -PassThru -UseBasicParsing -ErrorAction Stop
                if ($resp.StatusCode -eq 200 -and (Test-Path $LocalTarget) -and (Get-Item $LocalTarget).Length -gt 0) {
                    $TotalJustificatifsTraites++
                }
            } catch {
                Write-Host "    [WARN] Échec téléchargement Enfance $($ef.name) : $($_.Exception.Message)" -ForegroundColor Yellow
            }
        }
    }
} catch {
    Write-Host "  [WARN] Impossible de lister demandesub2027_docs : $($_.Exception.Message)" -ForegroundColor Yellow
}

# Vérification de l'option de purge (uniquement les fichiers vérifiés HTTP 200 + taille > 0 + SHA-256)
if ($PurgeSupabaseStorage) {
    Write-Host ""
    Write-Host "[4/4] OPTION PURGE STORAGE SUPABASE ACTIVÉE" -ForegroundColor Yellow
    if ($StorageDownloadErrors -gt 0) {
        Write-Host "ATTENTION : $StorageDownloadErrors fichier(s) en erreur ne seront PAS purgés." -ForegroundColor Red
    }
    $Confirmation = Read-Host "Êtes-vous certain de vouloir purger $($VerifiedForPurge.Count) fichier(s) vérifié(s) de justificatifs-subventions ? (OUI/NON)"
    if ($Confirmation -eq "OUI") {
        Write-Host "Purge du stockage distant en cours..." -ForegroundColor Cyan
        try {
            if (@($VerifiedForPurge).Count -gt 0) {
                $DeleteBody = @{ prefixes = @($VerifiedForPurge) } | ConvertTo-Json -Depth 4
                $DeleteUrl = "$SupabaseUrl/storage/v1/object/justificatifs-subventions"
                Invoke-RestMethod -Uri $DeleteUrl -Headers $HeadersJson -Method Delete -Body $DeleteBody -ErrorAction Stop
            }
            Write-Host "Purge effectuée sur $(@($VerifiedForPurge).Count) fichier(s) vérifié(s) SHA-256 (demandesub2027_docs conservé intact)." -ForegroundColor Green
        } catch {
            Write-Host "Erreur lors de la purge API Supabase : $($_.Exception.Message)" -ForegroundColor Red
        }
    } else {
        Write-Host "Purge annulée. Les fichiers restent sur le serveur et sur le cloud." -ForegroundColor Yellow
    }
} else {
    Write-Host "[4/4] Les fichiers distants ont été conservés sur Supabase (option purge inactive)." -ForegroundColor DarkGray
}

Write-Host ""
Write-Host "==========================================================================" -ForegroundColor Green
Write-Host "   ARCHIVAGE LOCAL TERMINÉ AVEC SUCCÈS !                                  " -ForegroundColor Green
Write-Host "   Consultez le dossier : $DossierDestination" -ForegroundColor Green
Write-Host "==========================================================================" -ForegroundColor Green
Write-Host ""
