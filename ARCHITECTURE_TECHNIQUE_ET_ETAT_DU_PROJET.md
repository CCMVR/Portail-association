# Architecture Technique, État des Lieux & Guide de Continuité IA
**Application : Plateforme Intercommunale des Subventions, Conventions & Aides en Nature**  
**Collectivité : Communauté de Communes Marches du Velay Rochebaron (CCMVR)**  
*SIRET Collectivité : `20007342700011` — Dernière mise à jour : 24 décembre 2026 (v6.6.3 — Nettoyage reliquats JS/Enfance, révocation RPC `sql/19_v6_6_3_cleanup_and_hardening.sql` & sync documentation)*

---

> [!IMPORTANT]
> **Boussole & Règle d'Or pour Modèle IA :**  
> 1. Ce document constitue la source de vérité technique du projet. Consultez en priorité la **Section 2 (Index d'Intervention Rapide & Contraintes BDD)** avant toute modification du code afin de cibler directement le bon fichier modulaire.  
> 2. **Règle absolue d'intégrité :** ne **JAMAIS** modifier ni supprimer de fichier dans `ANNEXES/` ou `Archives/` (archives historiques et pièces annexes en lecture seule stricte).  
> 3. **Anti-régression obligatoire :** après chaque patch, exécuter `python scripts/verify_unification.py --browser` (audit statique + 25 tests V8 headless) et `python -m py_compile scripts/*.py desktop/*.py`.  
> 4. **Déploiements automatisés Supabase MCP + GitHub :** appliquer directement les migrations SQL (`apply_migration`), redéployer directement les Edge Functions (`deploy_edge_function`) et vérifier la sécurité (`get_issues`) sur le projet `fnudhgwtgqznstnmzdfp`, puis commiter et pousser sur GitHub (`.githooks/pre-push`).

---

## 1. Cartographie de l'Arborescence (Racine Unifiée)

```text
Portail-association/ (Racine du projet & du déploiement GitHub Pages)
├── index.html                                   # Point d'entrée HTML5 + PWA (manifest, sw.js, barre mobile)
├── manifest.webmanifest                         # Manifeste PWA (icônes 192 & 512, display standalone)
├── sw.js                                        # Service Worker PWA (app shell & mode hors-ligne)
├── logo-collectivite.png                        # Logo officiel de la CCMVR
├── README.md                                    # Présentation générale, accès et guide de déploiement (v6.6.3)
├── ARCHITECTURE_TECHNIQUE_ET_ETAT_DU_PROJET.md  # [CE DOCUMENT] Architecture, règles métier et carte de routage IA (v6.6.3)
├── cahier_des_charges.md                        # Cahier des charges fonctionnel, juridique et méthodologique (v6.6.3)
├── .gitignore                                   # Exclusion Archives/, ANNEXES/, builds (.exe), scripts/.env, CSV publipostage & DOSSIER_PASSATION*.docx
├── sql/                                         # Scripts SQL PostgreSQL ordonnés chronologiquement (00 → 18)
│   ├── 00_schema_supabase.sql                   # DDL PostgreSQL 15+ initial (tables, clés étrangères CASCADE, RLS de base)
│   ├── 01_services_techniques.sql               # Migration Services Techniques (agents_techniques, equipements_sites, interventions_techniques)
│   ├── 02_production_hardening.sql              # Migration durcissement prod : RLS strict, v_dossiers_association, purge tests, bucket privé
│   ├── 03_unification_enfance_2027.sql          # Migration v6.0 : tables demandesub2027_*, rôle elu, pont atomique & verrou optimiste
│   ├── 04_correctifs_v6_0_1.sql                 # Migration v6.0.1 : vues consolidées et index
│   ├── 05_hardening_v6_0_2.sql                  # Migration v6.0.2 : ccmvr_otps serveur, justificatifs_dossiers, triggers RBAC, vues v_demandesub2027_*_elu, Storage privé
│   ├── 06_multi_comptes_et_recettes_caf.sql     # Migration v6.1 : multi-comptes Principal/Secondaire, pré-autorisations & colonnes recettes CAF
│   ├── 07_audit_hardening_v6_2_0.sql            # Migration v6.2.0 : colonne metadata JSONB, RPC ccmvr_asso_update_dossier, verrou VALIDE, vues Élus & Storage durcis
│   ├── 08_cleanup_and_hardening.sql             # Migration v6.2.1 : suppression 20 tables V1/projet_*, purge Storage public, lock anon complet, initplan & index FK
│   ├── 09_rename_structure_usage.sql            # Migration v6.3.1 : RPC ccmvr_staff_rename_structure_usage (nom d'usage interne par instructeurs)
│   ├── 10_module_sport_2027.sql                 # Migration v6.4.0 : tables sport_campagnes_config, sport_dossiers_2027, sport_documents_2027, vue Élus & RPCs atomiques
│   ├── 11_sport_2027_hotfix.sql                 # Migration v6.4.1 : hotfix perm edit_dossiers, 5 SIREN pilotes & Storage RLS Sport
│   ├── 12_sport_rls_consolidation_v6_4_2.sql    # Migration v6.4.2 : consolidation RLS Sport (suppression policies permissives multiples) & lecture pièces Élus
│   ├── 13_fixes_uploads_checklist_and_incomplete_v6_4_3.sql # Migration v6.4.3 : uploads Enfance Storage RLS, visibilité 10 pièces pôles & Supervision INCOMPLET
│   ├── 14_prelaunch_hardening_v6_4_4.sql            # Migration v6.4.4 : verrou Sport 2027 post-soumission, droits vues, purge grille Sport & profil Enfance
│   ├── 15_v6_5_0_field_fixes.sql                  # Migration v6.5.0 : details_2025, autres_70_73_saisi/74_saisi, fix overflow v_jours_treso & migration historique
│   ├── 16_v6_6_0_sport_workflow_avances.sql       # Migration v6.6.0 : déblocage Commission/Conseil Pôle, Sport 5,10 € + conversion aides, scans 25 Mo & tables avances 25 %
│   ├── 17_v6_6_1_cleanup_and_indexes.sql          # Migration v6.6.1 : index FK demandes_avances(dossier_id) & consolidation RLS avances (0 doublon SELECT)
│   ├── 18_v6_6_2_security_and_cleanup.sql         # Migration v6.6.2 : révocation EXECUTE PUBLIC/anon/authenticated sur RPC internes Enfance 2027
│   └── 19_v6_6_3_cleanup_and_hardening.sql        # Migration v6.6.3 : révocation demandesub2027_register_new_asso & suppression index token obsolète
├── assets/icons/                                # Icônes PWA générées (192x192, 512x512)
├── css/
│   └── styles.css                               # Styles métier, ergonomie mobile terrain, impression @page print A4
├── docs/
│   ├── charte_de_bonne_conduite.md              # Charte d'engagement réciproque collectivité / associations
│   └── modele_convention_cadre_ccmvr.md         # Tronc commun contractuel verrouillé (12 articles juridiques socles)
├── modules/
│   └── enfance/                                 # Module autonome Enfance-Jeunesse & Solidarités 2027 (ES6 embarqué via iframe + postMessage)
│       ├── index.html                           # Point d'entrée module (mode embarqué ?embedded=1 ou autonome)
│       ├── css/                                 # Charte visuelle Excel fidèle (theme-excel.css, print.css)
│       └── js/                                  # 8 onglets + Simulateur 2027 + Ratios 150j + Commission
│   └── sport/                                   # Module autonome Sport 2027 (ES6 embarqué via iframe + postMessage)
│       ├── index.html, css/sport.css            # Point d'entrée & charte Sport 2027
│       └── js/                                  # calcul-sport.js (7 volets + Nouveau mandat), 5 onglets, sport-dashboard.js (Simulateur & Export .xlsx)
├── tests/
│   └── smoke_and_unit_tests.html                # Suite de 25 tests unitaires & smoke exécutée dans V8 réel (JS global + ES6 Enfance/Sport)
├── scripts/
│   ├── verify_unification.py                    # Audit statique CI complet + option --browser (Edge/Chrome headless)
│   ├── run_browser_checks.py                    # Lanceur Python headless de tests/smoke_and_unit_tests.html
│   ├── .env.example                             # Modèle variables locales pour import unifié
│   ├── import_2026_legacy.py                    # Copie autonome en lecture seule des helpers d'extraction 2026 (sans modifier ANNEXES/)
│   ├── import_unifie_enfance_2027.py            # Import 2026 (structures + demandesub2027_*) & pré-création comptes Auth/Élus/Assos
│   └── import_sport_2026.py                     # Import 2026 des 6 clubs pilotes Sport (lecture seule sur module sport/) vers sport_dossiers_2027
├── desktop/                                     # Logiciel Desktop Windows & moteur de synchronisation automatique
│   ├── sync_engine.py                           # Moteur anti-conflits (.ccmvr-sync.lock, SHA-256, manifeste, ANNEE_POLE / POLE_ANNEE)
│   ├── ccmvr_desktop.py                         # Fenêtre Edge WebView2 + serveur local + synchro auto en arrière-plan
│   ├── requirements.txt                         # Dépendances Python
│   └── build_exe.ps1                            # Script de compilation PyInstaller (.exe)
├── supabase/
│   └── functions/
│       ├── proxy-api-entreprise/index.ts        # Edge Function : relai serveur-à-serveur API Entreprise & PDF binaires
│       ├── send-email/index.ts                  # Edge Function : expédition e-mail transactionnel Brevo & OTP HMAC
│       └── manage-tech-agent/index.ts           # Edge Function : gestion sécurisée des Agents Tech (Supabase Auth)
├── Archives/                                    # [Ignoré par Git] Présentations, anciens modèles PDF/Excel, audit Word & scripts scratch
└── js/
    ├── pdf-lib.min.js                           # Librairie PDF-Lib pour extraction/remplacement de la dernière page scannée
    ├── config.js                                # Paramètres, clés publiques, 14 communes CCMVR, rôles, seuils, 12 articles
    ├── finance-engine.js                        # Ratios financiers, barème de scoring, validation IBAN, API Gouv / INSEE
    ├── doc-generator.js                         # Générateur HTML/A4 des conventions, avenants, feuille de clôture & Word
    ├── store.js                                 # Store réactif cœur (Auth persistante, session, cache, hydratation Supabase, personas, badges)
    ├── store-dossiers.js                        # Extension Store (Structures, Dossiers, Workflow, Cumul 23k€, Signataires, Suppressions cascade)
    ├── store-conventions.js                     # Extension Store (Conventions, Avenants max 3, Visas, Signatures SES, Socles & Annexes)
    ├── store-config-files.js                    # Extension Store (Critères & Grilles Pôles, Pièces justificatives & Storage privé)
    ├── store-tech.js                            # Extension Store (Prestations en Nature, Minibus, Tarifs, État des lieux, Services Tech)
    ├── notification-service.js                  # Moteur d'e-mails transactionnels (via Edge Function send-email)
    ├── app-core.js                              # Layout, bouton PWA, navigation mobile/desktop, RGPD & routage vues
    ├── app-auth.js                              # Auth Portail + Agent Tech, inscription SIRET, OTP & accès restreint
    ├── app-cdg.js                               # Cockpit Contrôle de Gestion 360°, registre filtrable, socles & annuaire
    ├── app-cdg-admin.js                         # Administration CDG : habilitations/rôles, backup réseau & avances 25 % N-1
    ├── app-pole.js                              # Instruction par Pôle (Sport, Culture, Tourisme, Enfance, Éco), commission, FAQ
    ├── app-pole-config.js                       # Configurateur de critères, barèmes & dispositifs/volets des Pôles Métiers
    ├── app-regie.js                             # Calendrier minibus, locaux, états des lieux
    ├── app-technique.js                         # Saisie mobile terrain & agenda partagé bidirectionnel
    ├── app-technique-admin.js                   # Journal CSV, administration agents tech, équipements & tarif horaire
    ├── app-sync.js                              # UI Dossier Automatique (Desktop pywebview)
    ├── app-asso.js                              # Extranet association : identité juridique, multi-signataires & validation visuelle
    ├── app-asso-demande.js                      # Extranet association : formulaire de demande, budgets (<23k/PCG/nature) & brouillons
    ├── app-asso-suivi.js                        # Suivi association : minibus, état des lieux, conventions actives & compléments
    ├── app-asso-parametres.js                   # Paramètres compte asso, mot de passe, délégation Principal/Secondaire & retour CdG
    ├── app-enfance-bridge.js                    # Pont postMessage & iframe vers modules/enfance/ (Asso, CdG, Pôle Enfance, Élus)
    ├── app-sport-bridge.js                      # Pont postMessage & iframe vers modules/sport/ (Asso, CdG, Pôle Sport, Élus)
    ├── app-elu.js                               # Synthèse multi-pôles 100 % lecture seule pour Élus & Commission
    ├── modals-dossier.js                        # Modales d'instruction 360°, passerelle Enfance 2027, retour CdG->Pôle & mode lecture seule Élu
    ├── modals-convention.js                     # Modales de conventions, avenants (max 3), scan PDF-Lib dernière page & signature OTP SES (Art. 1367 C. civ.)
    ├── modals-annuaire.js                       # Modales API Entreprise, lecteur PDF, checklist 10 pièces, édition CdG & CER
    └── app.js                                   # Orchestrateur fusionnant tous les modules dans window.CCMVR.App
```

---

## 2. Index d'Intervention Rapide pour Agent IA (Prompt Map & Contraintes BDD)

### 2.1 Table de Routage par Fonctionnalité

| Domaine / Besoin | Fichier cible (`js/`) | Fonctions principales à inspecter |
| :--- | :--- | :--- |
| **Inscription Association (SIRET unique & Lecture seule)** | `app-auth.js` | `handleStartNewAssociationSignup`, `triggerSignupApiGouvLookup`, `handleSignupSubmit` |
| **Réinitialisation Mot de Passe (Lien Supabase Auth)** | `app-auth.js` & `store.js` | `openForgotPasswordModal`, `openSetNewPasswordModal`, `store.requestPasswordReset`, `store.updateLoggedUserPassword` |
| **Multi-Signataires & Comptes Principal / Secondaire** | `app-asso.js`, `app-asso-parametres.js` & `store.js` | `openAddSignataireModal`, `renderAssoParametres`, `approveAccess`, `revokeAccount`, `saveSelfPassword` |
| **Budget Simplifié (< 23 k€) à Charge Unique** | `app-asso-demande.js` | `renderAssoDemandeForm` (`simp-total-charges`), `recalcLiveFormRatios` |
| **Budget PCG Asso ($\ge$ 23 k€) & Solde en Direct** | `app-asso-demande.js` | `computePcgEquilibre`, `box-pcg-equilibre-budget`, `recalcLiveFormRatios` |
| **Concours en Nature Exclusif & Dispense Budgétaire** | `app-asso-demande.js` | `nat-cat-choice` (radio buttons), `budget-mode-nature`, `goToDemandeStep` |
| **Conditionnement & Invisibilité de l'Accès Minibus** | `app-core.js` | `getTabsForCurrentRole` (`hasSignedMb`), `switchTab('asso_minibus')` |
| **Sauvegarde Brouillon & Transmission Définitive** | `app-asso-demande.js` & `store-dossiers.js` | `handleSaveDraftDemande`, `resumeDraftDemande`, `handleSubmitGrantApplication`, `store.submitGrantApplication` |
| **Suivi Scindé des Conventions Actives (2/2) & Dossiers** | `app-asso-suivi.js` | `renderAssoConventions` (sections distinctes conventions exécutoires vs instruction) |
| **Règle du seuil cumulé annuel de 23 000 €** | `store-dossiers.js` | `getCumulAnnuelStructure`, `isDossierSoumisCdg` |
| **Instruction 360°, Double Note & Avancement Signatures** | `modals-dossier.js` | `openDossierModal`, `openWorkflowStepTransitionModal`, `executeWorkflowStepTransition` |
| **Badges de Suivi Juridique (0/2, 1/2, 2/2)** | `modals-annuaire.js` & `app-cdg.js` | `getWorkflowBadge`, `renderCdgRegistre` |
| **Registre Général & Filtre Minibus / Nature** | `app-cdg.js` | `renderCdgRegistre`, `setRegistreFilter('convType', 'MINIBUS')` |
| **Création / Édition d'Avenants (`#HEX-AV1`)** | `modals-convention.js` & `store-conventions.js` | `openCreateAvenantModal`, `handleSaveAvenant`, `handleVisaCdgAvenant`, `store.createAvenant` |
| **Aperçu Convention, Scan Présidente & Découpe `pdf-lib`** | `modals-convention.js` | `openConventionPreviewModal`, `handleUploadSignedConventionScan`, `handleTransmettreConventionAsso` |
| **Génération HTML/PDF Convention, Avenant & Pied de page** | `doc-generator.js` | `buildFullConventionHTML`, `buildAvenantHTML`, `wrapOfficialDocumentHTML` |
| **Rectification exceptionnelle d'une association par le CdG** | `modals-annuaire.js` & `app-cdg.js` | `openEditStructureModal`, `handleSaveStructureEdit`, `renderAssociationsRegistrySpreadsheet` |
| **Cockpit CDG Habilitations Express (Minibus, Tarifs, Visas)** | `app-cdg-admin.js` & `store.js` | `renderCdgRolesAdmin`, `handleSaveUserProfile`, `store.updateProfileRole` |
| **Demandes d'Avance 25 % N-1 (CDG & Associations)** | `app-cdg-admin.js`, `app-asso-suivi.js` & `store-conventions.js` | `renderCdgAvances`, `handleSaveAvanceCampagneConfig`, `requestConventionAvance` |
| **Suppressions définitives en cascade (BDD + LocalStorage)** | `store-dossiers.js` & `store-conventions.js` | `deleteDossierAndRelatedData`, `deleteConvention`, `deleteStructureAndRelatedData` |
| **Paramètres généraux, Rôles, 12 Articles, Modèles Avenant** | `config.js` | `window.CCMVR.CONFIG` |
| **Grilles d'Évaluation & Bouton Nouveau Dispositif** | `app-pole-config.js` & `store-config-files.js` | `renderPoleCriteresConfig`, `openEditCritereModal`, `handleSaveCritere`, `openEditCategoryModal` |
| **Moteur d'Évaluation Dynamique des Grilles** | `finance-engine.js` | `evaluateGrilleSport`, `evaluatePoleDossier` |
| **Expédition E-mail Transactionnel Certifié (DKIM/DMARC)** | `notification-service.js` & `send-email/index.ts` | `sendAccountVerificationOtp`, `sendEmail` |
| **Checklist & Pièces Officielles (« Dites-le-nous une fois »)** | `modals-annuaire.js`, `finance-engine.js` & `store-config-files.js` | `openLeCompteAssoChecklistModal`, `getLeCompteAssoChecklist`, `openDocumentPreviewModal` (`_resolveDocSignedUrl`) |
| **Feedback Visuel Formulaires (Vert/Jaune/Rouge)** | `app-asso.js`, `app-asso-demande.js` & `app-core.js` | `applyFormVisualFeedback`, `recalcLiveFormRatios` |
| **Synchronisation Supabase des Socles & Tronc Commun** | `store-conventions.js` & `app-cdg.js` | `saveSocleCommunArticles`, `resetSocleCommunArticles`, `conventions_socles` |
| **Organigramme Décisionnel Visuel Minimaliste (SVG/Schéma)** | `app-pole.js` | `renderPoleFaqMemo`, `toggleMemoView` |
| **État des Lieux Contradictoire Dématérialisé (Minibus / Locaux)** | `app-regie.js`, `app-asso-suivi.js` & `store-tech.js` | `openEtatDesLieuxModal`, `handleSaveEtatDesLieux`, `printEtatDesLieux`, `store.saveEtatDesLieuxPrestation` |
| **Durcissement Sécurité & Audit v6.2.0+** | `sql/02_production_hardening.sql`, `sql/05_hardening_v6_0_2.sql`, `sql/07_audit_hardening_v6_2_0.sql`, `sql/08_cleanup_and_hardening.sql`, `send-email/index.ts`, `proxy-api-entreprise/index.ts`, `manage-tech-agent/index.ts` | `v_dossiers_association`, `v_dossiers_elu`, `ccmvr_asso_update_dossier`, `ccmvr_guard_conventions_write`, `ccmvr_otps`, `saveAgentTechnique` |
| **Suite Anti-Régression Statique & V8** | `scripts/verify_unification.py`, `scripts/run_browser_checks.py`, `tests/smoke_and_unit_tests.html` | `python scripts/verify_unification.py --browser` (lexer JS, `Object.assign`, sync `sw.js`, 25 tests V8 headless) |
| **Services Techniques Mobile (PWA, Hors-Ligne, Équipe, Matériel)** | `app-technique.js`, `store-tech.js`, `app-auth.js` | `renderTechSaisieMobile`, `handleSaveTechIntervention`, `flushOfflineTechQueue`, `handleTechAgentLoginSubmit` |
| **Agenda Partagé Bidirectionnel (Prévisionnel Pôles ↔ Réel Agent)** | `app-technique.js`, `store-tech.js` | `renderTechAgendaPartage`, `openPlanPrevisionnelModal`, `startConvertPrevisionnel` |
| **Administration Agents Tech, Équipements & Tarif Horaire** | `app-technique-admin.js`, `store-tech.js` | `renderTechAdministration`, `handleSaveAgentTechnique`, `handleSaveEquipementModal`, `handleSaveTechTarif` |
| **Dossier Automatique Anti-Conflits & Logiciel Desktop Windows** | `app-sync.js`, `desktop/sync_engine.py`, `desktop/ccmvr_desktop.py` | `renderCdgSyncDossier`, `runWebDirectorySync`, `sync_folder`, `DistributedFolderLock` |
| **Module Enfance-Jeunesse 2027 (Multi-services, Bilan, Barèmes 2027)** | `app-enfance-bridge.js` & `modules/enfance/` | `renderAssoEnfance2027`, `renderEnfanceCampagneBackoffice`, `openEnfanceAnalyseForSiren`, `simulateDossier2027` |
| **Suivi Association (Minibus, Conventions, Compléments Incomplet)** | `app-asso-suivi.js` | `renderAssoMinibusAndNature`, `renderAssoConventions`, `openCompleteIncompleteDossier`, `submitIncompleteComplements` |
| **Vue Élus & Commission (Lecture Seule & Synthèse Graphique SVG)** | `app-elu.js` & `modules/enfance/js/admin/commission-view.js` | `renderEluSyntheseGlobale`, `renderCommissionSummaryView`, `ccmvr_is_elu` |
| **Pont Atomique Enfance → Portail & Verrou Anti-Écrasement** | `sql/03_unification_enfance_2027.sql` & `modules/enfance/js/state.js` | `demandesub2027_sync_to_portail_dossier`, `demandesub2027_save_my_dossier_auth` (`CONFLICT_UPDATED_AT`), `demandesub2027_apply_proposition_to_portail` |
| **Module Sport 2027 (Grille 7 Volets, Simulateur & Passerelles)** | `app-sport-bridge.js`, `modules/sport/` & `sql/10_module_sport_2027.sql` | `renderAssoSport2027`, `renderSportCampagneBackoffice`, `openSportAnalyseForSiren`, `renderSportDossierBridgeCard`, `renderSportAdmin` |
| **Parcours Associatif Unifié (« Déposer une Demande ») & Menu Admin Groupé** | `app-core.js` & `app-asso-demande.js` | `getTabsForCurrentRole`, `renderNavigation`, `openStandardDemandeFromHub`, `returnToDemandeHub` |
| **Renommage Nom d'Usage Interne par Instructeurs** | `modals-dossier.js` & `sql/09_rename_structure_usage.sql` | `openRenameStructureUsageModal`, `ccmvr_staff_rename_structure_usage` |

### 2.2 Contraintes Strictes de la Base PostgreSQL Supabase

1. **`public.dossiers_subventions`** :
   - Colonnes physiques : `id`, `code_hex`, `structure_id`, `pole_id`, `annee`, `intitule_projet`, `montant_demande`, `montant_propose_pole`, `montant_vote`, `statut_workflow`, `motif_incomplet`, `notes_internes_pole`, `notes_internes_cdg`, `metadata` (`JSONB`, ajoutée par `sql/07_audit_hardening_v6_2_0.sql`), `date_depot`, `date_visa_cdg`, `date_vote_conseil`.
   - Les champs étendus (`description_projet`, `commentaire_association`, `nature_demande`, `nature_categories`, `montant_valorisation_nature`, `statut_nature`, `budget_type_choice`, `historique_statuts`) sont stockés en JSON dans `metadata` (avec fallback historique sur `notes_internes_pole`) et exposés proprement dans les vues `v_dossiers_association` / `v_dossiers_elu` sans fuiter les notes internes collectivité.
2. **`public.conventions`** :
   - Colonnes physiques : `id`, `code_hex`, `structure_id`, `dossier_id`, `pole_id`, `type_convention`, `date_debut`, `date_fin`, `duree_mois`, `statut_signature`, `date_signature_asso`, `date_signature_ccmvr`, `nom_fichier_docx`, `nom_fichier_pdf`.
   - Lors de la création (`ensureConventionForVotedDossier` ou `createOrUpdateCustomConvention`), `date_signature_asso: null` et `date_signature_ccmvr: null` doivent être explicitement définis afin d'éviter tout horodatage automatique indu par Postgres. Une fois passée à `VALIDE` (2/2), le trigger SQL `ccmvr_guard_conventions_write` et l'UI bloquent toute modification de contenu (seuls de nouveaux avenants plafonnés à 3 restent possibles).
   - Les avenants sont identifiés par `type_convention = 'AVENANT'` et `code_hex LIKE '<HEX_PARENT>-AV%'`, et leurs métadonnées riches (`articles`, `montant_delta`, `soumis_visa_cdg`, `transmis_asso`) sont stockées en JSON dans `nom_fichier_docx` et `conventions_custom_meta`.
3. **`public.prestations_nature_consommees`** :
   - Rattachée à `structure_id` et `type_prestation_id` (colonne `dossier_id` optionnelle renseignée uniquement si UUID valide, sans contrainte bloquante si nulle).
4. **Synchronisation `localStorage` et Intégrité Réseau** :
   - En cas d'indisponibilité du réseau ou de latence Supabase, le store local (`store.js`) assure le fallback transparent sans blocage de l'interface utilisateur. Toute suppression en cascade purge à la fois Supabase et les clés locales (`ccmvr_custom_*`, `ccmvr_scan_*`, `ccmvr_governance_*`).

---

## 3. Circuit de Décision, Cumul Annuel 23 000 € & Cycle de Vie des Conventions

### 3.1 Règle du Seuil Légal de 23 000 € (Cumul Annuel par Exercice Civil)
Le seuil de 23 000 € (Décret n° 2001-495) s'apprécie **en cumul annuel sur l'exercice civil** pour une même structure (`store.getCumulAnnuelStructure(structureId, annee)`), et les compteurs sont remis à zéro l'année suivante :
* Si une association sollicite 20 000 € en fonctionnement (cumul = 20 000 € < 23 000 € $\rightarrow$ circuit allégé Pôle Métier uniquement). Si elle dépose ensuite la même année une demande de 5 000 € pour un projet (ou un avenant de +5 000 €), son cumul annuel passe à **25 000 € ($\ge 23\,000\text{ €}$)** : cette seconde demande (ou cet avenant) déclenche automatiquement le **circuit renforcé avec 1re validation obligatoire par le Contrôle de Gestion (CdG)**.

### 3.2 Schéma Complet du Workflow

```mermaid
flowchart TD
    Brouillon["0. Enregistrement en Brouillon (Statut BROUILLON)\n(Strictement masqué aux services instructeurs)"] -.-> Depot["1. Validation Définitive par l'Association\n('Valider et transmettre définitivement' -> Statut DEPOSE)"]
    
    Depot --> TypeDemande{"Nature de la demande ?"}
    
    TypeDemande -->|"Concours en Nature Exclusif\n(Minibus / Locaux / Matériel / Personnel)"| NatFlow["Dispense de budget financier asso\nValorisation en coût complet par la Régie CCMVR"]
    TypeDemande -->|"Subvention Financière\n(Numéraire ou Mixte)"| FinFlow["Saisie Budget\n(< 23k€ : Charges unifiées / >= 23k€ : PCG avec solde)"]
    
    NatFlow --> B
    FinFlow --> B
    
    B{"Cumul annuel de l'association\n(demande incluse) >= 23 000 € ?"}
    
    B -->|"< 23 000 € (Circuit allégé)"| C["2. Instruction & Validation Pôle Métier\n(AVIS_POLE_FAVORABLE)\nMontant diminué masqué à l'asso"]
    
    B -->|">= 23 000 € (Circuit renforcé)"| D["2a. 1re Validation : Audit 360° Contrôle de Gestion\n(Visa préalable CdG -> VISE_CDG)"]
    D -->|"Réserves ou Incomplet"| D_RET["Dossier Incomplet / Message public à l'association"]
    D_RET --> D
    D -->|"Visa CdG accordé"| E["2b. 2e Validation : Instruction Pôle Métier\n(AVIS_POLE_FAVORABLE)"]
    
    C --> F["3. Validation en Commission Thématique\n(VALIDE_COMMISSION)"]
    E --> F
    
    F --> G["4. Vote du Conseil Communautaire\n(VOTE_CONSEIL - Révélation du montant voté)"]
    G --> H["5. Convention en cours d'édition par le Pôle\n(Badge: '⏳ 0/2 En attente de signature')"]
    H --> I["6. Signature de Madame la Présidente CCMVR\n(Scan p.5/5 ou émargement -> Badge: '✍️ 1/2 Signé Présidente')"]
    I --> J["7. Transmission & Déblocage Association\n(Badge: '✍️ Convention à signer' avec aperçu scan Présidente)"]
    J --> K["8. Signature Électronique Simple Asso (SES — Art. 1367 C. civ.)\n(OTP HMAC + empreinte document_hash/seal_hash -> '🟢 2/2 Validé & Exécutoire')"]
    K --> L["9. Exécution & Déblocage Automatique :\n- Convention classée dans 'Mes Conventions Actives'\n- Déverrouillage de l'onglet 'Réserver Minibus' si convention Minibus validée 2/2"]
```

---

## 4. Matrice des Rôles & Gestion Multi-Comptes (RBAC)

L'affectation des droits s'effectue par adresse e-mail via Supabase Auth et la table `public.profiles` (sans limite de comptes par service) :

| Compte E-mail / Profil | Rôle (`role`) | Code Pôle (`pole_code`) | Périmètre & Droits |
| :--- | :--- | :--- | :--- |
| `controle@ccmvr.fr` & `admin@ccmvr.fr` | `admin` | `CDG` | **Supervision Totale 360° :** 1re validation obligatoire des dossiers/avenants $\ge 23\,000\text{ €}$ (cumul annuel), registre filtrable (dont Minibus), administration des rôles et habilitations express, verrouillage des socles juridiques, synchro Desktop tous pôles. |
| `sport@ccmvr.fr` | `pole_metier` | `SPORT` | Instruction clubs sportifs, barème Sport, Annexe 1 Sport, transmission manuelle des conventions signées, création de nouveaux dispositifs, synchro Pôle Sport. |
| `culture@ccmvr.fr` | `pole_metier` | `CULTURE` | Instruction associations culturelles, écoles de musique, harmonies, Annexe 1 Culture, synchro Pôle Culture. |
| `tourisme@ccmvr.fr` | `pole_metier` | `TOURISME` | Instruction offices de tourisme et patrimoine, Annexe 1 Tourisme, synchro Pôle Tourisme. |
| `enfance@ccmvr.fr` | `pole_metier` | `ENFANCE` | Instruction petite enfance, crèches, centres de loisirs, AJC / Familles Rurales, synchro Pôle Enfance. |
| `economie@ccmvr.fr` | `pole_metier` | `ECONOMIE` | Instruction unions commerciales, artisanat, tiers-lieux, synchro Pôle Économie. |
| `accueil@ccmvr.fr` | `pole_accueil` | `ACCUEIL` | Gestion du calendrier minibus, états des lieux contradictoires (départ/retour) et valorisation kilométrique. |
| `batiments@ccmvr.fr` | `pole_batiments` | `BATIMENTS` | Pointage des heures d'agents techniques, valorisation des salles/locaux, gestion équipe & tarif technique. |
| `<identifiant>@tech.ccmvr.local` (ex. `j.andre@tech.ccmvr.local`) | `service_technique` | `TECHNIQUE` | Chef des Services Techniques : agenda partagé, création/réinitialisation codes agents, pilotage interventions (géré via `manage-tech-agent`). |
| `<identifiant>@tech.ccmvr.local` | `agent_technique` | `TECHNIQUE` | Agent technique terrain (PWA mobile, connexion identifiant + code ≥ 6 car. via `manage-tech-agent`, file hors-ligne). |
| `elus@ccmvr.fr` | `elu` | `null` | **Consultation Commission & Conseil (100 % Lecture Seule) :** synthèse multi-pôles (`elu_synthese`), tableau & graphiques Commission Enfance 2027 (`commission-view.js`), zéro droit d'écriture/suppression/réouverture (RLS + UI). |
| Comptes associations externes | `association` | `null` | Extranet isolé (`v_dossiers_association`) : fiche légale certifiée, multi-signataires, demande standard ou module analytique Enfance 2027 (`asso_enfance_2027`), conventions actives 2/2, accès minibus conditionné. |

---

## 5. Synthèse des Fonctionnalités Clés en Production

1. **Inscription Associative par SIRET Unique & Données Certifiées :**
   - Saisie du seul numéro SIRET/SIREN $\rightarrow$ récupération automatique via l'API Recherche d'Entreprises (INSEE / RNA). Verrouillage strict en lecture seule (`readonly` 🔒).
2. **Gestion Multi-Signataires Résiliente :**
   - Déclaration de plusieurs personnes habilitées à signer (Président, Trésorier, Secrétaire, mandataire d'AG).
   - Préservation garantie lors des sauvegardes de profil et sélection nominative pour le CER et l'émargement de convention.
3. **Budget Simplifié (< 23 000 €) à Charges Unifiées :**
   - Remplacement de la scission artificielle charges directes / autres charges par un champ unique *« Total Dépenses / Charges Prévisionnelles (€) »*, conservant le calcul d'équilibre automatique avec les recettes prévisionnelles.
4. **Budget PCG Asso ($\ge$ 23 000 €) avec Calcul et Solde en Direct :**
   - Prise en compte dynamique des 16 comptes PCG avec totalisation continue des Charges (Classe 6) et Produits (Classe 7) et bandeau réactif d'équilibre.
5. **Concours en Nature Exclusif & Dispense Budgétaire :**
   - Sélection mutuellement exclusive par boutons radio (Minibus, Salles, Matériel, Personnel).
   - Masquage des tableaux financiers à l'Étape 2 : information claire que la valorisation financière est opérée en coût complet par la Régie CCMVR.
6. **Invisibilité Stricte du Module Minibus pour les Associations Non Habilitées :**
   - L'onglet *« Réserver Minibus & Aides en Nature »* est totalement invisible tant qu'une convention de concours en nature Minibus n'est pas validée et signée 2/2 (aucun cadenas ni élément grisé).
7. **Scission du Suivi des Conventions Côté Association :**
   - Séparation franche entre *Mes Conventions Actives & Signées (2/2 Exécutoires)* en tête de page et *Demandes en Cours d'Instruction & Signatures en Attente*.
8. **Visibilité et Traçabilité Complète des Signatures (0/2, 1/2, 2/2) :**
   - Badges explicites dans les listes et le registre CDG/Pôles (`🟢 2/2 Validé & Exécutoire`, `✍️ 1/2 Signé Asso`, `✍️ 1/2 Signé Présidente`, `⏳ 0/2 En attente de signature`).
   - Bloc d'horodatage et noms des signataires dans le détail du dossier.
9. **Filtre Dédié Minibus dans le Registre Général :**
   - Bouton de filtrage rapide *« 🚐 Minibus & Nature »* permettant un accès instantané aux conventions de mise à disposition.
10. **Cockpit CDG d'Administration des Droits & Habilitations Express :**
    - Gestion en un clic des rôles et des habilitations ciblées (Saisie directe Minibus, Tarifs millésimés, Visas réglementaires).
11. **Organigramme Décisionnel Visuel Minimaliste (Mémo FAQ) :**
    - Schéma synthétique fléché du circuit de traitement (seuil 23 k€, commissions, votes, double signature) avec bascule instantanée vers la FAQ textuelle.
12. **Module d'État des Lieux Contradictoire Dématérialisé (100% Textuel) :**
    - Relevé départ/retour, contrôle de la caution, calcul kilométrique et valorisation financière sans aucune photo smartphone stockée.
13. **Extraction Chirurgicale de Signature (`pdf-lib`) :**
    - Remplacement de la dernière page scannée tout en conservant la netteté vectorielle des articles et en réduisant le stockage par 15.
14. **Système Complet d'Avenants Numérotés (`#HEX-AV1`) :**
    - Articles librement éditables et déclenchement automatique du visa CdG si franchissement du cumul annuel de 23 000 €.
15. **Configurateur de Grille Sport Dynamique :**
    - Grille officielle en 7 volets avec mode hybride Points / % direct / Forfaits €, 100% paramétrable depuis l'interface agent.
16. **Moteur d'Archivage & Synchronisation Locale Desktop (`desktop/sync_engine.py`) :**
    - Moteur Python anti-conflits (`.ccmvr-sync.lock`, manifeste SHA-256) téléchargeant les PDF signés et justificatifs sur disque et gérant la purge distante sécurisée des dossiers clôturés.
17. **Durcissement Sécurité Production Publique (v5.0) :**
    - Suppression des caches de démo, mots de passe codés en dur et du module provisoire ; Auth Supabase intégrale (`resetPasswordForEmail`, double Admin `controle@ccmvr.fr` & `admin@ccmvr.fr`), Edge Function `manage-tech-agent`, RLS strict + vue `v_dossiers_association`, bucket Storage privé avec relais & purge SHA-256 Desktop, modale Mentions légales/RGPD (`contact@marchesduvelayrochebaron.fr`) et dossier de passation Word (`DOSSIER_PASSATION_ET_EXPLOITATION_PORTAIL_CCMVR.docx`).
18. **Unification Enfance-Jeunesse 2027, Rôle Élus, Durcissement v6.0.2 & Découpage Modulaire v6.0.3 :**
    - Intégration des 8 tables `demandesub2027_*` et du bucket `demandesub2027_docs` dans le Supabase du Portail (`fnudhgwtgqznstnmzdfp`) avec liaison directe `structure_id` et `portail_dossier_id`.
    - Embarquement transparent de `modules/enfance/` par iframe + `postMessage` (`CCMVR_ENFANCE_READY` / `CCMVR_INIT_CONTEXT` / `CCMVR_ENFANCE_SUBMITTED` / `CCMVR_ENFANCE_PROPOSITION_APPLIED`) sans alourdir `app-asso.js`.
    - Verrou optimiste anti-écrasement (`updated_at` avec tolérance 2 s) pour les structures multi-interlocuteurs partageant un même SIREN.
    - Pont atomique `demandesub2027_sync_to_portail_dossier()` créant/mettant à jour `dossiers_subventions` et `budgets_exercices` dès la soumission, et report en 1 clic des montants simulés vers `montant_propose_pole`.
    - Compte `elus@ccmvr.fr` (`role = 'elu'`) en lecture seule stricte via vues filtrées `v_demandesub2027_*_elu` (sans jeton ni secret).
    - Import unifié 2026 + pré-création des comptes Associations et Élus via `scripts/import_unifie_enfance_2027.py`.
    - Durcissement sécurité v6.0.2–v6.0.3 : OTP serveur HMAC/SHA-256 (`ccmvr_otps`), justificatifs migrés en table `justificatifs_dossiers` & Storage privé, triggers RBAC stricts (`sql/05_hardening_v6_0_2.sql`), regroupement SQL dans `sql/`, et scission de `store.js`, `app-asso.js` et `app-pole.js` en sous-modules ciblés (`store-tech.js`, `app-asso-demande.js`, `app-pole-config.js`).
19. **Consolidation Audit, Conformité Légale & Anti-Régression (v6.2.0) :**
    - **Correctifs front/back-office & Enfance :** correction `const esc`, alignement seuils **23 000 €** CPO / **153 000 €** CAC (`Art. L. 612-4 C. com.`), références `L. 2313-1 & L. 5211-36 CGCT`, compte M57 `65748`, clauses d'exclusion de tacite reconduction (Minibus/Locaux/Personnel), mention SES honnête (`Art. 1367 C. civ.`) + empreinte `document_hash`, retours `RETOUR_CDG_POLE`, protection anti-dirty formulaires/modales, ergonomie tactile Agents Tech et ratios CAF/PAJE Enfance 2027.
    - **RGPD & Mentions légales complètes (`openLegalRgpdModal`) :** responsable de traitement, DPO, transferts GitHub Pages (CCT) + hébergement Supabase UE, durées de conservation (10 ans + Code du patrimoine), droit d'opposition/effacement Art. 17.3.b et réclamation CNIL.
    - **Durcissement SQL & Edge (`07_audit_hardening_v6_2_0.sql` + `08_cleanup_and_hardening.sql` + Edge Functions) :** colonne `metadata JSONB` dédiée, RPC `ccmvr_asso_update_dossier`, vues Élus isolées (`v_dossiers_elu`, `v_structures_elu`), verrouillage `VALIDE`, suppression des 20 tables obsolètes/prototypes et des règles Storage publiques résiduelles, révocation `anon` complète, indexation FK/RLS `(select auth.uid())`, anti-IDOR `proxy-api-entreprise`, anti-TOCTOU & anti-takeover OTP dans `send-email`, protection Principal dans `app-asso-parametres.js`.
    - **Suite anti-régression durable & déploiement automatisé :** `scripts/verify_unification.py --browser` (lexer JS complet, redéclarations, collisions `Object.assign`, cohérence `.md`, SQL 00→12, synchronisation `sw.js` et 23 tests dans V8 headless Edge/Chrome), hook Git `.githooks/pre-push` et pilotage direct Supabase MCP + GitHub par l'IA (`AGENTS.md`).
20. **Découpage Modulaire du Store (`v6.3.0` — 11 décembre 2026) :**
    - Scission de `js/store.js` (3 141 lignes → 1 099 lignes) en 4 modules ciblés via le patron `Object.assign(window.CCMVR.Store || {}, ...)` : `js/store.js` (Auth, session, cache, hydratation Supabase, personas, badges), `js/store-dossiers.js` (structures, dossiers, workflow, cumul 23 k€, suppressions en cascade), `js/store-conventions.js` (conventions, avenants, visas, signatures SES, socles & annexes), `js/store-config-files.js` (critères/grilles pôles, pièces justificatives & Storage privé), en complément de `js/store-tech.js`.
    - Synchronisation de `index.html`, `tests/smoke_and_unit_tests.html`, `sw.js` (`ccmvr-portal-v6-3-0`) et `scripts/verify_unification.py`.
21. **Module Sport 2027 & Correctif Aperçu Le Compte Asso (`v6.4.0` — 11 décembre 2026) :**
    - Création du module autonome `modules/sport/` (5 onglets guidés, grille 7 volets fidèle à 2025–2026 + options « Nouveau mandat » activables, simulateur valeur du point / enveloppe cible, export Excel Commission, pont atomique `sport2027_submit_my_dossier_auth` → `dossiers_subventions` + `sport2027_apply_proposition_to_portail`).
    - Migration `sql/10_module_sport_2027.sql` appliquée sur Supabase + import des 6 clubs pilotes 2026 via `scripts/import_sport_2026.py`.
    - Suppression de la fiche synthétique « réplique » dans `openDocumentPreviewModal` au profit des liens directs vers **Le Compte Asso** et **Annuaire des Entreprises**.
22. **Consolidation Pré-Test (`v6.4.2` — 11 décembre 2026) :**
    - **Ergonomie Admin & Parcours Associatif :** regroupement du menu latéral Admin en 4 rubriques, écran d'aiguillage unique « Déposer une Demande » côté Association (Sport 2027, Enfance 2027, Concours en Nature, Autres Demandes) et bannière de réorientation Sport 2027.
    - **Finition Module Sport 2027 & Passerelles :** focus clavier préservé dans le simulateur, modale Détail complète (7 volets, budget, pièces signées), suppression des `window.prompt()`, contrôle pièces requises + permission `edit_dossiers`/`submit_dossiers`, relayage JWT/déconnexion + `_sportDirty`, passerelles dans `modals-dossier.js` & `app-elu.js`, fallback `sw.js` et consolidation RLS `sql/12_sport_rls_consolidation_v6_4_2.sql`.
    - **CI étendue :** `scripts/verify_unification.py` couvre désormais `modules/sport/` (HTML, ES6, délimiteurs, secrets) et `sql/09→13`.
23. **Correctifs Retours Terrain (`v6.4.3` — 11 décembre 2026) :**
    - **Uploads, Checklist 10 Pièces & Retour Incomplet (`sql/13`) :** fonction `demandesub2027_asso_can_upload_2027()` pour débloquer l'upload RIB/Plaquette Enfance, persistance Supabase des 10 pièces Le Compte Asso dans `justificatifs_dossiers` (`dossier_id IS NULL`) visibles par les Pôles/CdG, filtre par défaut sur `Tous (10)`, et support du mode Supervision Admin dans `ccmvr_asso_update_dossier`.
    - **Enfance 2027 & Sport 2027 :** hub « Déposer une demande » épuré, zone « Remarques » agrandie, résultat hors compte 86, coloration des évolutions %, clé de répartition % recettes, sous-totaux 70–73/74 par service, autosave Sport sans écrasement de référence (`flushSave`), suppression des 4 pièces Compte Asso en doublon dans Sport, scroll top & confirmation inline, et calcul réel des barèmes Enfance 2027 / Sport 2027 dans `modals-dossier.js`.
24. **Durcissement Pré-Lancement Public (`v6.4.4` — 21 décembre 2026) :**
    - **Sécurité BDD & RLS (`sql/14_prelaunch_hardening_v6_4_4.sql`) :** `sport2027_submit_my_dossier_auth` exige `submit_dossiers` et bloque la re-soumission sur statut `soumis`/`valide`, `sport_documents_2027` verrouille l'écriture association après soumission, `v_sport_dossiers_2027_elu` restreinte à `SELECT` pour `authenticated`, `v_dossiers_association` filtre `notes`/`notes_internes` dans `metadata`, purge des catégories de test résiduelles dans `_SYS_GRILLES_SPORT`, et renseignement de `nom_complet` sur `enfance@ccmvr.fr`.
    - **Edge Function `send-email` & Config :** rattachement automatique de `sport_dossiers_2027.structure_id` dès l'inscription (`complete_signup_with_otp`), URL de repli alignée sur `https://ccmvr.github.io/Portail-association/`, exercice dynamique dans `notifyDossierVotedCouncil`, e-mail support générique dans `modules/enfance/js/config.js`, et ajout de `scripts/import_sport_2026.py` dans `.githooks/pre-push`.
25. **Retours Terrain Complets Pré-Lancement (`v6.5.0` — 21 décembre 2026) :**
    - **Portail Principal (`app-core.js`, `app-asso.js`, `app-pole.js`, `modals-dossier.js`, `doc-generator.js`) :** verrou anti-double appel API Gouv + champ RNA éditable si absent, purge `_assoApiSyncedSirens` à la déconnexion, checklist association 100 % renvoi *Le Compte Asso* (`external-link`), ouverture de `VALIDE_COMMISSION` et `VOTE_CONSEIL` aux Pôles Métiers (en plus du CdG), et Annexe 1 Convention Sport alimentée depuis `metadata` sans lignes techniques `_SYS_*`.
    - **Module Enfance 2027 (`modules/enfance/`) & SQL (`sql/15_v6_5_0_field_fixes.sql`) :** bornage `v_jours_treso` anti-overflow (`demandesub2027_sync_to_portail_dossier`), colonne `details_2025` (gris) → `Réalisé 2026` → `Prévisionnel 2027` (avec bouton de copie 2026→2027), chronologie `2024 → 2025 → 2026 → 2027` en Charges/Recettes, sous-onglets orange `.is-todo`, commentaires indépendants par sous-onglet, calcul par addition automatique unifié (Global & Services), estimation CCMVR 2027 modifiable en Déclaration, et upload automatique dès sélection du fichier.
26. **Correctifs Desktop, Impression & Classement Justificatifs (`v6.5.1` — 21 décembre 2026) :**
    - **Portail & Impression (`app-core.js`, `doc-generator.js`, `app-regie.js`) :** bouton « Actualiser » (↻) dans la barre d'en-tête pour recharger Supabase sans déconnexion, impression de conventions/attestations/fiches minibus via `<iframe>` cachée (`printHtmlViaIframe`, éliminant la popup `about:` et la page blanche sous WebView2), masquage de l'onglet `Dossier Automatique (Sync)` hors Desktop, et retrait de l'onglet `Équipements & Sites CCMVR` des vues Pôles Métiers (seul l'Agenda Services Techniques est conservé).
    - **Synchro Desktop & Justificatifs (`desktop/sync_engine.py`, `desktop/ccmvr_desktop.py`, `desktop/ccmvr_icon.ico`, ponts & modules) :** icône CCMVR compilée dans `CCMVR_Portail_Desktop.exe`, routage des pièces `sport_documents_2027` et `justificatifs_dossiers` dans `<Année>/<PÔLE>/<Association>_<HEX>/Justificatifs/<TYPE>_<UID>_<fichier>`, auto-reclassement des anciens fichiers `Justificatifs_Storage/`, index `storage_path_map` dans `.ccmvr-sync-manifest.json`, ouverture locale prioritaire via `open_local_storage_file` (avec repli Supabase), et garde-fou ne purgeant du cloud que les dossiers clôturés (`VOTE_CONSEIL`, `REJETE`, `REFUSE`, `ARCHIVE`) et conventions signées (`VALIDE`).
27. **Audit, Consolidation SQL & Découpage Modulaire (`v6.6.1` — 24 décembre 2026) :**
    - **Base de données (`sql/17_v6_6_1_cleanup_and_indexes.sql`) :** indexation FK `demandes_avances(dossier_id)` et séparation des policies RLS `INSERT`/`UPDATE`/`DELETE` sur `avances_campagnes_config` et `demandes_avances` (0 doublon permissif `SELECT`).
    - **Nettoyage & Découpage Modulaire :** masquage de l'ancien configurateur `pole_criteres` pour le Pôle `SPORT`, suppression du code mort `runWebDirectorySync()`, suppression de `#app-subnav` et des reliquats `localStorage` base64/DJEPVA, tri des scripts obsolètes, découpage de `app-core.js` → `app-auth.js`, `app-cdg.js` → `app-cdg-admin.js`, `app-technique.js` → `app-technique-admin.js`, ajout des tests V8 #23–25 et recompilation Desktop.
28. **Sécurisation RPC Internes & Nettoyage Final (`v6.6.2` — 24 décembre 2026) :**
    - **Base de données (`sql/18_v6_6_2_security_and_cleanup.sql`) :** révocation de `EXECUTE` (`PUBLIC`, `anon`, `authenticated`) sur les helpers internes `demandesub2027_save_dossier_internal` et `demandesub2027_sync_to_portail_dossier` recréés en `v6.5.0`.
    - **Nettoyage JS :** suppression des méthodes mortes `printDocumentAttestation` (`modals-annuaire.js`) et `toggleActionIsGlobal` (`app-asso-demande.js`), et remplacement du dernier `prompt()` natif dans `copyAgentCredentials` (`app-technique-admin.js`).
29. **Nettoyage Reliquats JS/Enfance & Durcissement SQL (`v6.6.3` — 24 décembre 2026) :**
    - **Base de données (`sql/19_v6_6_3_cleanup_and_hardening.sql`) :** révocation de `EXECUTE` (`PUBLIC`, `anon`, `authenticated`) sur `demandesub2027_register_new_asso`, suppression de l'index obsolète `demandesub2027_idx_asso_token`, et documentation de la conservation intentionnelle des 6 vues `SECURITY DEFINER` (`v_structures_directory`, `v_structures_elu`, `v_dossiers_elu`, `v_demandesub2027_associations_elu`, `v_demandesub2027_dossiers_elu`, `v_dossiers_association`) comme barrières de masquage de colonnes sensibles (`iban`/`bic`, `notes_internes_*`, `access_token`/`code_acces`).
    - **Nettoyage JS & Enfance 2027 :** suppression des méthodes mortes de l'ancien vérificateur provisoire (`searchAssociationsForChecker`, `fetchLiveAssociationForChecker`) et du cache statique `API_ENTREPRISE_DJEPVA_CACHE` dans `js/finance-engine.js`, et suppression complète du mode autonome par jeton/code dans `modules/enfance/` (`supabase-client.js`, `state.js`, `main.js`, `tabs/cerfa-flow.js`, `tabs/declaration.js`, `index.html`).
    - **Hygiène & Docs :** ajout de `Module sport/` dans `.gitignore`, incrément `sw.js` (`v6-6-3`), et réalignement documentaire (`README.md`, `cahier_des_charges.md`, `ARCHITECTURE_TECHNIQUE_ET_ETAT_DU_PROJET.md`, `AGENTS.md`).
