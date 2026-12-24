# Plateforme Intercommunale des Subventions, Conventions & Aides en Nature (CCMVR)

Ce répertoire contient l'application web complète de gestion transversale des subventions, conventions d'objectifs et de moyens, avenants et concours en nature de la **Communauté de Communes Marches du Velay Rochebaron (CCMVR)** (Haute-Loire - 43).

*Dernière mise à jour : 24 décembre 2026 (v6.6.3 — Nettoyage reliquats JS/Enfance, révocation RPC `sql/19_v6_6_3_cleanup_and_hardening.sql` & sync documentation)*

---

## 🎯 Objectifs Métier & Fonctionnalités Clés

Automatiser, sécuriser juridiquement et décloisonner l'ensemble du cycle de vie des partenariats associatifs :

1. **Extranet Associations (Inscription SIRET Certifiée & Multi-Signataires Résilients) :**
   * **Création de compte par saisie unique du SIRET / SIREN** : récupération automatique via l'API Recherche d'Entreprises (INSEE / RNA) et **verrouillage en lecture seule certifiée (🔒)** de la dénomination officielle, du RNA et de l'adresse du siège (avec renvoi vers *Le Compte Asso / Service-Public.fr* en cas de changement statutaire).
   * **Gestion multi-signataires avec persistance absolue** : déclaration de plusieurs personnes habilitées à signer (Président, Trésorier, Secrétaire, mandataire d'AG) avec choix du signataire par défaut, préservation intégrale lors des mises à jour de profil et sélection nominative pour le CER et l'émargement de convention.
   * **Sauvegarde en Brouillon (`BROUILLON`)** : possibilité d'enregistrer une demande à chaque étape sans qu'elle ne soit transmise aux instructeurs, et reprise ultérieure en un clic. Bouton d'envoi définitif : `🚀 Valider et transmettre définitivement au service instructeur`.
   * **Budget Simplifié (< 23 000 €) Unifié** : saisie en un champ unique *« Total Dépenses / Charges Prévisionnelles (€) »* sans distinction artificielle des charges, avec équilibrage dynamique face aux recettes détaillées.
   * **Budget PCG Asso ($\ge$ 23 000 €) avec Solde en Direct** : calcul automatique des totaux de Charges (Classe 6) et Produits (Classe 7) et affichage d'un bandeau interactif de contrôle d'équilibre en temps réel.
   * **Concours en Nature Exclusif & Dispense Budgétaire** : sélection d'une seule catégorie en nature à la fois (Minibus 9 places, Gymnase/Salle, Matériel événementiel, Personnel Régie), dispense totale de saisie financière pour l'association et valorisation effectuée en coût complet par la Régie CCMVR.
   * **Réservation Minibus Conditionnée & Invisibilité Stricte** : l'onglet de réservation de minibus est **strictement invisible** dans le menu latéral tant que l'association ne dispose pas d'une convention de concours en nature signée des deux parties (2/2) et exécutoire.
   * **Scission du Suivi des Conventions** : séparation nette entre *Mes Conventions Actives & Signées (2/2 Exécutoires)* en tête de page et *Demandes en Cours d'Instruction & Signatures en Attente*.
   * **Gestion Multi-Comptes Associatifs (`js/app-asso-parametres.js`)** : distinction Compte Principal et Comptes Secondaires à permissions granulaires sur un même SIREN, pré-autorisations et demandes d'accès validées par le Principal (impossible pour le dernier Principal actif de se désactiver sans successeur actif).
   * Validation d'inscription et signature électronique simple (SES — Art. 1367 C. civ. & Règlement eIDAS, avec empreinte `document_hash` + `seal_hash` SHA-256) par code OTP e-mail, avec réinitialisation de mot de passe sécurisée et respect du seuil CAC de **153 000 €** (`Art. L. 612-4 C. com.`).

2. **Contrôle de Gestion / Direction Générale (Supervision Admin 360°) :**
   * **1re validation obligatoire dès 23 000 € de cumul annuel** sur l'exercice civil (`VISE_CDG`), avant la 2e validation par le Pôle Métier (les compteurs annuels étant remis à zéro l'année suivante).
   * Vue transversale 360°, contrôle des ratios financiers légaux (FRNG, trésorerie nette, dépendance aux fonds publics).
   * **Registre Général & Filtre Minibus** : consultation consolidée de l'ensemble des actes avec bouton d'accès rapide dédié *« 🚐 Minibus & Nature »*.
   * **Suivi de la Progression des Signatures** : badges visuels explicites (`🟢 2/2 Validé & Exécutoire`, `✍️ 1/2 Signé Asso`, `✍️ 1/2 Signé Présidente`, `⏳ 0/2 En attente de signature`) et horodatage nominatif dans le détail du dossier.
   * Droit de rectification exceptionnelle des fiches associations (`✏️ Modifier`) dans l'annuaire.
   * Gestion des socles juridiques (12 articles verrouillés), visa des conventions Hors Cadre et des avenants portant le cumul annuel $\ge$ 23 000 €, et suppression en cascade intégrale (Supabase + `localStorage`).
   * Cockpit d'administration des habilitations express (Saisie directe Minibus, Tarifs millésimés, Visas réglementaires).

3. **5 Pôles Métiers Instructeurs (Sport, Culture, Tourisme, Enfance-Solidarité, Économie) :**
   * **Étanchéité et Confidentialité Stricte des Arbitrages** : séparation absolue entre la 🔒 *Note interne Collectivité* (strictement invisible pour l'association) et l'encart public 💬 *Communication Asso*.
   * **Masquage du montant proposé en cas de diminution** : si le pôle propose un montant inférieur au montant demandé, l'association continue de voir sa demande initiale pour éviter tout conflit préalable ; le nouveau montant n'est révélé qu'après le vote officiel du Conseil Communautaire (`VOTE_CONSEIL`).
   * Barème de scoring par curseurs visuels, personnalisation de l'Annexe 1 métier, contrôle post-Conseil Communautaire et bouton d'envoi manuel **`[📨 Envoyer / Transmettre à l'Association]`**.
   * Création d'**Avenants numérotés (`#HEX-AV1`)** sur toute convention validée, avec articles librement éditables.
   * Bouton actif de création de nouveaux programmes / dispositifs thématiques dans chaque pôle.

4. **Cycle de Vie des Conventions, Scan Présidente & Découpe Chirurgicale (`pdf-lib`) :**
   * **Statuts rigoureux** : affichage de `⏳ Convention en cours d'édition` lors de la rédaction par le pôle, puis `✍️ Convention à signer` après transmission ou visa Présidente, et enfin `✓ Convention Signée` uniquement après validation par l'association.
   * **Aperçu visuel de la feuille de signature scannée** : insertion directe de la dernière page scannée signée par Madame la Présidente (iframe PDF ou image haute définition) au sein de la prévisualisation de l'acte officiel.
   * Saut de page automatique avant la dernière page de signatures (munie du cartouche de sécurité rappelant le code `#HEX`, le titre, l'association, le SIREN et l'année).
   * Lors de l'import d'un scan PDF, `pdf-lib.min.js` extrait dynamiquement la seule dernière page signée pour remplacer la page de clôture tout en conservant les pages précédentes en qualité vectorielle nette (~90 % d'économie de stockage).

5. **Services Supports & Concours en Nature (Service Accueil Minibus & Pôle Bâtiments) :**
   * Calendrier et valorisation kilométrique de la flotte de Minibus communautaires, pointage des heures d'agents techniques et des mises à disposition de locaux, avec génération de l'Attestation Annuelle (art. L. 2313-1 CGCT).
   * Module d'état des lieux contradictoire dématérialisé (100% textuel, zéro photo téléphone) départ et retour.

6. **Grilles d'Évaluation Métier & Barème Sport 100% Modifiables :**
   * Grille officielle du Pôle Sport intégrée en 7 Volets (Licences, Formation/BE, Initiatives handicap, Labels écoles & sélections, Citoyenneté, Manifestations, Mixité Loi 2014).
   * Mode Hybride : Points votés (ex: 5,25 € / pt) + prises en charge directes en % (ex. 25 % initiateurs, 20 % matériel handicap) + forfaits directs en € (BE salariés).
   * Configurateur visuel complet dans l'interface Pôle : modification en direct des critères (✏️), suppression (🗑️), création de nouveaux critères (➕) et de nouveaux volets, gestion des plafonds et planchers d'éligibilité, et bascule libre entre mode Points et mode Euros directs (€).

7. **Notifications E-mail Transactionnelles Certifiées (DKIM / DMARC) :**
   * Passerelle serveur-à-serveur Supabase Edge Function `send-email` $\rightarrow$ Relais API Brevo v3.
   * Authentification complète par signature cryptographique DKIM 2048 bits (`brevo1._domainkey`), DMARC et SPF éliminant les réécritures d'adresses et les blocages anti-spam.

8. **Synchronisation Cloud Supabase des Socles Juridiques & Tronc Commun :**
   * Tout ajout, suppression ou modification d'articles du Tronc Commun et des conventions socles par le Contrôle de Gestion est immédiatement répercuté et synchronisé dans la base de données Supabase.

9. **Mémo Opérationnel sous forme d'Organigramme Visuel & Schéma de Décision Minimaliste :**
   * Schéma décisionnel pas-à-pas interactif : aiguillage du seuil légal de 23 000 € (Circuit Allégé Pôle Métier vs Circuit Renforcé Visa CdG préalable), passage en commission, vote du conseil, signatures et exécution. Bascule libre vers la FAQ détaillée.

10. **Synchronisation Desktop Locale Anti-Conflits (`desktop/sync_engine.py`) :**
    * Moteur Python Windows synchronisant automatiquement les dossiers, conventions PDF signées, justificatifs et fiches récapitulatives sur disque local/réseau, avec verrou partagé et purge cloud optionnelle SHA-256.

11. **Durcissement Sécurité & Production Publique (v5.0) :**
    * **Authentification 100 % Supabase Auth** (zéro mot de passe en dur côté client, zéro tiroir de démonstration) ; réinitialisation via `resetPasswordForEmail` officiel Supabase ; gestion des Agents Techniques sans e-mail via l'Edge Function `manage-tech-agent` (`<identifiant>@tech.ccmvr.local`, zéro code en clair en BDD).
    * **RLS strict & étanchéité** (`sql/02_production_hardening.sql`) : accès `anon` bloqué, Pôles Métiers strictement cloisonnés à leur `pole_code`, vue sécurisée `v_dossiers_association` masquant les notes internes et les propositions en baisse avant `VOTE_CONSEIL`.
    * **Stockage privé & Relais Cloud économe** : bucket `justificatifs-subventions` privé (URLs signées temporaires) + purge automatique côté Desktop Windows après vérification d'intégrité SHA-256 sur disque.
    * **Conformité & Exploitation** : modale Mentions légales & RGPD (`contact@marchesduvelayrochebaron.fr`) et dossier de passation Word (`DOSSIER_PASSATION_ET_EXPLOITATION_PORTAIL_CCMVR.docx`, exclu de Git).

12. **Module Services Techniques Mobile (PWA Installable, Hors-Ligne & Agenda Partagé) :**
    * **Application installable (PWA)** sur Android & iPhone (`manifest.webmanifest`, `sw.js`, session persistante « Rester connecté »).
    * **Saisie terrain rapide** : Structure & Commune (14 communes CCMVR + équipements ajoutables par Pôles/CDG), Date, Arrivée/Départ, Détail, Achat matériel (€ + détail), Agent(s) présents (1 seule déclaration pour toute l'équipe).
    * **Mode hors-ligne résilient** : file d'attente `localStorage` auto-synchronisée dès le retour réseau.
    * **Agenda partagé bidirectionnel** : les Pôles/CDG/Chef planifient en *Prévisionnel*, l'Agent transforme en 1 clic en *Réalisé*.
    * **Migration SQL :** déployée via Supabase MCP (`sql/00` → `sql/13_fixes_uploads_checklist_and_incomplete_v6_4_3.sql`).

13. **Dossier Automatique Anti-Conflits & Logiciel Desktop Windows (`desktop/`) :**
    * Synchronisation descendante vers un dossier local ou réseau (`Année / Pôle / Association` par défaut, ou `Pôle / Année / Association` en 1 clic).
    * Verrou atomique `.ccmvr-sync.lock`, écriture atomique SHA-256 et manifeste `.ccmvr-sync-manifest.json` préservant intégralement les fichiers personnels ajoutés manuellement.
    * Encapsulation Windows légère avec icône CCMVR (`desktop/ccmvr_desktop.py` + `desktop/ccmvr_icon.ico` + `desktop/build_exe.ps1`), ouverture locale prioritaire des PDF synchronisés (`storage_path_map`), reclassement automatique des pièces Sport par association et garde-fou de purge cloud limité aux dossiers clôturés. L'onglet « Dossier Automatique (Sync) » est réservé à l'application Desktop.

14. **Unification Enfance-Jeunesse 2027, Vue Élus/Commission & Allègement Modulaire (v6.0) :**
    * **Module analytique embarqué (`modules/enfance/`) :** dossier unique multi-services par SIREN, historique `2024–2025` pré-rempli, bilan Actif/Passif, calculateurs horaires/Ados/CAF, pièces allégées (RIB + plaquette optionnelle + CERFA hors CAF) et verrou optimiste anti-écrasement (`updated_at`).
    * **Pont atomique vers le conventionnement :** soumission synchronisée automatiquement vers `dossiers_subventions` (`ENFANCE`) et `budgets_exercices`, avec report en 1 clic des simulations Référentiel 2027 vers `montant_propose_pole`.
    * **Rôle Élus / Commission (`elus@ccmvr.fr`) :** consultation 100 % lecture seule multi-pôles et vue Commission Enfance 2027 avec comparatif graphique SVG.
    * **Allègement & modularisation :** extraction de `js/store-tech.js`, `js/app-asso-demande.js`, `js/app-asso-suivi.js`, `js/app-pole-config.js`, pont `js/app-enfance-bridge.js` et vue Élus `js/app-elu.js`.

15. **Module Sport 2027 & Parcours Associatif Unifié (v6.4.0 – v6.4.2) :**
    * **Module autonome embarqué (`modules/sport/`) :** grille officielle en 7 volets + options « Nouveau mandat », simulateur valeur du point / enveloppe cible, export Excel Commission, dépôt/visualisation de pièces (`sport_documents_2027`) et pont atomique `app-sport-bridge.js` vers `dossiers_subventions`, `modals-dossier.js` et `app-elu.js`.
    * **Parcours de dépôt unifié :** écran d'aiguillage unique « Déposer une Demande » orientant clairement les associations vers Sport 2027, Enfance 2027, Concours en Nature ou Autres Demandes (Culture, Tourisme, Économie, CdG).

---

## 🏗️ Architecture Modulaire des Fichiers

```text
Portail-association/ (Racine du dépôt & de l'application web)
├── index.html                      # Point d'entrée SPA & PWA (manifest, service worker, mobile nav)
├── manifest.webmanifest            # Manifeste PWA pour installation smartphone Android / iOS
├── sw.js                           # Service Worker PWA (app shell + hors-ligne)
├── logo-collectivite.png           # Logo officiel de la CCMVR
├── cahier_des_charges.md           # Spécifications fonctionnelles, juridiques et techniques (v6.6.3)
├── ARCHITECTURE_TECHNIQUE_ET_ETAT_DU_PROJET.md # Architecture détaillée & Prompt Map pour Agent IA (v6.6.3)
├── README.md                       # Ce fichier de présentation
├── .gitignore                      # Exclusion Archives/, ANNEXES/, builds (.exe), scripts/.env, CSV & DOSSIER_PASSATION*.docx
├── sql/                            # Migrations SQL ordonnées chronologiquement (à exécuter 00 → 19)
│   ├── 00_schema_supabase.sql      # Schéma PostgreSQL 15+ initial (tables, CASCADE, RLS de base)
│   ├── 01_services_techniques.sql  # Migration Services Techniques (agents, équipements, interventions)
│   ├── 02_production_hardening.sql # Migration durcissement prod (RLS, vue v_dossiers_association, purge tests, bucket privé)
│   ├── 03_unification_enfance_2027.sql # Unification v6.0 (tables demandesub2027_*, rôle elu, pont atomique)
│   ├── 04_correctifs_v6_0_1.sql    # Correctifs v6.0.1 (vues associatives/réferentiels & index)
│   ├── 05_hardening_v6_0_2.sql     # Durcissement v6.0.2 (OTPs serveur, justificatifs DB, vues Elu sans token, triggers RLS, Storage privé)
│   ├── 06_multi_comptes_et_recettes_caf.sql # v6.1 : multi-comptes associatifs, pré-autorisations & recettes CAF détaillées
│   ├── 07_audit_hardening_v6_2_0.sql        # v6.2.0 : colonne metadata JSONB, RPC ccmvr_asso_update_dossier, verrouillage conventions VALIDE, RLS Élus & Storage durcis
│   ├── 08_cleanup_and_hardening.sql         # v6.2.1 : purge 20 tables obsolètes/prototypes, suppression policies Storage publiques, verrouillage anon & index FK
│   ├── 09_rename_structure_usage.sql        # v6.3.1 : RPC ccmvr_staff_rename_structure_usage (nom d'usage interne par instructeurs)
│   ├── 10_module_sport_2027.sql             # v6.4.0 : tables Sport 2027, vue Élus, simulateur & pont atomique Portail
│   ├── 11_sport_2027_hotfix.sql             # v6.4.1 : hotfix perm edit_dossiers, 5 SIREN pilotes & Storage RLS Sport
│   ├── 12_sport_rls_consolidation_v6_4_2.sql # v6.4.2 : consolidation RLS Sport & lecture pièces Élus
│   ├── 13_fixes_uploads_checklist_and_incomplete_v6_4_3.sql # v6.4.3 : uploads Enfance Storage RLS, synchro 10 pièces & retour INCOMPLET
│   ├── 14_prelaunch_hardening_v6_4_4.sql # v6.4.4 : verrou Sport 2027 post-soumission, droits vues & purge grille Sport
│   ├── 15_v6_5_0_field_fixes.sql        # v6.5.0 : details_2025, autres_70_73_saisi/74_saisi, fix overflow v_jours_treso
│   ├── 16_v6_6_0_sport_workflow_avances.sql # v6.6.0 : Sport 5,10 € + conversion aides, Commission/Conseil Pôle, avances 25 %
│   ├── 17_v6_6_1_cleanup_and_indexes.sql # v6.6.1 : index FK demandes_avances(dossier_id) & consolidation RLS avances
│   ├── 18_v6_6_2_security_and_cleanup.sql # v6.6.2 : révocation EXECUTE sur RPC internes Enfance 2027
│   └── 19_v6_6_3_cleanup_and_hardening.sql # v6.6.3 : révocation demandesub2027_register_new_asso & purge index token
├── assets/icons/                   # Icônes PWA 192x192 & 512x512
├── css/
│   └── styles.css                  # Styles métier, mobile terrain & impression A4
├── docs/
│   ├── charte_de_bonne_conduite.md          # Charte opposable aux associations et services instructeurs
│   └── modele_convention_cadre_ccmvr.md     # Tronc commun institutionnel verrouillé (12 articles juridiques)
├── modules/
│   ├── enfance/                    # Module Enfance-Jeunesse & Solidarités 2027 embarqué (ES6, Simulateur 2027, Commission SVG)
│   └── sport/                      # Module Sport 2027 embarqué (ES6, Grille 7 volets, Simulateur Commission & Export .xlsx)
├── tests/
│   └── smoke_and_unit_tests.html            # Suite anti-régression V8 (25 tests JS + modules ES6 Enfance/Sport + anti-XSS)
├── scripts/
│   ├── verify_unification.py                # Audit statique CI + option --browser (V8 Edge/Chrome headless)
│   ├── run_browser_checks.py                # Lanceur Python local exécutant tests/smoke_and_unit_tests.html dans V8 headless
│   ├── .env.example                         # Modèle configuration locale pour l'import unifié
│   ├── import_2026_legacy.py                # Helpers d'extraction 2026 indépendants (sans écriture dans ANNEXES/)
│   ├── import_unifie_enfance_2027.py        # Import 2026 (structures + demandesub2027_*) & pré-création comptes Auth/Élus/Assos
│   └── import_sport_2026.py                 # Import 2026 des 6 clubs pilotes Sport vers sport_dossiers_2027
├── desktop/                        # Logiciel Desktop Windows & moteur de synchro anti-conflits
│   ├── sync_engine.py              # Moteur Python (verrou .lock, manifeste SHA-256, ANNEE_POLE/POLE_ANNEE)
│   ├── ccmvr_desktop.py            # Application Windows WebView2 avec synchro auto en arrière-plan
│   ├── requirements.txt            # Dépendances Python (requests, pywebview, pyinstaller)
│   └── build_exe.ps1               # Script de compilation CCMVR_Portail_Desktop.exe
├── supabase/
│   └── functions/
│       ├── proxy-api-entreprise/index.ts    # Edge Function : relai API Entreprise & PDF binaires
│       ├── send-email/index.ts              # Edge Function : expédition e-mail transactionnel Brevo & OTP HMAC
│       └── manage-tech-agent/index.ts       # Edge Function : création/MAJ/réinitialisation code Agents Tech
├── Archives/                       # [Non suivi par Git] Présentations, anciens modèles PDF/Excel, audit & scripts dev
└── js/
    ├── pdf-lib.min.js              # Moteur PDF-Lib pour extraction chirurgicale de la dernière page scannée
    ├── config.js                   # Paramètres, clés publiques, 14 communes CCMVR, rôles, seuils, 12 articles
    ├── finance-engine.js           # Ratios financiers, barème, IBAN, API Gouv / INSEE
    ├── doc-generator.js            # Moteur HTML/A4 des conventions, avenants, feuille de clôture & export Word
    ├── store.js                    # Store réactif cœur (Auth Supabase, session, cache, hydratation, personas, badges)
    ├── store-dossiers.js           # Extension Store (Structures, Dossiers, Workflow, Cumul 23k€, Signataires, Suppressions cascade)
    ├── store-conventions.js        # Extension Store (Conventions, Avenants, Visas, Signatures SES, Socles & Annexes)
    ├── store-config-files.js       # Extension Store (Critères & Grilles Pôles, Pièces justificatives & Storage privé)
    ├── store-tech.js               # Extension Store (Prestations en Nature, Minibus, Tarifs, État des lieux, Services Tech)
    ├── notification-service.js     # Notifications e-mail transactionnelles Brevo (via Edge Function send-email)
    ├── app-core.js                 # Layout, bouton PWA, navigation mobile, RGPD & routage des vues
    ├── app-auth.js                 # Authentification Supabase, inscription SIRET, OTP & accès restreint
    ├── app-cdg.js                  # Cockpit Contrôle de Gestion 360°, registre filtrable, socles & annuaire
    ├── app-cdg-admin.js            # Administration CDG : rôles multi-comptes, script backup réseau & avances 25 %
    ├── app-pole.js                 # Instruction par pôle (Sport, Culture, Tourisme, Enfance, Éco), commission, FAQ
    ├── app-pole-config.js          # Configurateur de critères, barèmes & dispositifs/volets des Pôles Métiers
    ├── app-regie.js                # Calendrier minibus, locaux, pointage & états des lieux
    ├── app-technique.js            # Saisie mobile terrain & agenda partagé technique
    ├── app-technique-admin.js      # Journal technique, export CSV & administration équipe/sites/tarifs
    ├── app-sync.js                 # Interface Dossier Automatique (Desktop pywebview)
    ├── app-asso.js                 # Extranet association : identité juridique, multi-signataires & validation visuelle
    ├── app-asso-demande.js         # Extranet association : formulaire de demande, budgets (<23k/PCG/nature) & brouillons
    ├── app-asso-suivi.js           # Suivi association : minibus, état des lieux, conventions actives & compléments
    ├── app-asso-parametres.js      # Paramètres compte asso, mot de passe, délégation multi-comptes Principal/Secondaire & retour CdG
    ├── app-enfance-bridge.js       # Pont postMessage & iframe vers modules/enfance/
    ├── app-sport-bridge.js         # Pont postMessage & iframe vers modules/sport/
    ├── app-elu.js                  # Vue Élus & Commission multi-pôles en lecture seule
    ├── modals-dossier.js           # Modales d'instruction 360°, passerelle Enfance 2027, transitions workflow & lecture seule Élu
    ├── modals-convention.js        # Modales de conventions, avenants (max 3), scan Présidente & signature OTP SES (Art. 1367 C. civ.)
    ├── modals-annuaire.js          # Modales API Entreprise, visionneuse PDF (URLs signées), checklist, édition CdG & CER
    └── app.js                      # Orchestrateur modulaire unifiant window.CCMVR.App
```

---

## 🔐 Comptes Utilisateurs & Gestion Multi-Rôles (Supabase Auth)

* **Instance Supabase :** `https://fnudhgwtgqznstnmzdfp.supabase.co`
* **Comptes fonctionnels internes (`@ccmvr.fr`, gérés exclusivement via Supabase Auth) :**
  * `controle@ccmvr.fr` & `admin@ccmvr.fr` : Contrôleur de Gestion / Administrateurs (`role = 'admin'`, `pole_code = 'CDG'`)
  * `sport@ccmvr.fr` : Pôle Sport (`role = 'pole_metier'`, `pole_code = 'SPORT'`)
  * `culture@ccmvr.fr` : Pôle Culture & Patrimoine (`role = 'pole_metier'`, `pole_code = 'CULTURE'`)
  * `tourisme@ccmvr.fr` : Pôle Tourisme & Attractivité (`role = 'pole_metier'`, `pole_code = 'TOURISME'`)
  * `enfance@ccmvr.fr` : Pôle Enfance-Jeunesse & Solidarités (`role = 'pole_metier'`, `pole_code = 'ENFANCE'`)
  * `economie@ccmvr.fr` : Pôle Développement Économique (`role = 'pole_metier'`, `pole_code = 'ECONOMIE'`)
  * `accueil@ccmvr.fr` : Service Accueil Minibus (`role = 'pole_accueil'`, `pole_code = 'ACCUEIL'`)
  * `batiments@ccmvr.fr` : Pôle Bâtiments & Logistique (`role = 'pole_batiments'`, `pole_code = 'BATIMENTS'`)
  * `<identifiant>@tech.ccmvr.local` (ex. `j.andre@tech.ccmvr.local`) : Chef des Services Techniques (`role = 'service_technique'`, `pole_code = 'TECHNIQUE'`, géré via `manage-tech-agent`)
  * **Agents Techniques terrain (`role = 'agent_technique'`)** : créés depuis l'interface *Équipe Tech, Sites & Tarif* (Edge Function `manage-tech-agent` créant un compte Auth `<identifiant>@tech.ccmvr.local` avec code ≥ 6 caractères)
  * `elus@ccmvr.fr` : Élus & Commission (`role = 'elu'`, lecture seule stricte)
  * **Associations externes (`role = 'association'`)** : pré-créées en masse pour la campagne 2027 via `import_unifie_enfance_2027.py --provision-accounts` ou créées en autonomie par SIRET/SIREN

*Documentation complète d'administration, URLs, secrets et coffre-fort de passation : voir `DOSSIER_PASSATION_ET_EXPLOITATION_PORTAIL_CCMVR.docx` (fichier local confidentiel exclu de Git).*

---

## 🚀 Mise en Production v6.6.3 (Checklist Complète)

1. **Base de données Supabase (`fnudhgwtgqznstnmzdfp`) :** déployée directement via **Supabase MCP** (`apply_migration` / `get_issues`) ou via le SQL Editor Supabase (`sql/00` $\rightarrow$ `sql/19_v6_6_3_cleanup_and_hardening.sql`, scripts idempotents).
2. **Déploiement des 3 Edge Functions & Secrets Supabase :** déployées via **Supabase MCP** (`deploy_edge_function`) ou via CLI :
   ```powershell
   supabase secrets set BREVO_API_KEY=... API_ENTREPRISE_TOKEN=... ALLOWED_PORTAL_ORIGINS=https://ccmvr.github.io,http://127.0.0.1
   supabase functions deploy proxy-api-entreprise send-email manage-tech-agent
   ```
3. **Suite Anti-Régression Locale (automatisée dans `.githooks/pre-push` & `AGENTS.md`) :**
   ```powershell
   python scripts/verify_unification.py --browser
   ```
   *(Exécute l'audit statique complet + les 25 tests unitaires/smoke JS & ES6 dans V8 headless Edge/Chrome avant chaque `git push`).*
4. **Import 2026 & Pré-création des comptes :** copier `scripts/.env.example` en `scripts/.env`, renseigner `SUPABASE_SERVICE_ROLE_KEY` et `PORTAL_BASE_URL`, puis lancer :
   ```powershell
   python scripts/import_unifie_enfance_2027.py --apply --provision-accounts
   ```
   *(Génère `scripts/publipostage_portail_2027.csv` localement, ignoré par Git).*
5. **Publication Web & Desktop :** fusionner sur `main` et pousser pour mettre à jour GitHub Pages (le Service Worker `ccmvr-portal-v6-6-1` rafraîchira automatiquement les clients installés). Recompiler si besoin `desktop\build_exe.ps1` pour distribuer l'exécutable Windows à jour.

---

## 💻 Exécution Locale & Déploiement

* **Production en ligne (GitHub Pages) :** [https://ccmvr.github.io/Portail-association/](https://ccmvr.github.io/Portail-association/) (publiée depuis la branche `main`).
* **Exécution locale (sans serveur de build) :** Ouvrez `index.html` directement dans votre navigateur (Edge, Chrome, Firefox) ou via un serveur HTTP local.
