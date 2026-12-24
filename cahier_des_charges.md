# CAHIER DES CHARGES FONCTIONNEL, TECHNIQUE ET MÉTHODOLOGIQUE
## Plateforme Intercommunale de Gestion des Subventions, Conventions et Aides en Nature

**Collectivité :** Communauté de Communes Marches du Velay Rochebaron (CCMVR)  
**Porteur du projet :** Contrôle de gestion (Financier & Juridique) — Maxime JACQUIOT  
**Échéance de présentation :** Version opérationnelle hébergée en ligne (GitHub Pages + Supabase) pour le 3 novembre 2026  
**Prise d'effet institutionnelle :** 1er janvier 2027  
**Version du document :** 6.6.3 — Nettoyage & Consolidation (Sport 5,10 €/pt, conversion aides en points, pièces post-incomplétude, Commission/Conseil Pôle, scan PDF multipage, avances N-1 25 %, migrations SQL 17–19, purge reliquats JS/Enfance)  
**Date de révision :** 24 décembre 2026  

---

## 1. VISION, OBJECTIFS ET PRINCIPES DIRECTEURS

### 1.1 Contexte et Enjeux
La CCMVR gère annuellement plus de 400 conventions et subventions réparties sur des pôles hétérogènes (Sport, Culture, Tourisme, Enfance Jeunesse & Solidarités, Développement Économique) ainsi que des concours en nature considérables (locaux sportifs et culturels, flotte de minibus, interventions techniques, support informatique).

Le diagnostic a mis en lumière :
1. Une disparité forte d'outillage entre les services (macro-VBA local, tableurs statiques non mis à jour depuis 2021).
2. Des risques juridiques sévères (tacites reconductions prohibées, durées excessives, absence de contrôle financier L. 1611-4 CGCT).
3. Une opacité sur la valorisation des aides en nature (obligation de l'art. L. 2313-1 CGCT et nomenclature comptable M57).

### 1.2 Objectif de la Plateforme
Créer un **Guichet Unique Numérique Collaboratif** répondant à une double exigence :
* **Front-Office (Extranet Associations) :** Permettre aux associations de créer leur compte à partir de leur seul numéro SIRET/SIREN (avec données légales certifiées en lecture seule et gestion multi-signataires avec persistance garantie), d'enregistrer des demandes en brouillon ou de les transmettre définitivement, de formuler une demande financière ou un concours en nature exclusif (dispensé de saisie budgétaire), de bénéficier d'un suivi scindé entre conventions actives 2/2 et dossiers en cours, et d'accéder au module minibus dès signature de l'acte exécutoire.
* **Back-Office (Gestion Interne CCMVR) :** Fournir au Contrôle de Gestion une console d'audit 360° (intervenant en 1re validation dès que le cumul annuel d'une association atteint 23 000 €), à chaque pôle métier une interface d'instruction sécurisée (avec stricte confidentialité des notes internes et masquage des propositions de baisse avant délibération), de rédaction d'annexes et d'avenants, et aux services techniques/accueil un outil de pointage et d'état des lieux dématérialisé des aides en nature.

---

## 2. ACTEURS ET MATRICE DES RÔLES (RBAC MULTI-COMPTES)

L'application repose sur un contrôle d'accès par rôles (Role-Based Access Control) orchestré via Supabase Auth et la table `public.profiles`. Plusieurs adresses e-mail peuvent être rattachées à un même rôle ou pôle :

| Rôle | Compte Authentifié Type | Périmètre d'action | Droits spécifiques |
| :--- | :--- | :--- | :--- |
| **Association — Compte Principal** | `contact@usmfoot.fr` *(1er compte validé du SIREN)* | Espace structure isolé & gestion d'accès | Inscription par **SIRET unique** (données légales INSEE/RNA verrouillées en lecture seule 🔒), gestion des **comptes secondaires & pré-autorisations** (`app-asso-parametres.js`, impossible de se désactiver sans successeur actif), gestion multi-signataires habilités, brouillons/dépôt, CER (Décret 2021-1947), budget simplifié / PCG / dispense nature, signature électronique simple (SES — Art. 1367 C. civ. + OTP), accès minibus post-signature 2/2. |
| **Association — Compte Secondaire** | `tresorier@usmfoot.fr` *(habilité par le Principal)* | Espace structure isolé selon permissions | Accès aux mêmes dossiers/conventions du SIREN selon les permissions accordées par le Compte Principal (`edit_profil`, `edit_dossiers`, `submit_dossiers`, `sign_and_minibus`), sous contrôle des triggers SQL et RPC dédiés (`ccmvr_asso_update_dossier`). |
| **Contrôleur de Gestion / DGS** | `controle@ccmvr.fr` | Vue 360° & Supervision globale | **Supervision Admin complète :** **1re validation obligatoire dès 23 000 € de cumul annuel** (`VISE_CDG`), contrôle des ratios financiers, droit de rectification exceptionnelle des fiches associations (`✏️ Modifier`), registre filtrable avec accès rapide Minibus, suivi des signatures (0/2, 1/2, 2/2), administration des habilitations express (Minibus, Tarifs, Visas), verrouillage des socles juridiques, purge administrative sécurisée. |
| **Pôle Sport & Vie Associative** | `sport@ccmvr.fr` | Clubs et événements sportifs | Instruction technique (en 1re validation si cumul < 23 k€, ou en 2e validation après visa CdG si cumul ≥ 23 k€), barème par curseurs, Annexe 1 Sport, création de dispositifs, transmission manuelle de la convention signée à l'association, création d'avenants. |
| **Pôle Culture & Patrimoine** | `culture@ccmvr.fr` | Musique, patrimoine, arts | Instruction des écoles de musique, harmonies et événements, Annexe 1 Culture, transmission convention et avenants. |
| **Pôle Tourisme & Attractivité** | `tourisme@ccmvr.fr` | Offices de tourisme, promotion | Instruction des structures touristiques et CPO pluriannuelles, Annexe 1 Tourisme, transmission convention et avenants. |
| **Pôle Enfance Jeunesse & Solidarités** | `enfance@ccmvr.fr` | Petite enfance, crèches, centres | Instruction des structures enfance et conventions de gestion (AJC, Familles Rurales), Annexe 1 Enfance. |
| **Pôle Développement Économique** | `economie@ccmvr.fr` | Commerces, artisanat, tiers-lieux | Instruction des associations de commerçants et initiatives économiques, Annexe 1 Économie. |
| **Service Accueil (Minibus)** | `accueil@ccmvr.fr` | Flotte des minibus communautaires | Validation du planning des minibus, états des lieux contradictoires (départ/retour 100% textuels) et calcul automatique de l'avantage en nature. |
| **Pôle Bâtiments & Logistique** | `batiments@ccmvr.fr` | Salles, gymnases & agents techniques | Pointage des créneaux d'occupation de locaux et des heures d'agents techniques (tarif horaire millésimé). |
| **Chef des Services Techniques** | `<identifiant>@tech.ccmvr.local` *(ex. `j.andre@tech.ccmvr.local`)* | Équipe terrain & agenda partagé | Pilotage des interventions techniques, création/gestion des comptes Agents Techniques (`manage-tech-agent`), paramétrage sites et tarifs horaires millésimés. |
| **Agent Technique Terrain** | `<identifiant>@tech.ccmvr.local` | PWA mobile & interventions | Saisie terrain sur smartphone (mode hors-ligne + synchronisation automatique), transformation des interventions prévisionnelles en réalisées. |
| **Élus & Commission** | `elus@ccmvr.fr` | Consultation 100 % lecture seule | Consultation transversale multi-pôles (`v_dossiers_elu`, `v_structures_elu`) et synthèse Commission Enfance 2027 (`v_demandesub2027_*_elu`) sans aucun droit d'écriture ni d'accès aux notes internes. |

---

## 3. PARCOURS UTILISATEUR : EXTRANET ASSOCIATIONS

### 3.1 Création de Compte par SIRET Unique, Données Légales Verrouillées & Multi-Signataires Résilients
1. **Saisie unique du SIRET / SIREN :** L'association saisit uniquement son numéro SIRET (14 chiffres) ou SIREN (9 chiffres) et clique sur *« 🔍 Charger la fiche officielle (INSEE / API Gouv) »*.
2. **Verrouillage en lecture seule certifiée (🔒) :**
   - La dénomination officielle, le numéro RNA et l'adresse du siège sont renseignés automatiquement et **verrouillés en lecture seule** pour éviter tout rejet de mandatement par le Trésor Public (DDFiP).
   - En cas d'inexactitude, l'association est orientée vers **Le Compte Asso / Service-Public.fr** (le Contrôle de Gestion conservant un droit de rectification dérogatoire).
3. **Gestion des Signataires Mandatés Multiples avec Persistance Absolue :**
   - L'association déclare et administre sa liste de signataires habilités (Président, Vice-Président, Trésorier, Secrétaire général, mandataire d'AG).
   - Définition du signataire par défaut.
   - Les signataires sont préservés lors de chaque mise à jour de la fiche identité (`handleSaveAssoProfil`) et sont proposés dans un menu déroulant dédié à l'Étape 3 (CER) et lors de la signature de convention.

### 3.2 Motivation Obligatoire, Concours en Nature Exclusif & Dispense Budgétaire
* **Choix Exclusif de la Nature de Demande :**
  - Si l'association sollicite une aide en nature, elle choisit obligatoirement **un seul concours en nature à la fois** au moyen de boutons radio (`name="nat-cat-choice"`) :
    1. 🚐 *Minibus 9 places*
    2. 🏟️ *Gymnase / Salle*
    3. 📦 *Matériel événementiel*
    4. 👤 *Personnel Régie*
* **Dispense Budgétaire pour les Concours en Nature :**
  - Lorsque la demande est de nature `NATURE`, les tableaux de charges et de produits de l'Étape 2 sont masqués.
  - Un encart explicatif dédié (`budget-mode-nature`) informe le demandeur que la valorisation financière en coût complet est établie par la Régie CCMVR lors de l'instruction et de l'exécution.
  - L'association passe à l'étape suivante sans être bloquée par des ratios ou équilibres financiers.

### 3.3 Plan de Financement Prévisionnel : Budget Simplifié Unifié ou PCG avec Solde
* **Budget Simplifié (< 23 000 €) :**
  - Unification des charges au sein d'un champ unique : **`Total Dépenses / Charges Prévisionnelles (€)`**, supprimant les segmentations superflues.
  - Saisie détaillée des prévisions de recettes (part CCMVR, subventions publiques partenaires, cotisations/recettes propres, apport de trésorerie).
  - Calcul dynamique instantané du solde budgétaire (Recettes - Charges).
* **Budget PCG Asso ($\ge$ 23 000 €) :**
  - Collecte normalisée sur 16 comptes du Plan Comptable Général des associations.
  - Calcul continu du total des charges (Classe 6) et total des produits (Classe 7).
  - Bandeau interactif en direct `box-pcg-equilibre-budget` attestant de l'équilibre exact ou alertant en cas d'écart en euros.

### 3.4 Conditionnement Strict de l'Accès Minibus
* Afin d'éviter toute réservation indue, l'onglet *« Réserver Minibus & Aides en Nature »* est **totalement invisible** dans la barre latérale de l'association tant que celle-ci ne dispose pas d'une convention de concours en nature signée des deux parties (2/2) et exécutoire.
* Dès signature de la convention par l'association et la collectivité, l'onglet s'active automatiquement. Un contrôle côté contrôleur de vue empêche également tout contournement par navigation directe.

### 3.5 Scission Visuelle du Suivi des Conventions
* L'espace de suivi de l'association est structuré en deux blocs distincts et hiérarchisés :
  1. **📂 Mes Conventions Actives & Signées (2/2 Exécutoires) :** Bloc supérieur prioritaire listant les conventions en vigueur avec téléchargement immédiat du document officiel signé.
  2. **⏳ Demandes en Cours d'Instruction & Signatures en Attente :** Bloc inférieur de suivi des dossiers en cours de circuit et conventions en attente d'émargement.

### 3.6 Sauvegarde en Brouillon & Transmission Définitive
* **Bouton `💾 Enregistrer en brouillon` :** Accessible à chaque étape. Statut `BROUILLON` strictement masqué aux instructeurs.
* **Validation Définitive :** Bouton `🚀 Valider et transmettre définitivement au service instructeur` basculant le dossier en `DEPOSE`.

---

## 4. MOTEUR FINANCIER & SEUILS LÉGAUX (23 000 € CPO / 153 000 € CAC)

### 4.1 Appréciation Cumulative Annuelle du Seuil de 23 000 € et Seuil CAC de 153 000 €
Conformément au Décret n° 2001-495 (Loi n° 2000-321), le seuil de **23 000 €** déclenchant l'obligation de Convention Pluriannuelle d'Objectifs (CPO) et le visa préalable du Contrôle de Gestion est calculé **en cumul annuel sur l'exercice civil** pour une même association, avec remise à zéro des compteurs l'année suivante :
* Si une association demande 20 000 € en fonctionnement (cumul = 20 000 € < 23 000 €), le dossier suit le circuit allégé (validation directe par le Pôle Métier).
* Si elle sollicite ensuite 5 000 € la même année pour un projet ou via un avenant, son cumul annuel atteint **25 000 € (≥ 23 000 €)** : la demande passe alors **en premier lieu par le Contrôle de Gestion (CdG)** avant l'instruction du Pôle Métier.
* Conformément à l'**article L. 612-4 du Code de commerce**, dès que le total annuel des subventions publiques reçues atteint **153 000 €** (Palier 4), l'association est soumise à l'obligation de nommer un **Commissaire aux Comptes (CAC)** et de publier ses comptes annuels certifiés (et dès 75 000 € ou 50 % du budget, certification Président/Trésorier au titre de l'art. L. 2313-1-1 CGCT).

---

## 5. CIRCUIT D'INSTRUCTION, CONFIDENTIALITÉ STRICTE, SIGNATURES & AVENANTS

### 5.1 Schéma du Circuit de Validation (Inversion CdG $\rightarrow$ Pôle dès 23 000 €)

```mermaid
flowchart TD
    Brouillon["0. Enregistrement en Brouillon (Statut BROUILLON - Invisible services)"] -.-> Depot["1. Validation Définitive (Statut DEPOSE)"]
    Depot --> TestCumul{"Cumul annuel de l'association\n(demande incluse) >= 23 000 € ?"}
    
    TestCumul -- "< 23 000 € (Circuit allégé)" --> PoleDirect["2. Validation Pôle Métier (AVIS_POLE_FAVORABLE)"]
    
    TestCumul -- ">= 23 000 € (Circuit renforcé)" --> CdgFirst["2a. 1re Validation : Audit 360° Contrôle de Gestion (VISE_CDG)"]
    CdgFirst -->|Dossier incomplet / Réserves| Retour["Dossier Incomplet / Message à l'association"]
    Retour --> CdgFirst
    CdgFirst -->|Visa CdG accordé| PoleSecond["2b. 2e Validation : Instruction Pôle Métier (AVIS_POLE_FAVORABLE)"]
    
    PoleDirect --> Commission["3. Validation en Commission Thématique (VALIDE_COMMISSION)"]
    PoleSecond --> Commission
    Commission --> Conseil["4. Vote du Conseil Communautaire (VOTE_CONSEIL)"]
```

### 5.2 Suivi Juridique Précis de l'Avancement des Signatures (0/2, 1/2, 2/2)
* L'état d'émargement de la convention est suivi avec exactitude à chaque étape :
  - **`⏳ 0/2 En attente de signature`** : acte voté en cours de formalisation ou d'attente d'émargement.
  - **`✍️ 1/2 Signé Présidente (Attente Asso)`** : scan ou émargement de la collectivité validé, transmission à l'association débloquée.
  - **`✍️ 1/2 Signé Asso (Attente Présidente)`** : émargement de l'association réalisé en attente du contreseing de la collectivité.
  - **`🟢 2/2 Validé & Exécutoire`** : acte juridiquement parfait, signé des deux parties et exécutoire.
* Un bloc détaillé récapitule les horodatages et noms des signataires dans la modale d'instruction du dossier.

### 5.3 Registre Général & Filtrage Minibus
* Le registre général des conventions met à disposition des instructeurs et du CDG un bouton de filtrage rapide **`🚐 Minibus & Nature`** permettant d'isoler en un clic toutes les conventions relatives aux prestations en régie.

---

## 6. SERVICES SUPPORTS, ÉTAT DES LIEUX & CONFIGURATEUR MÉTIER

### 6.1 État des Lieux Contradictoire Dématérialisé Minibus (100% Textuel)
* Conforme au principe de sobriété numérique : suppression intégrale des formulaires papier sans aucun téléversement de photos smartphone lourdes.
* **Prise en charge (Départ) :** Enregistrement de la plaque, du conducteur, permis B, caution (500 €), kilométrage et niveau d'essence, propreté et défauts préexistants constatés.
* **Restitution (Retour) :** Kilométrage arrivée avec calcul automatique de la distance et de la valorisation officielle, contrôle du plein et de l'état, sort de la caution et émargement.

### 6.2 Bouton Nouveau Dispositif / Programme dans les Pôles Métiers
* Chaque responsable de pôle dispose d'un bouton direct de création de nouveaux dispositifs ou programmes thématiques pour faire évoluer son offre d'accompagnement sans dépendance technique.

---

## 7. INFRASTRUCTURE & ARCHIVAGE LOCAL OPÉRATIONNEL

### 7.1 Moteur de Synchronisation & d'Archivage Local Desktop (`desktop/sync_engine.py`)
* Moteur Python embarqué dans `CCMVR_Portail_Desktop.exe` permettant au Contrôle de Gestion et aux Pôles d'archiver sur le serveur local ou réseau de la collectivité :
  1. Les conventions PDF signées téléchargées automatiquement depuis Supabase Storage.
  2. Les fiches de calcul et justificatifs classés par exercice et par pôle.
  3. L'exécution contrôlée de la purge cloud une fois l'intégrité locale vérifiée.

---

## 8. NOUVELLES FONCTIONNALITÉS OPÉRATIONNELLES (VERSION 3.0)

La version 3.0 intègre l'ensemble des ajustements métier et techniques validés :
1. **Unification du budget simplifié (< 23 000 €)** en un champ unique de charges.
2. **Calcul en direct et solde d'équilibre du budget PCG ($\ge$ 23 000 €)**.
3. **Persistance multi-signataires résiliente** lors des mises à jour du profil associatif.
4. **Boutons radio exclusifs** pour le choix d'un seul concours en nature par demande.
5. **Dispense budgétaire totale pour les demandes en nature** et valorisation assurée par la Régie CCMVR.
6. **Invisibilité stricte de l'accès minibus** pour les structures sans convention 2/2 exécutoire.
7. **Scission visuelle de l'espace conventions association** (conventions actives 2/2 vs dossiers en cours).
8. **Badges explicites d'avancement des signatures (0/2, 1/2, 2/2)** et traçabilité horodatée.
9. **Filtre dédié Minibus** dans le Registre Général des conventions.
10. **Nettoyage intégral de production** : suppression des données de démonstration fictives, des boutons de test OTP et sécurisation du script d'archivage local.

---

## 9. ÉVOLUTIONS VERSION 4.0 : SERVICES TECHNIQUES MOBILE (PWA), AGENDA PARTAGÉ & DOSSIER AUTOMATIQUE

### 9.1 Module Services Techniques Mobile & PWA Installable
* **Installation smartphone (Android / iOS) :** Manifeste `manifest.webmanifest` + Service Worker `sw.js` + bouton d'installation guidé depuis l'écran de connexion et l'en-tête.
* **Connexion terrain sans e-mail obligatoire :** Comptes agents techniques créés par le Chef des Services Techniques ou le CDG (`Prénom`, `Nom`, `identifiant` court, `code_acces`) avec session persistante (*« Rester connecté »*).
* **Fiche d'intervention ergonomique :** Structure/Équipement & Commune (14 communes CCMVR préchargées + équipements communautaires ajoutables par Pôles/CDG), Date, Horaire d'arrivée, Horaire de départ, Détail, Achat matériel (€ + détail), Agent déclarant + multi-sélection des collègues présents (`1 seule déclaration pour toute l'équipe`).
* **Calcul automatique & Attestation L. 2313-1 / L. 5211-36 CGCT :** Valorisation `durée × nb_agents × tarif_horaire + achat_materiel`, automatiquement intégrée aux attestations annuelles lorsqu'une intervention concerne une association.
* **Mode hors-ligne :** Mise en file d'attente locale des saisies en zone blanche et synchronisation automatique dès le retour réseau.

### 9.2 Agenda Partagé Bidirectionnel
* Tous les Pôles Métiers, le Contrôle de Gestion, les Bâtiments et les Services Techniques partagent le même planning (*Prévisionnel* planifié par Pôles/Chef vs *Réalisé* validé par l'agent en 1 clic).

### 9.3 Dossier Automatique Anti-Conflits & Logiciel Desktop Windows (`desktop/`)
* Synchronisation descendante vers un dossier local ou lecteur réseau partagé, paramétrable en 1 clic (`Année / Pôle / Association` par défaut, ou `Pôle / Année / Association`).
* Protection anti-conflits par verrou atomique `.ccmvr-sync.lock`, empreintes SHA-256 et manifeste `.ccmvr-sync-manifest.json` préservant les fichiers ajoutés manuellement.
* Application Windows autonome avec icône CCMVR (`desktop/ccmvr_desktop.py` + `desktop/ccmvr_icon.ico` + `desktop/build_exe.ps1`) assurant l'ouverture locale prioritaire des PDF synchronisés (`storage_path_map`), le classement par dossier d'association (`<Année>/<Pôle>/<Association>_<HEX>/Justificatifs/`) et la purge cloud limitée aux dossiers clôturés. L'onglet « Dossier Automatique (Sync) » est affiché exclusivement dans l'application Desktop.

---

## 10. DURCISSEMENT PRODUCTION PUBLIQUE (VERSION 5.0)

* **Authentification & Suppression des artefacts de test :** Suppression intégrale des fichiers statiques de démonstration (`api-entreprise-cache.js`, `official-sample-pdf.js`), du module provisoire de pré-validation et des boutons de remplissage/purge de test. Double compte Admin (`controle@ccmvr.fr` et `admin@ccmvr.fr`) exclusivement via Supabase Auth, réinitialisation officielle via `resetPasswordForEmail()`.
* **Gestion sécurisée des Agents Techniques :** Edge Function `manage-tech-agent` créant/gérant des comptes Supabase Auth dédiés (`<identifiant>@tech.ccmvr.local`) avec codes ≥ 6 caractères sans stockage en clair en base de données.
* **Étanchéité RLS & Stockage Relais (`sql/02_production_hardening.sql` & `sql/05_hardening_v6_0_2.sql`) :** Révocation totale de `anon`, cloisonnement strict par `pole_code`, vue sécurisée `v_dossiers_association`, table `ccmvr_otps` et justificatifs privés (`justificatifs-subventions`) avec purge automatique vérifiée par SHA-256 lors de la synchronisation Desktop.
* **RGPD & Passation :** Modale dédiée Mentions légales & RGPD (`contact@marchesduvelayrochebaron.fr`) et génération du dossier de passation Word (`DOSSIER_PASSATION_ET_EXPLOITATION_PORTAIL_CCMVR.docx`, protégé par `.gitignore`). Les anciens documents de travail restent archivés dans `Archives/`.

---

## 11. UNIFICATION ENFANCE-JEUNESSE & SOLIDARITÉS 2027, RÔLE ÉLUS & MULTI-COMPTES (VERSIONS 6.0 / 6.1)

### 11.1 Guichet Unique Unifié dès Janvier 2027
* Afin d'éviter une double bascule d'outil entre 2027 et 2028, le formulaire analytique Enfance-Jeunesse & Solidarités 2027 (`modules/enfance/`) est directement embarqué au sein du Portail Général sous l'onglet **`Demande Enfance-Jeunesse 2027`** (`asso_enfance_2027`).
* Une association orientée vers le Pôle Enfance-Jeunesse dans le formulaire général (hors aide en nature exclusive) est automatiquement invitée à basculer en 1 clic vers ce dossier analytique multi-services par SIREN (historique 2024–2025 pré-rempli, calculateurs horaires/Ados/CAF, bilan Actif/Passif, ventilation `%`).
* **Exigence allégée des pièces justificatives 2027 :** afin de ne pas bloquer le dépôt, seules les pièces essentielles sont exigées côté Enfance-Jeunesse : **RIB** (ou option d'envoi par e-mail), **Plaquette comptable Bilan/CR** (optionnelle, ≤ 3 Mo) et **CERFA 12156\*06** uniquement pour le parcours simplifié hors conventionnement CAF — sans blocage sur la checklist des 10 pièces *Le Compte Asso*.

### 11.2 Verrou Anti-Écrasement Multi-Interlocuteurs & Pont Atomique vers le Circuit de Convention
* **Verrou optimiste (`updated_at`) :** lorsqu'une même structure regroupe plusieurs services et interlocuteurs sur un même SIREN, toute tentative d'enregistrement sur une version obsolète déclenche une alerte de conflit (`CONFLICT_UPDATED_AT`) invitant à recharger les dernières saisies sans perte silencieuse.
* **Synchronisation automatique vers le circuit aval :** lors de la validation finale, `demandesub2027_submit_my_dossier_auth()` déclenche `demandesub2027_sync_to_portail_dossier()`, créant ou mettant à jour le dossier dans `dossiers_subventions` (Pôle `ENFANCE`) et `budgets_exercices` pour permettre l'instruction CdG (≥ 23 000 €), le vote du Conseil Communautaire, la génération des conventions 2027 et les signatures 2/2.
* **Passerelle Back-Office :** depuis toute fiche d'instruction `ENFANCE`, le Contrôle de Gestion et le Pôle Enfance-Jeunesse accèdent directement au Simulateur Référentiel 2027 (Crèches PSU/PAJE, ALSH, régulation trésorerie > 150 j, 55 % PS + 100 % CTG) et peuvent reporter en 1 clic le montant arbitré sur `montant_propose_pole`.

### 11.3 Rôle Élus & Commission (`elus@ccmvr.fr`, 100 % Lecture Seule) & Multi-Comptes
* Création du rôle `elu` doté exclusivement de politiques RLS `SELECT` et d'une interface dédiée en deux vues (`Commission Enfance 2027` + `Synthèse Subventions Tous Pôles`) sans aucun droit de modification ou d'accès aux notes internes.
* Déploiement du système multi-comptes Principal / Secondaire sur un même SIREN (`sql/06_multi_comptes_et_recettes_caf.sql` et `js/app-asso-parametres.js`).

### 11.4 Import Historique 2026 & Pré-création des Comptes Associations
* Le script `scripts/import_unifie_enfance_2027.py --apply --provision-accounts` importe les dossiers 2026 nettoyés dans `structures` + `demandesub2027_*`, pré-crée les comptes Supabase Auth des associations (avec mot de passe temporaire aléatoire et `structure_id` pré-lié) ainsi que le compte `elus@ccmvr.fr`, et produit le fichier local de publipostage `scripts/publipostage_portail_2027.csv` (exclu de Git).

---

## 12. CONSOLIDATION AUDIT, CONFORMITÉ JURIDIQUE/RGPD & ANTI-RÉGRESSION (VERSION 6.2.0)

* **Qualité & Stabilité Front/Back-Office :** élimination de toutes les erreurs de syntaxe/collisions (`const esc`, `validateIBAN`, `saveConventionCustomMeta` async), protection anti-perte (`_demandeDirty` / `_modalDirty`), workflow complet de retour `RETOUR_CDG_POLE`, exclusion stricte de tacite reconduction sur toutes les annexes en nature et limitation stricte à 3 avenants.
* **Conformité Juridique & RGPD Renforcée :** mention honnête de Signature Électronique Simple (`SES — Art. 1367 C. civ.`) accompagnée d'un double sceau SHA-256 (`document_hash` + `seal_hash` + IP/User-Agent serveur), seuil CAC **153 000 €** (`Art. L. 612-4 C. com.`), références `L. 2313-1 & L. 5211-36 CGCT`, compte M57 `65748` et fiche RGPD complète (responsable de traitement, DPO, transferts GitHub Pages/CCT & Supabase UE, durées légales de conservation, CNIL).
* **Durcissement SQL & Edge Functions (`sql/07_audit_hardening_v6_2_0.sql`, `sql/08_cleanup_and_hardening.sql`) :** isolation des vues Élus (`v_dossiers_elu`, `v_structures_elu`), colonne `metadata JSONB` dédiée, RPC `ccmvr_asso_update_dossier`, verrouillage en écriture des conventions `VALIDE`, suppression des 20 tables/prototypes étrangers au Portail et des règles Storage publiques résiduelles, révocation `anon` complète, indexation FK/RLS `(select auth.uid())`, anti-IDOR `proxy-api-entreprise` et anti-TOCTOU/takeover OTP dans `send-email`.
* **Suite Anti-Régression & Déploiement Automatisés (`scripts/verify_unification.py --browser`, `.githooks/pre-push`, `AGENTS.md`) :** vérification statique exhaustive (lexer JS, redéclarations, `Object.assign`, sync `index.html <-> sw.js`, SQL `00→12`, cohérence `.md`), 23 tests dans le moteur V8 réel (`tests/smoke_and_unit_tests.html`) et pilotage automatisé Supabase MCP + GitHub.
* **Module Sport 2027 & Parcours Unifié (`v6.4.0`–`v6.4.2`) :** module autonome `modules/sport/` (5 onglets guidés, grille 7 volets fidèle à 2025–2026 + options « Nouveau mandat » activables, simulateur valeur du point / enveloppe cible, export Excel Commission, consultation complète des pièces/budgets en modale, pont atomique `sql/10_module_sport_2027.sql` + `sql/12_sport_rls_consolidation_v6_4_2.sql` vers `dossiers_subventions` & conventions, import historique 2026 des 6 clubs pilotes via `scripts/import_sport_2026.py`) et écran d'aiguillage unique « Déposer une Demande » côté Association.
