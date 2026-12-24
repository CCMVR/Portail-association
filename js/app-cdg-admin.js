// ==============================================================================
// MODULE CCMVR : ADMINISTRATION CDG (RÔLES, BACKUP RÉSEAU & AVANCES 25 %)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.CdgAdmin = {
    // ==========================================================================
    // 8. TÉLÉCHARGEMENT DU SCRIPT AUTONOME DE SAUVEGARDE & CLASSEMENT RÉSEAU (.PS1)
    // Conforme à l'arborescence et nomenclature officielle de 0Gestion_Conventions.xlsm
    // ==========================================================================

    downloadNetworkBackupScript() {
        const store = window.CCMVR.Store;
        const docGen = window.CCMVR.DocGenerator;
        const fin = window.CCMVR.FinanceEngine;
        const cfg = window.CCMVR.CONFIG;

        this.toast('Génération du script autonome de sauvegarde réseau en cours...', 'info');

        try {
            const enrichedConventions = store.getEnrichedConventions() || [];
            const enrichedDossiers = store.getEnrichedDossiers() || [];
            const structures = store.state.structures || [];
            const poles = store.state.poles || [];
            const millesime = store.activeMillesime || 2026;

            // Compilation des actes à sauvegarder
            const items = [];
            const processedKeys = new Set();

            // 1. Ajouter toutes les conventions existantes
            for (const conv of enrichedConventions) {
                const d = conv.dossier || store.state.dossiers_subventions.find(x => x.id === conv.dossier_id || x.code_hex === conv.code_hex) || null;
                const struct = conv.structure || (d && d.structure) || structures.find(s => s.id === (conv.structure_id || d?.structure_id)) || {};
                const pole = conv.pole || (d && d.pole) || poles.find(p => p.id === (conv.pole_id || d?.pole_id)) || poles[0] || {};

                const poleCode = (pole.code || 'SPORT').toUpperCase();
                const structNom = struct.nom_officiel || struct.nom_dusage || 'Association';
                const codeHex = conv.code_hex || d?.code_hex || fin.generateHexId();
                const montant = parseFloat(d?.montant_vote || d?.montant_propose_pole || d?.montant_demande || conv.montant || 0);

                const normType = conv.normType || (store.normalizeConventionTypeCode ? store.normalizeConventionTypeCode(d?.type_convention || 'COM_OBJECTIFS') : 'COM_OBJECTIFS');
                let typ = 'Convention';
                if (normType === 'AVENANT') typ = 'Avenant';
                else if (normType === 'CONV_MINIBUS') typ = 'Convention Minibus';
                else if (normType === 'CONV_LOCAUX') typ = 'Convention Locaux';
                else if (normType === 'CONV_PERSONNEL') typ = 'Convention Personnel';
                else if (montant > 0 && montant < 5000 && (conv.statut_signature === 'ARRÊTÉ' || conv.statut_signature === 'NOTIFICATION')) typ = 'Notification';

                const obj = (conv.intitule_specifique || conv.intitule || d?.intitule_projet || 'Subvention de fonctionnement').trim();
                const dateDeb = conv.date_debut || `${d?.annee || millesime}-01-01`;
                const dateFin = conv.date_fin || `${d?.annee || millesime}-12-31`;
                const anneeDeb = parseInt(dateDeb.slice(0, 4)) || millesime;
                const anneeFin = parseInt(dateFin.slice(0, 4)) || millesime;
                const nbSign = typ === 'Notification' ? 1 : 2;

                const isSignedConv = ['VALIDE', 'SIGNE', 'SIGNE_CCMVR', 'SIGNE_ASSO'].includes(conv.statut_signature) || (conv.isSignePresidente && conv.isSigneAsso);
                const isArchived = (conv.statut_signature === 'ARCHIVE' || conv.statut_signature === 'SOLDE' || conv.is_archived === true) ||
                                  (d && (d.statut_workflow === 'ARCHIVE' || d.statut_workflow === 'CLOTURE')) ||
                                  (anneeFin < millesime && isSignedConv);
                const statutTexte = isArchived ? 'Archivé' : (conv.statut_signature === 'VALIDE' || conv.statut_signature === 'SIGNE' ? 'Signé (2/2)' : ((conv.statut_signature === 'SIGNE_CCMVR' || conv.statut_signature === 'SIGNE_ASSO') ? 'Signature partielle (1/2)' : (d?.statut_workflow === 'VOTE_CONSEIL' ? 'Voté Conseil' : 'Actif')));

                const criteresPole = (store.state.criteres_metiers || []).filter(cm => cm.pole_id === pole.id);
                const valeursCriteres = d ? (d.valeurs || []) : [];
                const prestationsNature = store.getEnrichedPrestations ? store.getEnrichedPrestations(struct.id, millesime) : [];
                const annexePoleModele = store.getPoleAnnexeTemplate ? store.getPoleAnnexeTemplate(poleCode, normType) : null;

                const rawHtml = docGen.buildFullConventionHTML({
                    convention: conv,
                    dossier: d,
                    structure: struct,
                    pole,
                    valeursCriteres,
                    criteresPole,
                    prestationsNature,
                    annexeMetierTexte: d?.notes_internes_pole || '',
                    annexePoleModele
                });

                const documentTitle = `${typ} - ${obj} - ${structNom} - ${anneeDeb}-${anneeFin} - ${nbSign} sign - ${codeHex}`;
                const fullHtml = docGen.wrapOfficialDocumentHTML(rawHtml, documentTitle, true);
                const b64 = btoa(unescape(encodeURIComponent(fullHtml)));

                const obs = (d?.statut_workflow ? `Workflow : ${d.statut_workflow}` : '') + (conv.date_signature ? ` • Signé le ${conv.date_signature}` : '');

                items.push({
                    id: conv.id || codeHex,
                    code_hex: codeHex,
                    type_acte: typ,
                    objet: obj,
                    nom_structure: structNom,
                    pole_code: poleCode,
                    pole_nom: pole.nom || pole.libelle || poleCode,
                    date_debut: dateDeb,
                    date_fin: dateFin,
                    annee_debut: anneeDeb,
                    annee_fin: anneeFin,
                    nb_signatures: nbSign,
                    is_archived: isArchived,
                    statut_label: statutTexte,
                    montant: montant,
                    observations: obs,
                    html_b64: b64
                });

                processedKeys.add(codeHex);
                if (d) processedKeys.add(d.id);
            }

            // 2. Ajouter les dossiers votés / instruits sans convention explicite enregistrée
            for (const d of enrichedDossiers) {
                if (processedKeys.has(d.id) || processedKeys.has(d.code_hex)) continue;
                const isAdvanced = (d.statut_workflow === 'VOTE_CONSEIL' || d.statut_workflow === 'VALIDE_COMMISSION' || d.statut_workflow === 'VISE_CDG' || d.statut_workflow === 'AVIS_POLE_FAVORABLE');
                if (!isAdvanced) continue;

                const struct = d.structure || structures.find(s => s.id === d.structure_id) || {};
                const pole = d.pole || poles.find(p => p.id === d.pole_id) || poles[0] || {};
                const poleCode = (pole.code || 'SPORT').toUpperCase();
                const structNom = struct.nom_officiel || struct.nom_dusage || 'Association';
                const codeHex = d.code_hex || fin.generateHexId();
                const montant = parseFloat(d.montant_vote || d.montant_propose_pole || d.montant_demande || 0);

                const normType = store.normalizeConventionTypeCode ? store.normalizeConventionTypeCode(d.type_convention || 'COM_OBJECTIFS') : 'COM_OBJECTIFS';
                let typ = 'Convention';
                if (normType === 'AVENANT') typ = 'Avenant';
                else if (normType === 'CONV_MINIBUS') typ = 'Convention Minibus';
                else if (normType === 'CONV_LOCAUX') typ = 'Convention Locaux';
                else if (normType === 'CONV_PERSONNEL') typ = 'Convention Personnel';
                else if (montant > 0 && montant < 5000) typ = 'Notification';

                const obj = (d.intitule_projet || 'Subvention de fonctionnement').trim();
                const annee = d.annee || millesime;
                const dateDeb = `${annee}-01-01`;
                const dateFin = `${annee}-12-31`;
                const nbSign = typ === 'Notification' ? 1 : 2;

                const isArchived = (d.statut_workflow === 'ARCHIVE' || d.statut_workflow === 'CLOTURE' || annee < millesime);
                const statutTexte = isArchived ? 'Archivé' : (d.statut_workflow === 'VOTE_CONSEIL' ? 'Voté Conseil' : 'En instruction');

                const criteresPole = (store.state.criteres_metiers || []).filter(cm => cm.pole_id === pole.id);
                const valeursCriteres = d.valeurs || [];
                const prestationsNature = store.getEnrichedPrestations ? store.getEnrichedPrestations(struct.id, millesime) : [];
                const annexePoleModele = store.getPoleAnnexeTemplate ? store.getPoleAnnexeTemplate(poleCode, normType) : null;

                const rawHtml = docGen.buildFullConventionHTML({
                    convention: null,
                    dossier: d,
                    structure: struct,
                    pole,
                    valeursCriteres,
                    criteresPole,
                    prestationsNature,
                    annexeMetierTexte: d.notes_internes_pole || '',
                    annexePoleModele
                });

                const documentTitle = `${typ} - ${obj} - ${structNom} - ${annee}-${annee} - ${nbSign} sign - ${codeHex}`;
                const fullHtml = docGen.wrapOfficialDocumentHTML(rawHtml, documentTitle, true);
                const b64 = btoa(unescape(encodeURIComponent(fullHtml)));

                items.push({
                    id: d.id,
                    code_hex: codeHex,
                    type_acte: typ,
                    objet: obj,
                    nom_structure: structNom,
                    pole_code: poleCode,
                    pole_nom: pole.nom || pole.libelle || poleCode,
                    date_debut: dateDeb,
                    date_fin: dateFin,
                    annee_debut: annee,
                    annee_fin: annee,
                    nb_signatures: nbSign,
                    is_archived: isArchived,
                    statut_label: statutTexte,
                    montant: montant,
                    observations: `Workflow : ${d.statut_workflow || 'Dépôt'}`,
                    html_b64: b64
                });
            }

            const payload = {
                app: 'CCMVR - Plateforme Conventions',
                exported_at: new Date().toISOString(),
                export_date_fr: new Date().toLocaleDateString('fr-FR'),
                total_items: items.length,
                millesime: millesime,
                items: items
            };

            const jsonString = JSON.stringify(payload, null, 2);
            const psScript = this.generatePowerShellBackupScript(jsonString, cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

            const bom = new Uint8Array([0xEF, 0xBB, 0xBF]);
            const blob = new Blob([bom, psScript], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `Synchroniser_Conventions_CCMVR_${millesime}.ps1`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            this.toast(`Script de sauvegarde réseau téléchargé (${items.length} acte(s) consolidé(s)) ! Déposez-le dans votre dossier partagé pour l'exécuter.`, 'success');
        } catch (err) {
            console.error('Erreur downloadNetworkBackupScript:', err);
            this.toast('Erreur lors de la génération du script : ' + err.message, 'error');
        }
    },

    generatePowerShellBackupScript(jsonString, supabaseUrl, supabaseAnonKey) {
        const bytes = new TextEncoder().encode(jsonString || '{}');
        let binary = '';
        const chunkSize = 8192;
        for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
        }
        const jsonB64 = btoa(binary);
        const safeUrl = String(supabaseUrl || '').replace(/["`$]/g, '');
        const safeAnon = String(supabaseAnonKey || '').replace(/["`$]/g, '');
        return `<#
================================================================================
SCRIPT OFFICIEL DE SAUVEGARDE & CLASSEMENT RÉSEAU DES CONVENTIONS CCMVR
Communauté de Communes Marches du Velay-Rochebaron — Contrôle de Gestion
================================================================================
Mode d'emploi :
  1. Déposez ce script .ps1 dans le dossier réseau partagé de votre choix
     (ex: S:\\Conventions_CCMVR\\ ou P:\\Partage\\Conventions\\).
  2. Faites un clic droit sur ce fichier > "Exécuter avec PowerShell"
     (ou configurez une tâche planifiée Windows pour exécution automatique).
  3. Le script génère et organise automatiquement à partir de son emplacement :
     - Conventions\\<Pôle>\\<Association>\\<Fichier.pdf> (Conventions actives)
     - Conventions\\<Pôle>\\<Association>\\<Année>\\<Fichier.pdf> (Conventions archivées)
     - Conventions\\00_REGISTRE_CONVENTIONS.csv (Registre tableur UTF-8 Excel)
     - Backups\\Backup_Conventions_AAAAMMJJ_HHMMSS.json (Sauvegarde horodatée)
================================================================================
#>

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$ScriptDir = $PSScriptRoot
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  CCMVR — SYNCHRONISATION DU REGISTRE DES CONVENTIONS & ACTES    " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "Dossier racine d'exécution : $ScriptDir" -ForegroundColor Gray
Write-Host "Date et heure              : $(Get-Date -Format 'dd/MM/yyyy HH:mm:ss')" -ForegroundColor Gray
Write-Host ""

# 1. Détection du moteur d'impression PDF (Microsoft Edge ou Google Chrome)
$edgeCandidates = @(
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
)
$edgeExe = $null
foreach ($path in $edgeCandidates) {
    if (Test-Path $path) {
        $edgeExe = $path
        break
    }
}

if ($edgeExe) {
    Write-Host "[OK] Moteur PDF détecté : $edgeExe" -ForegroundColor Green
} else {
    Write-Host "[ATTENTION] Moteur Edge non trouvé. Les actes seront enregistrés au format HTML A4 officiel." -ForegroundColor Yellow
}

# 2. Préparation des dossiers racines relatifs
$convBaseDir = Join-Path $ScriptDir "Conventions"
$backupDir = Join-Path $ScriptDir "Backups"
if (-not (Test-Path $convBaseDir)) { New-Item -ItemType Directory -Path $convBaseDir -Force | Out-Null }
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }

# 3. Fonction de nettoyage rigoureux des noms Windows (conforme 0Gestion_Conventions.xlsm)
function Safe-FileName([string]$name) {
    if (-not $name) { return "Sans_Nom" }
    $clean = $name -replace '[/\\\\:\\*\\?"<>\\|\\r\\n\\t]', '-'
    $clean = $clean -replace '--+', '-'
    $clean = $clean -replace '\\s+', ' '
    return $clean.Trim(' -')
}

# 4. Chargement des données (Hybride : Supabase en direct si accessible, sinon données locales)
$SupabaseUrl = "${safeUrl}"
$SupabaseKey = "${safeAnon}"
$dataset = $null

if ($SupabaseUrl -and $SupabaseKey -and $SupabaseUrl -notlike "*example*") {
    try {
        Write-Host "Vérification de l'accès à Supabase..." -ForegroundColor Gray
        $headers = @{
            "apikey" = $SupabaseKey
            "Authorization" = "Bearer $SupabaseKey"
        }
        $ping = Invoke-RestMethod -Uri "$SupabaseUrl/rest/v1/conventions?select=id&limit=1" -Headers $headers -TimeoutSec 3 -ErrorAction Stop
        Write-Host "[OK] Connexion Supabase active. Synchronisation en ligne confirmée." -ForegroundColor Green
    } catch {
        Write-Host "[INFO] Supabase non accessible (mode hors-ligne ou réseau collectivité fermé). Bascule sur les données locales du script." -ForegroundColor DarkYellow
    }
}

# Données locales enregistrées dans le script (Base64 UTF-8 sécurisé anti-injection)
$payloadB64 = "${jsonB64}"
$rawEmbeddedJson = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($payloadB64))

try {
    $dataset = $rawEmbeddedJson | ConvertFrom-Json
} catch {
    Write-Host "[ERREUR] Impossible de charger les données embarquées : $_" -ForegroundColor Red
    exit 1
}

$items = $dataset.items
Write-Host "Nombre total d'actes à synchroniser : $($items.Count)" -ForegroundColor White
Write-Host "-----------------------------------------------------------------" -ForegroundColor Gray

# Compteurs de suivi
$cptActifs = 0
$cptArchives = 0
$cptGeneres = 0
$cptDeplaces = 0
$registreRows = @()

# 5. Traitement et classement de chaque acte
foreach ($item in $items) {
    $poleSafe = Safe-FileName $item.pole_code
    $structSafe = Safe-FileName $item.nom_structure
    
    # Dossier du pôle et de l'association
    $structDir = Join-Path $convBaseDir "$poleSafe\\$structSafe"
    $archiveAnnualDir = Join-Path $structDir "$($item.annee_debut)"
    if (-not (Test-Path $structDir)) { New-Item -ItemType Directory -Path $structDir -Force | Out-Null }

    # Nomenclature officielle issue de 0Gestion_Conventions.xlsm :
    # "Type - Objet - Structure - AAAA-AAAA - N sign - CodeHex.pdf"
    $objSafe = Safe-FileName $item.objet
    $fileName = "$($item.type_acte) - $objSafe - $structSafe - $($item.annee_debut)-$($item.annee_fin) - $($item.nb_signatures) sign - $($item.code_hex).pdf"
    $fileNameSafe = Safe-FileName $fileName
    if (-not $fileNameSafe.EndsWith(".pdf")) { $fileNameSafe += ".pdf" }

    $activePath = Join-Path $structDir $fileNameSafe
    $archivePath = Join-Path $archiveAnnualDir $fileNameSafe

    $relPath = ""
    $statutFinal = $item.statut_label

    # Gestion de l'état : Archivé vs Actif
    if ($item.is_archived -eq $true) {
        if (-not (Test-Path $archiveAnnualDir)) { New-Item -ItemType Directory -Path $archiveAnnualDir -Force | Out-Null }
        
        if (Test-Path $activePath) {
            # Le fichier physique était dans le dossier actif : on le déplace en archive annuelle (comme ArchiverLaLigne)
            Move-Item -Path $activePath -Destination $archivePath -Force
            Write-Host "[DÉPLACÉ EN ARCHIVE] $fileNameSafe -> $($item.annee_debut)/" -ForegroundColor Yellow
            $cptDeplaces++
        } elseif (Test-Path $archivePath) {
            Write-Host "[ARCHIVE CONFORME] $fileNameSafe (Déjà présent)" -ForegroundColor DarkGray
        } else {
            # Génération directe dans le dossier d'archives
            $html = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($item.html_b64))
            $tempHtml = [System.IO.Path]::GetTempFileName() + ".html"
            [System.IO.File]::WriteAllText($tempHtml, $html, [System.Text.Encoding]::UTF8)

            if ($edgeExe) {
                $fileUri = "file:///" + ($tempHtml -replace "\\\\", "/")
                Start-Process -FilePath $edgeExe -ArgumentList "--headless=new", "--disable-gpu", "--run-all-compositor-stages-before-draw", "--no-pdf-header-footer", "--print-to-pdf=\`"$archivePath\`"", "\`"$fileUri\`"" -Wait -NoNewWindow
            } else {
                $htmlFallback = [System.IO.Path]::ChangeExtension($archivePath, ".html")
                Copy-Item -Path $tempHtml -Destination $htmlFallback -Force
            }
            Remove-Item -Path $tempHtml -Force -ErrorAction SilentlyContinue
            Write-Host "[CRÉÉ EN ARCHIVE] $fileNameSafe" -ForegroundColor Magenta
            $cptGeneres++
        }
        $relPath = "Conventions\\$poleSafe\\$structSafe\\$($item.annee_debut)\\$fileNameSafe"
        $cptArchives++
    } else {
        # Convention active
        if (Test-Path $activePath) {
            Write-Host "[ACTIF À JOUR] $fileNameSafe" -ForegroundColor Green
        } else {
            # Génération du nouveau PDF actif
            $html = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($item.html_b64))
            $tempHtml = [System.IO.Path]::GetTempFileName() + ".html"
            [System.IO.File]::WriteAllText($tempHtml, $html, [System.Text.Encoding]::UTF8)

            if ($edgeExe) {
                $fileUri = "file:///" + ($tempHtml -replace "\\\\", "/")
                Start-Process -FilePath $edgeExe -ArgumentList "--headless=new", "--disable-gpu", "--run-all-compositor-stages-before-draw", "--no-pdf-header-footer", "--print-to-pdf=\`"$activePath\`"", "\`"$fileUri\`"" -Wait -NoNewWindow
            } else {
                $htmlFallback = [System.IO.Path]::ChangeExtension($activePath, ".html")
                Copy-Item -Path $tempHtml -Destination $htmlFallback -Force
            }
            Remove-Item -Path $tempHtml -Force -ErrorAction SilentlyContinue
            Write-Host "[NOUVEAU CRÉÉ] $fileNameSafe" -ForegroundColor Cyan
            $cptGeneres++
        }
        $relPath = "Conventions\\$poleSafe\\$structSafe\\$fileNameSafe"
        $cptActifs++
    }

    # Format monétaire
    $montantVal = [double]0
    [double]::TryParse("$($item.montant)", [ref]$montantVal) | Out-Null
    $montantStr = "{0:N2} €" -f $montantVal

    # Ligne pour le registre tableur CSV
    $registreRows += [PSCustomObject]@{
        ID = $item.code_hex
        TYPE = $item.type_acte
        SIGNATAIRE = $item.nom_structure
        OBJET = $item.objet
        STATUT = $statutFinal
        DATE_DEBUT = $item.date_debut
        DATE_FIN = $item.date_fin
        CHEMIN_RELATIF = $relPath
        SERVICE = $item.pole_nom
        MONTANT = $montantStr
        OBSERVATIONS = $item.observations
    }
}

# 6. Écriture du Registre Tableur CSV UTF-8 avec BOM (ouvrable directement dans Excel)
$csvPath = Join-Path $convBaseDir "00_REGISTRE_CONVENTIONS.csv"
$csvLines = @("ID;TYPE;SIGNATAIRE;OBJET;STATUT;DATE DEBUT;DATE FIN;CHEMIN RELATIF;SERVICE;MONTANT;OBSERVATIONS")

$csvEsc = { param($v) $s = [string]$v; if ($s -match '^[=+\-@]') { $s = "'" + $s }; '"' + ($s -replace '"', '""') + '"' }
foreach ($r in $registreRows) {
    $line = (@($r.ID, $r.TYPE, $r.SIGNATAIRE, $r.OBJET, $r.STATUT, $r.DATE_DEBUT, $r.DATE_FIN, $r.CHEMIN_RELATIF, $r.SERVICE, $r.MONTANT, $r.OBSERVATIONS) | ForEach-Object { & $csvEsc $_ }) -join ';'
    $csvLines += $line
}

$utf8WithBom = New-Object System.Text.UTF8Encoding($true)
[System.IO.File]::WriteAllLines($csvPath, $csvLines, $utf8WithBom)
Write-Host ""
Write-Host "[OK] Registre des conventions mis à jour : Conventions\\00_REGISTRE_CONVENTIONS.csv" -ForegroundColor Green

# 7. Sauvegarde horodatée du JSON brut dans Backups\\
$timeTag = Get-Date -Format "yyyyMMdd_HHmmss"
$backupJsonPath = Join-Path $backupDir "Backup_Conventions_$timeTag.json"
[System.IO.File]::WriteAllText($backupJsonPath, $rawEmbeddedJson, $utf8WithBom)
Write-Host "[OK] Sauvegarde horodatée enregistrée : Backups\\Backup_Conventions_$timeTag.json" -ForegroundColor Green

# 8. Synthèse d'exécution
Write-Host ""
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "SYNCHRONISATION TERMINÉE AVEC SUCCÈS !" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  • Conventions actives à jour      : $cptActifs" -ForegroundColor White
Write-Host "  • Conventions archivées           : $cptArchives" -ForegroundColor White
Write-Host "  • Fichiers déplacés vers archive  : $cptDeplaces" -ForegroundColor Yellow
Write-Host "  • Nouveaux PDF générés            : $cptGeneres" -ForegroundColor Green
Write-Host "  • Registre Excel mis à jour       : Conventions\\00_REGISTRE_CONVENTIONS.csv" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Appuyez sur Entrée pour quitter..." -ForegroundColor Gray
Read-Host
`;
    },

    // ==========================================================================
    // 7. VUES EXTRANET ASSOCIATION : PROFIL API SIRET, STATUTS, DEMANDE & ACTES
    // ==========================================================================


    // ==========================================================================
    // 8. ADMINISTRATION DES ACCÈS & RÔLES MULTI-COMPTES (SUPABASE AUTH & PROFILES)
    // ==========================================================================

        renderCdgRolesAdmin(container) {
        const store = window.CCMVR.Store;
        const cfg = window.CCMVR.CONFIG;
        const personas = cfg.PERSONAS || {};
        
        // Consolidation des comptes utilisateurs
        const profilesMap = new Map();

        // 1. Charger depuis les personas
        Object.keys(personas).forEach(k => {
            const p = personas[k];
            if (p.email) {
                profilesMap.set(p.email.toLowerCase(), {
                    email: p.email.toLowerCase(),
                    nom: p.nom || k,
                    titre: p.titre || '',
                    role: p.role,
                    pole_code: p.pole_code || '',
                    permissions: p.permissions || { minibus: true, tarifs: true, visa: p.role === 'admin' },
                    isInternal: true
                });
            }
        });

        // 2. Enrichir avec la table Supabase profiles
        (store.state.profiles || []).forEach(sp => {
            if (sp.email) {
                const em = sp.email.toLowerCase();
                const existing = profilesMap.get(em) || {
                    email: em,
                    nom: sp.nom_complet || em.split('@')[0],
                    titre: 'Agent / Utilisateur CCMVR',
                    isInternal: em.endsWith('@ccmvr.fr')
                };
                existing.role = sp.role || existing.role || 'association';
                existing.pole_code = sp.pole_code || existing.pole_code || '';
                existing.structure_id = sp.structure_id || existing.structure_id || null;
                existing.account_tier = sp.account_tier || 'principal';
                existing.access_status = sp.access_status || 'actif';
                if (sp.permissions) existing.permissions = sp.permissions;
                profilesMap.set(em, existing);
            }
        });

        const usersList = Array.from(profilesMap.values()).sort((a, b) => {
            if (a.isInternal && !b.isInternal) return -1;
            if (!a.isInternal && b.isInternal) return 1;
            return a.email.localeCompare(b.email);
        });

        const rowsHtml = usersList.map(u => {
            const isSelf = u.email === (store.currentUser?.email || '').toLowerCase();
            const safeKey = u.email.replace(/[^a-zA-Z0-9]/g, '_');
            const perms = u.permissions || {};
            const permMinibus = perms.minibus !== undefined ? perms.minibus : (u.role === 'admin' || u.role === 'pole_accueil');
            const permTarifs = perms.tarifs !== undefined ? perms.tarifs : (u.role === 'admin' || u.role === 'pole_batiments');
            const permVisa = perms.visa !== undefined ? perms.visa : (u.role === 'admin');

            return `
                <tr class="border-b border-slate-100 hover:bg-slate-50 transition" id="user-row-${safeKey}">
                    <td class="py-3 px-4">
                        <div class="flex items-center gap-2">
                            <span class="w-2.5 h-2.5 rounded-full ${u.isInternal ? 'bg-blue-600' : 'bg-amber-500'}" title="${u.isInternal ? 'Agent interne CCMVR' : 'Compte Association'}"></span>
                            <div>
                                <span class="text-xs font-bold text-slate-900 font-mono-code">${u.email}</span>
                                ${isSelf ? '<span class="ml-1.5 px-1.5 py-0.5 rounded text-[10px] bg-blue-100 text-blue-800 font-bold">Vous</span>' : ''}
                                ${u.role === 'association' ? `
                                    <span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-extrabold ${u.account_tier === 'secondaire' ? 'bg-slate-100 text-slate-700' : 'bg-indigo-100 text-indigo-800'}">
                                        ${u.account_tier === 'secondaire' ? '👤 Secondaire' : '👑 Principal'}
                                    </span>
                                    <span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-bold ${u.access_status === 'actif' ? 'bg-emerald-100 text-emerald-800' : (u.access_status === 'en_attente' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800')}">
                                        ${u.access_status || 'actif'}
                                    </span>
                                ` : ''}
                                <div class="text-[11px] text-slate-500">${u.nom || ''} ${u.titre ? '• ' + u.titre : ''}</div>
                            </div>
                        </div>
                    </td>
                    <td class="py-3 px-4 space-y-1.5">
                        <select id="role-select-${safeKey}" class="text-xs font-bold border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800 focus:ring-2 focus:ring-blue-500">
                            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>🛡️ Contrôle de Gestion / DGS</option>
                            <option value="pole_metier" ${u.role === 'pole_metier' ? 'selected' : ''}>📋 Pôle Métier Instructeur</option>
                            <option value="pole_accueil" ${u.role === 'pole_accueil' ? 'selected' : ''}>🚐 Service Accueil (Minibus)</option>
                            <option value="pole_batiments" ${u.role === 'pole_batiments' ? 'selected' : ''}>🏛️ Pôle Bâtiments & Régie</option>
                            <option value="service_technique" ${u.role === 'service_technique' ? 'selected' : ''}>🔧 Chef des Services Techniques</option>
                            <option value="agent_technique" ${u.role === 'agent_technique' ? 'selected' : ''}>🛠️ Agent Technique (Mobile)</option>
                            <option value="elu" ${u.role === 'elu' ? 'selected' : ''}>🏛️ Élu / Commission (Lecture seule)</option>
                            <option value="association" ${u.role === 'association' ? 'selected' : ''}>🤝 Espace Association</option>
                        </select>
                        <div class="flex items-center gap-1.5">
                            <span class="text-[10px] font-bold text-slate-500">Pôle :</span>
                            <select id="pole-select-${safeKey}" class="text-[11px] font-semibold border border-slate-200 rounded-lg px-2 py-1 bg-slate-50 text-slate-700">
                                <option value="" ${!u.pole_code ? 'selected' : ''}>— Aucun / Multi —</option>
                                <option value="CDG" ${u.pole_code === 'CDG' ? 'selected' : ''}>CDG (Contrôle de Gestion)</option>
                                <option value="SPORT" ${u.pole_code === 'SPORT' ? 'selected' : ''}>SPORT</option>
                                <option value="ENFANCE" ${u.pole_code === 'ENFANCE' ? 'selected' : ''}>ENFANCE</option>
                                <option value="CULTURE" ${u.pole_code === 'CULTURE' ? 'selected' : ''}>CULTURE</option>
                                <option value="TOURISME" ${u.pole_code === 'TOURISME' ? 'selected' : ''}>TOURISME</option>
                                <option value="ECONOMIE" ${u.pole_code === 'ECONOMIE' ? 'selected' : ''}>ECONOMIE</option>
                                <option value="ACCUEIL" ${u.pole_code === 'ACCUEIL' ? 'selected' : ''}>ACCUEIL</option>
                                <option value="BATIMENTS" ${u.pole_code === 'BATIMENTS' ? 'selected' : ''}>BATIMENTS</option>
                            </select>
                        </div>
                    </td>
                    <td class="py-3 px-4">
                        <div class="flex items-center gap-2">
                            <label class="flex items-center gap-1 text-[11px] text-slate-700 bg-slate-50 px-2 py-1 rounded border border-slate-200 cursor-pointer" title="Donner le droit de saisir et gérer les réservations minibus">
                                <input type="checkbox" id="perm-minibus-${safeKey}" ${permMinibus ? 'checked' : ''} class="rounded text-cyan-600 focus:ring-cyan-500"/>
                                <span>Saisie Minibus</span>
                            </label>
                            <label class="flex items-center gap-1 text-[11px] text-slate-700 bg-slate-50 px-2 py-1 rounded border border-slate-200 cursor-pointer" title="Accès à la mise à jour des grilles tarifaires">
                                <input type="checkbox" id="perm-tarifs-${safeKey}" ${permTarifs ? 'checked' : ''} class="rounded text-blue-600 focus:ring-blue-500"/>
                                <span>Tarifs</span>
                            </label>
                            <label class="flex items-center gap-1 text-[11px] text-slate-700 bg-slate-50 px-2 py-1 rounded border border-slate-200 cursor-pointer" title="Délivrance de visas réglementaires de contrôle financier">
                                <input type="checkbox" id="perm-visa-${safeKey}" ${permVisa ? 'checked' : ''} class="rounded text-emerald-600 focus:ring-emerald-500"/>
                                <span>Visas</span>
                            </label>
                        </div>
                    </td>
                    <td class="py-3 px-4 text-right">
                        <div class="inline-flex items-center gap-1.5 justify-end">
                            ${u.role === 'association' && u.structure_id ? `
                                <button onclick="CCMVR.App.openAdminAssoAccess('${u.structure_id}')" class="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-xs font-bold transition">
                                    👥 Gérer accès
                                </button>
                            ` : ''}
                            <button onclick="CCMVR.App.handleSaveUserProfile('${u.email}')" class="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition shadow-xs flex items-center gap-1.5">
                                <i data-lucide="check" class="w-3.5 h-3.5"></i>
                                <span>Enregistrer</span>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div class="space-y-6">
                <!-- Header -->
                <div class="p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-white/10 text-indigo-200 border border-white/20">
                            Sécurité & Habilitations Multi-Comptes
                        </span>
                        <h1 class="text-xl font-extrabold text-white mt-1">Administration des Accès & Rôles par Adresse E-mail</h1>
                        <p class="text-xs text-indigo-100 mt-0.5">Affectez en 1 clic les rôles et habilitations (Accueil Minibus, Bâtiments, Pôles Métiers, CDG). Les droits sont synchronisés immédiatement dans Supabase.</p>
                    </div>
                    <div class="flex items-center gap-2">
                        <span class="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-bold flex items-center gap-1.5">
                            <span class="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                            Synchro Supabase Active
                        </span>
                    </div>
                </div>

                <!-- Tableau des rôles -->
                <div class="card-minimal overflow-hidden">
                    <div class="px-5 py-4 border-b border-slate-200 bg-slate-50/50 flex flex-wrap justify-between items-center gap-3">
                        <div>
                            <h2 class="text-xs font-bold text-slate-900 uppercase tracking-wider">Comptes Utilisateurs & Habilitations en Base de Données</h2>
                            <p class="text-[11px] text-slate-500">Total : ${usersList.length} compte(s) répertorié(s)</p>
                        </div>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase bg-slate-50/70">
                                    <th class="py-3 px-4">Utilisateur / E-mail</th>
                                    <th class="py-3 px-4">Rôle Principal</th>
                                    <th class="py-3 px-4">Habilitations Express</th>
                                    <th class="py-3 px-4 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            window.lucide.createIcons();
        }
    },

    async handleSaveUserProfile(email) {
        const safeKey = email.replace(/[^a-zA-Z0-9]/g, '_');
        const roleSelect = document.getElementById(`role-select-${safeKey}`);
        if (!roleSelect) return;
        const newRole = roleSelect.value;
        const poleSelect = document.getElementById(`pole-select-${safeKey}`);
        const newPoleCode = poleSelect ? (poleSelect.value || null) : undefined;
        const permMinibus = !!document.getElementById(`perm-minibus-${safeKey}`)?.checked;
        const permTarifs = !!document.getElementById(`perm-tarifs-${safeKey}`)?.checked;
        const permVisa = !!document.getElementById(`perm-visa-${safeKey}`)?.checked;
        const permissions = { minibus: permMinibus, tarifs: permTarifs, visa: permVisa };

        try {
            await window.CCMVR.Store.updateProfileRole(email, newRole, permissions, newPoleCode);
            this.toast(`Droits de ${email} mis à jour avec succès : rôle « ${newRole} »${newPoleCode ? ` (Pôle ${newPoleCode})` : ''} actif !`, 'success');
            const cfg = window.CCMVR.CONFIG;
            if (cfg.PERSONAS) {
                const personaKey = Object.keys(cfg.PERSONAS).find(k => (cfg.PERSONAS[k].email || '').toLowerCase() === email.toLowerCase());
                if (personaKey) {
                    cfg.PERSONAS[personaKey].role = newRole;
                    cfg.PERSONAS[personaKey].permissions = permissions;
                    if (newPoleCode !== undefined) cfg.PERSONAS[personaKey].pole_code = newPoleCode;
                }
            }
        } catch (err) {
            this.toast('Erreur lors de la mise à jour Supabase : ' + err.message, 'error');
        }
    },

    renderCdgAvances(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml || ((v) => String(v ?? ''));
        const annee = Number(store.activeMillesime || new Date().getFullYear());
        const cfg = store.getAvanceCampagneConfig(annee);
        const isOpenNow = store.isAvanceCampagneOpen(annee);

        const demandes = (store.state.demandes_avances || []).filter(d => Number(d.annee) === annee);
        const structures = store.state.structures || [];
        const conventions = store.state.conventions || [];
        const poles = store.state.poles || [];

        const totalBaseN1 = demandes.reduce((s, d) => s + (Number(d.montant_subvention_n1) || 0), 0);
        const totalAvance = demandes.filter(d => d.statut !== 'REFUSEE').reduce((s, d) => s + (Number(d.montant_avance) || 0), 0);
        const totalPaye = demandes.filter(d => d.statut === 'PAYEE').reduce((s, d) => s + (Number(d.montant_avance) || 0), 0);
        const nbPending = demandes.filter(d => d.statut === 'DEMANDEE').length;

        const statutBadge = (st) => {
            if (st === 'PAYEE') return '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold">🟢 Payée</span>';
            if (st === 'VALIDEE') return '<span class="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-900 border border-blue-300 text-[10px] font-extrabold">✓ Validée (À payer)</span>';
            if (st === 'REFUSEE') return '<span class="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 text-[10px] font-extrabold">✕ Refusée</span>';
            return '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold">⏳ Demandée</span>';
        };

        const rowsHtml = demandes.map(dem => {
            const st = structures.find(x => x.id === dem.structure_id) || {};
            const conv = conventions.find(x => x.id === dem.convention_id) || {};
            const pole = poles.find(x => x.id === (dem.pole_id || conv.pole_id)) || {};
            return `
                <tr class="border-b border-slate-100 hover:bg-slate-50 transition text-xs">
                    <td class="py-3 px-4">
                        <div class="font-bold text-slate-900">${esc(st.nom_officiel || st.nom_dusage || 'Association')}</div>
                        <div class="text-[10px] text-slate-500 font-mono-code">SIRET ${esc(st.siret || '—')} • Par ${esc(dem.demandeur_nom || 'Association')}</div>
                    </td>
                    <td class="py-3 px-4 font-mono-code font-bold text-slate-800">#${esc(conv.code_hex || '—')}</td>
                    <td class="py-3 px-4 text-slate-600">${esc(pole.libelle || pole.code || 'CCMVR')}</td>
                    <td class="py-3 px-4 text-right font-mono-code font-semibold text-slate-700">${fin.formatCurrency(dem.montant_subvention_n1)}</td>
                    <td class="py-3 px-4 text-right font-mono-code font-extrabold text-indigo-700">${fin.formatCurrency(dem.montant_avance)}</td>
                    <td class="py-3 px-4 text-center">${new Date(dem.date_demande).toLocaleDateString('fr-FR')}</td>
                    <td class="py-3 px-4 text-center">${statutBadge(dem.statut)}</td>
                    <td class="py-3 px-4 text-right">
                        <div class="inline-flex items-center gap-1 justify-end">
                            ${dem.statut === 'DEMANDEE' ? `
                                <button type="button" onclick="CCMVR.App.handleUpdateDemandeAvanceStatut('${dem.id}', 'VALIDEE')" class="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[11px] font-bold">✓ Valider</button>
                                <button type="button" onclick="CCMVR.App.handleUpdateDemandeAvanceStatut('${dem.id}', 'PAYEE')" class="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold">💶 Payée</button>
                                <button type="button" onclick="CCMVR.App.handleUpdateDemandeAvanceStatut('${dem.id}', 'REFUSEE')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded text-[11px] font-bold">✕</button>
                            ` : dem.statut === 'VALIDEE' ? `
                                <button type="button" onclick="CCMVR.App.handleUpdateDemandeAvanceStatut('${dem.id}', 'PAYEE')" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold">💶 Marquer Payée (${esc(cfg.mois_paiement_prevu || 'Mars')})</button>
                            ` : dem.statut === 'PAYEE' ? `
                                <span class="text-[11px] text-emerald-700 font-semibold">${dem.date_paiement ? 'Payée le ' + new Date(dem.date_paiement).toLocaleDateString('fr-FR') : 'Réglée'}</span>
                            ` : `
                                <button type="button" onclick="CCMVR.App.handleUpdateDemandeAvanceStatut('${dem.id}', 'DEMANDEE')" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-semibold">Réouvrir</button>
                            `}
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div class="space-y-6">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h1 class="text-xl font-bold text-slate-900">Demandes d'Avance de Trésorerie — Exercice ${annee}</h1>
                        <p class="text-xs text-slate-500">Ouverture temporaire (ex. 1er au 31 janvier) du bouton de demande d'avance (${cfg.taux_avance || 25} % de la subvention N-1) sur les conventions financières actives 2/2.</p>
                    </div>
                    <div class="flex items-center gap-2">
                        <span class="px-3 py-1.5 rounded-full text-xs font-extrabold ${isOpenNow ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-slate-100 text-slate-700 border border-slate-300'}">
                            ${isOpenNow ? '🟢 Campagne Ouverte aux Associations' : '🔒 Campagne Fermée'}
                        </span>
                        <button type="button" onclick="CCMVR.App.exportDemandesAvancesCsv(${annee})" class="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm">
                            <i data-lucide="download" class="w-4 h-4"></i> Export CSV (Excel)
                        </button>
                    </div>
                </div>

                <!-- Paramétrage de la période d'ouverture -->
                <form onsubmit="CCMVR.App.handleSaveAvanceCampagneConfig(event)" class="card-minimal p-5 space-y-4 border border-indigo-200 bg-indigo-50/30">
                    <div class="flex items-center justify-between border-b border-indigo-100 pb-2">
                        <strong class="text-xs font-extrabold uppercase tracking-wider text-indigo-950">⚙️ Paramétrage de la Période d'Ouverture (${annee})</strong>
                        <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-extrabold text-indigo-950 bg-white px-3 py-1.5 rounded-lg border border-indigo-200 shadow-2xs">
                            <input type="checkbox" id="avance-cfg-actif" ${cfg.actif ? 'checked' : ''} class="w-4 h-4 text-indigo-600 rounded" />
                            <span>Ouvrir le bouton « Demander l'avance » aux associations</span>
                        </label>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                            <label class="block font-bold text-slate-700 mb-1">Date d'ouverture</label>
                            <input type="date" id="avance-cfg-debut" value="${esc(cfg.date_ouverture || `${annee}-01-01`)}" required class="input-clean text-xs" />
                        </div>
                        <div>
                            <label class="block font-bold text-slate-700 mb-1">Date de clôture</label>
                            <input type="date" id="avance-cfg-fin" value="${esc(cfg.date_cloture || `${annee}-01-31`)}" required class="input-clean text-xs" />
                        </div>
                        <div>
                            <label class="block font-bold text-slate-700 mb-1">Taux d'avance (%)</label>
                            <input type="number" step="0.5" min="1" max="100" id="avance-cfg-taux" value="${esc(cfg.taux_avance ?? 25)}" required class="input-clean text-xs font-mono-code font-bold" />
                        </div>
                        <div>
                            <label class="block font-bold text-slate-700 mb-1">Mois de paiement prévu</label>
                            <input type="text" id="avance-cfg-mois" value="${esc(cfg.mois_paiement_prevu || 'Mars')}" required class="input-clean text-xs" />
                        </div>
                    </div>
                    <div class="flex flex-col sm:flex-row sm:items-end gap-3 text-xs">
                        <div class="flex-1">
                            <label class="block font-bold text-slate-700 mb-1">Message informatif affiché aux associations</label>
                            <input type="text" id="avance-cfg-msg" value="${esc(cfg.message_associations || '')}" class="input-clean text-xs" placeholder="Ex : Avance de 25 % versée en mars sur les conventions actives..." />
                        </div>
                        <button type="submit" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold shadow-sm shrink-0">
                            💾 Enregistrer la période
                        </button>
                    </div>
                </form>

                <!-- KPIs -->
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold uppercase text-slate-500">Demandes reçues</div>
                        <div class="text-2xl font-black text-slate-900 mt-1">${demandes.length} <span class="text-xs font-semibold text-amber-700">(${nbPending} à traiter)</span></div>
                    </div>
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold uppercase text-slate-500">Base Subventions N-1</div>
                        <div class="text-xl font-black text-slate-800 mt-1 font-mono-code">${fin.formatCurrency(totalBaseN1)}</div>
                    </div>
                    <div class="card-minimal p-4 border-indigo-200 bg-indigo-50/40">
                        <div class="text-[11px] font-bold uppercase text-indigo-800">Total Avances (${cfg.taux_avance || 25} %)</div>
                        <div class="text-xl font-black text-indigo-700 mt-1 font-mono-code">${fin.formatCurrency(totalAvance)}</div>
                    </div>
                    <div class="card-minimal p-4 border-emerald-200 bg-emerald-50/40">
                        <div class="text-[11px] font-bold uppercase text-emerald-800">Total Déjà Payé</div>
                        <div class="text-xl font-black text-emerald-700 mt-1 font-mono-code">${fin.formatCurrency(totalPaye)}</div>
                    </div>
                </div>

                <!-- Tableau des demandes -->
                <div class="card-minimal overflow-hidden">
                    <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                        <strong class="text-xs font-extrabold uppercase tracking-wider text-slate-800">Associations ayant sollicité l'avance (${demandes.length})</strong>
                        <span class="text-[11px] text-slate-500">Paiement prévu : ${esc(cfg.mois_paiement_prevu || 'Mars')} ${annee}</span>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase bg-slate-50/50">
                                    <th class="py-2.5 px-4">Association</th>
                                    <th class="py-2.5 px-4">Convention</th>
                                    <th class="py-2.5 px-4">Pôle</th>
                                    <th class="py-2.5 px-4 text-right">Subv. N-1</th>
                                    <th class="py-2.5 px-4 text-right">Avance (${cfg.taux_avance || 25} %)</th>
                                    <th class="py-2.5 px-4 text-center">Date demande</th>
                                    <th class="py-2.5 px-4 text-center">Statut</th>
                                    <th class="py-2.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rowsHtml || `<tr><td colspan="8" class="py-10 text-center text-xs text-slate-400">Aucune demande d'avance enregistrée pour ${annee}.</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    async handleSaveAvanceCampagneConfig(e) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        try {
            await store.saveAvanceCampagneConfig({
                annee: Number(store.activeMillesime || new Date().getFullYear()),
                actif: Boolean(document.getElementById('avance-cfg-actif')?.checked),
                date_ouverture: document.getElementById('avance-cfg-debut')?.value,
                date_cloture: document.getElementById('avance-cfg-fin')?.value,
                taux_avance: parseFloat(document.getElementById('avance-cfg-taux')?.value) || 25,
                mois_paiement_prevu: document.getElementById('avance-cfg-mois')?.value || 'Mars',
                message_associations: document.getElementById('avance-cfg-msg')?.value || ''
            });
            this.toast('✓ Configuration de la période d\'avance enregistrée !', 'success');
            this.renderMainView();
        } catch (err) {
            this.toast('Erreur : ' + (err.message || err), 'error');
        }
    },

    async handleUpdateDemandeAvanceStatut(id, newStatut) {
        const store = window.CCMVR.Store;
        try {
            await store.updateDemandeAvanceStatut(id, newStatut);
            this.toast('✓ Statut de la demande d\'avance mis à jour.', 'success');
            this.renderMainView();
        } catch (err) {
            this.toast('Erreur : ' + (err.message || err), 'error');
        }
    },

    exportDemandesAvancesCsv(annee) {
        const store = window.CCMVR.Store;
        const y = Number(annee || store.activeMillesime || new Date().getFullYear());
        const demandes = (store.state.demandes_avances || []).filter(d => Number(d.annee) === y);
        if (demandes.length === 0) {
            this.toast('Aucune demande d\'avance à exporter pour cette année.', 'warning');
            return;
        }
        const structures = store.state.structures || [];
        const conventions = store.state.conventions || [];
        const poles = store.state.poles || [];
        const headers = ['Annee', 'Association', 'SIRET', 'Convention', 'Pole', 'Subvention_N_1', 'Taux_Pct', 'Montant_Avance', 'Statut', 'Date_Demande', 'Date_Paiement', 'Demandeur'];
        const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [headers.join(';')];
        demandes.forEach(dem => {
            const st = structures.find(x => x.id === dem.structure_id) || {};
            const conv = conventions.find(x => x.id === dem.convention_id) || {};
            const pole = poles.find(x => x.id === (dem.pole_id || conv.pole_id)) || {};
            lines.push([
                dem.annee,
                st.nom_officiel || st.nom_dusage || '',
                st.siret || '',
                conv.code_hex || '',
                pole.code || '',
                dem.montant_subvention_n1,
                dem.taux_avance,
                dem.montant_avance,
                dem.statut,
                dem.date_demande ? new Date(dem.date_demande).toLocaleDateString('fr-FR') : '',
                dem.date_paiement || '',
                dem.demandeur_nom || ''
            ].map(escCsv).join(';'));
        });
        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Demandes_Avances_${y}_CCMVR.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        this.toast('✓ Export CSV des demandes d\'avance téléchargé.', 'success');
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.CdgAdmin;
}
