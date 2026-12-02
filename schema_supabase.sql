-- ==============================================================================
-- SCHÉMA DE BASE DE DONNÉES SUPABASE (PostgreSQL 15+)
-- Plateforme Intercommunale des Conventions, Subventions et Concours en Nature
-- Communauté de Communes Marches du Velay Rochebaron (CCMVR)
-- Révision : 28 octobre 2026
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. TABLE DES PÔLES OPÉRATIONNELS
CREATE TABLE IF NOT EXISTS public.poles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(30) UNIQUE NOT NULL, -- 'SPORT', 'ENFANCE', 'CULTURE', 'TOURISME', 'ECONOMIE', 'BATIMENTS', 'ACCUEIL', 'DSI', 'CDG'
    libelle VARCHAR(100) NOT NULL,
    email_referent VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Insertion des pôles par défaut (5 Pôles Métiers + Services Supports + Contrôle de Gestion)
INSERT INTO public.poles (code, libelle, email_referent) VALUES
    ('SPORT', 'Pôle Sport & Équipements', 'sport@ccmvr.fr'),
    ('ENFANCE', 'Pôle Enfance Jeunesse Solidarité', 'enfance@ccmvr.fr'),
    ('CULTURE', 'Pôle Culture & Enseignement Artistique', 'culture@ccmvr.fr'),
    ('TOURISME', 'Pôle Tourisme & Patrimoine', 'tourisme@ccmvr.fr'),
    ('ECONOMIE', 'Pôle Développement Économique', 'economie@ccmvr.fr'),
    ('BATIMENTS', 'Pôle Patrimoine, Bâtiments & Logistique', 'batiments@ccmvr.fr'),
    ('ACCUEIL', 'Service Accueil & Flotte Minibus', 'accueil@ccmvr.fr'),
    ('DSI', 'Pôle Systèmes d''Information & Numérique', 'informatique@ccmvr.fr'),
    ('TECHNIQUE', 'Services Techniques & Régie Intercommunale', 'technique@ccmvr.fr'),
    ('CDG', 'Contrôle de Gestion & Finances (Direct CdG)', 'controle@ccmvr.fr')
ON CONFLICT (code) DO UPDATE SET libelle = EXCLUDED.libelle, email_referent = EXCLUDED.email_referent;

-- 3. TABLE DES PROFILS UTILISATEURS (LIÉE À AUTH.USERS)
-- Note : Permet d'affecter des rôles par adresse e-mail (ex. DGS en 'admin', 2e agent Sport en 'pole_metier' + pole_code='SPORT')
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(150) UNIQUE NOT NULL,
    nom_complet VARCHAR(150),
    role VARCHAR(50) NOT NULL DEFAULT 'association', 
    -- 'admin' (Contrôleur de gestion / DGS), 'pole_metier', 'pole_batiments', 'pole_accueil', 'pole_dsi', 'association'
    pole_code VARCHAR(30) REFERENCES public.poles(code),
    structure_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. TABLE DES STRUCTURES ASSOCIATIVES
-- Note : Les champs nom_officiel, rna, adresse_siege, code_postal, ville sont certifiés via API Entreprise / INSEE
-- et verrouillés en lecture seule côté association (rectifiables uniquement par dérogation du Contrôle de Gestion).
CREATE TABLE IF NOT EXISTS public.structures (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    siret VARCHAR(14) UNIQUE NOT NULL,
    rna VARCHAR(10),
    nom_officiel VARCHAR(255) NOT NULL,
    nom_dusage VARCHAR(255),
    adresse_siege TEXT,
    code_postal VARCHAR(5),
    ville VARCHAR(100),
    email_contact VARCHAR(150) NOT NULL,
    telephone VARCHAR(20),
    representant_nom VARCHAR(100),
    representant_prenom VARCHAR(100),
    representant_fonction VARCHAR(100) DEFAULT 'Président(e)',
    iban VARCHAR(34),
    bic VARCHAR(11),
    date_signature_cer TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    signataire_cer_nom VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Note : Table structures vierge (aucune association de demonstration injectee par defaut)

-- 5. TABLE DES CRITÈRES MÉTIERS CONFIGURABLES PAR PÔLE
CREATE TABLE IF NOT EXISTS public.criteres_metiers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pole_id UUID REFERENCES public.poles(id) ON DELETE CASCADE,
    annee_millesime INT NOT NULL DEFAULT 2027,
    libelle VARCHAR(255) NOT NULL,
    code_variable VARCHAR(50) NOT NULL,
    type_donnee VARCHAR(20) NOT NULL, -- 'number', 'currency', 'boolean', 'text', 'select'
    options_select JSONB,
    est_obligatoire BOOLEAN DEFAULT TRUE,
    aide_saisie TEXT,
    ordre_affichage INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Seed de critères types pour le Pôle Sport
INSERT INTO public.criteres_metiers (pole_id, annee_millesime, libelle, code_variable, type_donnee, aide_saisie, ordre_affichage)
SELECT id, 2027, 'Nombre total de licenciés (saison en cours)', 'nb_licencies_total', 'number', 'Effectif total déclaré à la fédération', 1 FROM public.poles WHERE code = 'SPORT'
ON CONFLICT DO NOTHING;

INSERT INTO public.criteres_metiers (pole_id, annee_millesime, libelle, code_variable, type_donnee, aide_saisie, ordre_affichage)
SELECT id, 2027, 'Nombre de licenciés résidant sur la CCMVR', 'nb_licencies_ccmvr', 'number', 'Pourcentage d''ancrage intercommunal', 2 FROM public.poles WHERE code = 'SPORT'
ON CONFLICT DO NOTHING;

INSERT INTO public.criteres_metiers (pole_id, annee_millesime, libelle, code_variable, type_donnee, aide_saisie, ordre_affichage)
SELECT id, 2027, 'Nombre de jeunes de moins de 18 ans', 'nb_jeunes_u18', 'number', 'Bénéficiaires de l''école de sport', 3 FROM public.poles WHERE code = 'SPORT'
ON CONFLICT DO NOTHING;

INSERT INTO public.criteres_metiers (pole_id, annee_millesime, libelle, code_variable, type_donnee, aide_saisie, ordre_affichage)
SELECT id, 2027, 'Niveau de compétition le plus élevé', 'niveau_competition', 'select', 'Sélectionner le niveau de l''équipe 1', 4 FROM public.poles WHERE code = 'SPORT'
ON CONFLICT DO NOTHING;
UPDATE public.criteres_metiers SET options_select = '["Départemental", "Régional", "National"]' WHERE code_variable = 'niveau_competition';

INSERT INTO public.criteres_metiers (pole_id, annee_millesime, libelle, code_variable, type_donnee, aide_saisie, ordre_affichage)
SELECT id, 2027, 'Club labellisé par sa fédération', 'label_federal', 'boolean', 'Label qualité formation jeunes / école', 5 FROM public.poles WHERE code = 'SPORT'
ON CONFLICT DO NOTHING;

-- 6. TABLE DES DOSSIERS DE DEMANDES DE SUBVENTIONS
-- Note Technique IA : Le champ `notes_internes_pole` peut contenir une enveloppe JSON sérialisée par `store.js`
-- stockant sans migration bloquante : `notes` (interne pôle), `commentaire_association` (visible par l'asso),
-- `description_projet` / `motivation_demande`, `nature_demande`, `nature_categories`, `montant_valorisation_nature`.
CREATE TABLE IF NOT EXISTS public.dossiers_subventions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code_hex VARCHAR(30) UNIQUE NOT NULL, -- ex: '77AD2'
    structure_id UUID REFERENCES public.structures(id) ON DELETE CASCADE,
    pole_id UUID REFERENCES public.poles(id) ON DELETE RESTRICT,
    annee INT NOT NULL DEFAULT 2027,
    intitule_projet VARCHAR(255) NOT NULL,
    montant_demande NUMERIC(12,2) NOT NULL,
    montant_propose_pole NUMERIC(12,2),
    montant_vote NUMERIC(12,2),
    statut_workflow VARCHAR(50) DEFAULT 'DEPOSE', 
    -- Circuit < 23k€ cumulé : 'DEPOSE' -> 'AVIS_POLE_FAVORABLE' -> 'VALIDE_COMMISSION' -> 'VOTE_CONSEIL'
    -- Circuit >= 23k€ cumulé : 'DEPOSE' -> 'VISE_CDG' (1er) -> 'AVIS_POLE_FAVORABLE' (2e) -> 'VALIDE_COMMISSION' -> 'VOTE_CONSEIL'
    -- Autres : 'BROUILLON', 'EN_INSTRUCTION', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS', 'RETOUR_CDG_POLE', 'REJETE', 'ARCHIVE'
    motif_incomplet TEXT,
    notes_internes_pole TEXT,
    notes_internes_cdg TEXT,
    date_depot TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    date_visa_cdg TIMESTAMP WITH TIME ZONE,
    date_vote_conseil TIMESTAMP WITH TIME ZONE,
    nature_demande TEXT DEFAULT 'NUMERAIRE',
    nature_categories JSONB,
    nature_details JSONB,
    description_projet TEXT,
    motivation_demande TEXT,
    historique_etapes JSONB,
    commentaire_association TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 7. VALEURS DES CRITÈRES POUR UN DOSSIER
CREATE TABLE IF NOT EXISTS public.valeurs_criteres (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    dossier_id UUID REFERENCES public.dossiers_subventions(id) ON DELETE CASCADE,
    critere_id UUID REFERENCES public.criteres_metiers(id) ON DELETE CASCADE,
    valeur_texte TEXT,
    valeur_numerique NUMERIC(12,2),
    valeur_booleenne BOOLEAN,
    UNIQUE(dossier_id, critere_id)
);

-- 8. TABLE DU BUDGET ASSOCIATIF ET ANALYSE FINANCIÈRE
CREATE TABLE IF NOT EXISTS public.budgets_exercices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    dossier_id UUID UNIQUE REFERENCES public.dossiers_subventions(id) ON DELETE CASCADE,
    annee INT NOT NULL,
    type_formulaire VARCHAR(20) NOT NULL DEFAULT 'ANALYTIQUE',
    total_charges NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    total_produits NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    charges_personnel NUMERIC(12,2) DEFAULT 0.00,
    achats_charges_externes NUMERIC(12,2) DEFAULT 0.00,
    subventions_publiques_total NUMERIC(12,2) DEFAULT 0.00,
    subvention_ccmvr_demandee NUMERIC(12,2) DEFAULT 0.00,
    cotisations NUMERIC(12,2) DEFAULT 0.00,
    tresorerie_banque NUMERIC(12,2) DEFAULT 0.00,
    fonds_propres_reserves NUMERIC(12,2) DEFAULT 0.00,
    actif_circulant NUMERIC(12,2) DEFAULT 0.00,
    dettes_court_terme NUMERIC(12,2) DEFAULT 0.00,
    frng_calcule NUMERIC(12,2) DEFAULT 0.00,
    tresorerie_mois_charges NUMERIC(5,2) DEFAULT 0.00,
    taux_dependance_publique NUMERIC(5,2) DEFAULT 0.00,
    taux_dependance_ccmvr NUMERIC(5,2) DEFAULT 0.00,
    caf_calculee NUMERIC(12,2) DEFAULT 0.00,
    alerte_tresorerie_surplus BOOLEAN DEFAULT FALSE,
    alerte_continuite_fragile BOOLEAN DEFAULT FALSE
);

-- 9. TABLE DES TYPES DE PRESTATIONS EN NATURE
CREATE TABLE IF NOT EXISTS public.types_prestations_nature (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pole_gestionnaire VARCHAR(30) NOT NULL, -- 'BATIMENTS', 'DSI', 'TECHNIQUE'
    code VARCHAR(50) UNIQUE NOT NULL,
    libelle VARCHAR(150) NOT NULL,
    unite_mesure VARCHAR(30) NOT NULL
);

INSERT INTO public.types_prestations_nature (pole_gestionnaire, code, libelle, unite_mesure) VALUES
    ('TECHNIQUE', 'MINIBUS_KM', 'Mise à disposition minibus (au kilomètre)', 'km'),
    ('BATIMENTS', 'SALLE_COMPLEXE', 'Mise à disposition salle / gymnase intercommunal', 'heure'),
    ('BATIMENTS', 'AGENT_TECHNIQUE', 'Intervention agent technique régie (montage/manutention)', 'heure'),
    ('DSI', 'ASSISTANCE_DSI', 'Assistance technique et maintenance réseau informatique', 'heure'),
    ('DSI', 'LICENCE_SIG', 'Mise à disposition licence logicielle spécialisée', 'licence')
ON CONFLICT (code) DO NOTHING;

-- 10. TABLE DES GRILLES TARIFAIRES PAR MILLÉSIME CIVIL
CREATE TABLE IF NOT EXISTS public.tarifs_millesimes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    type_prestation_id UUID REFERENCES public.types_prestations_nature(id) ON DELETE CASCADE,
    annee_millesime INT NOT NULL,
    tarif_unitaire_ht NUMERIC(10,2) NOT NULL,
    UNIQUE(type_prestation_id, annee_millesime)
);

-- Tarifs 2026 / 2027
INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2026, 0.45 FROM public.types_prestations_nature WHERE code = 'MINIBUS_KM' ON CONFLICT DO NOTHING;
INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2027, 0.48 FROM public.types_prestations_nature WHERE code = 'MINIBUS_KM' ON CONFLICT DO NOTHING;

INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2026, 25.00 FROM public.types_prestations_nature WHERE code = 'AGENT_TECHNIQUE' ON CONFLICT DO NOTHING;
INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2027, 26.00 FROM public.types_prestations_nature WHERE code = 'AGENT_TECHNIQUE' ON CONFLICT DO NOTHING;

INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2026, 18.00 FROM public.types_prestations_nature WHERE code = 'SALLE_COMPLEXE' ON CONFLICT DO NOTHING;
INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2027, 20.00 FROM public.types_prestations_nature WHERE code = 'SALLE_COMPLEXE' ON CONFLICT DO NOTHING;

-- 11. TABLE DU POINTAGE ET RÉSERVATIONS EN NATURE « AU COMPTE-GOUTTES »
-- Attention : Cette table est rattachée à `structure_id` (et non à `dossier_id`).
CREATE TABLE IF NOT EXISTS public.prestations_nature_consommees (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    structure_id UUID REFERENCES public.structures(id) ON DELETE CASCADE,
    dossier_id UUID REFERENCES public.dossiers_subventions(id) ON DELETE SET NULL,
    type_prestation_id UUID REFERENCES public.types_prestations_nature(id) ON DELETE RESTRICT,
    annee INT NOT NULL,
    date_debut TIMESTAMP WITH TIME ZONE NOT NULL,
    date_fin TIMESTAMP WITH TIME ZONE,
    quantite NUMERIC(10,2) NOT NULL,
    tarif_unitaire_applique NUMERIC(10,2) NOT NULL,
    montant_total_valorise NUMERIC(12,2) GENERATED ALWAYS AS (quantite * tarif_unitaire_applique) STORED,
    observations TEXT,
    statut VARCHAR(30) DEFAULT 'VALIDE', -- 'DEMANDE_RESERVATION', 'CONFIRME', 'VALIDE', 'REFUSE'
    saisi_par_agent VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 12. CONVENTIONS OFFICIELLES, AVENANTS & SIGNATURE NUMÉRIQUE
-- Note Technique IA :
-- - Les Avenants sont stockés dans cette même table avec `type_convention = 'AVENANT'` et `code_hex = '<PARENT_HEX>-AV<N>'` (ex: '5DE00-AV1').
-- - Les métadonnées d'avenant (parent_convention_id, numero_avenant, montant_initial, montant_delta, articles, soumis_visa_cdg)
--   sont sérialisées en JSON dans `nom_fichier_docx` et dans `conventions_custom_meta`.
CREATE TABLE IF NOT EXISTS public.conventions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code_hex VARCHAR(30) UNIQUE NOT NULL, -- ex: 'D5470' ou 'D5470-AV1'
    structure_id UUID REFERENCES public.structures(id) ON DELETE CASCADE,
    dossier_id UUID REFERENCES public.dossiers_subventions(id) ON DELETE CASCADE,
    pole_id UUID REFERENCES public.poles(id) ON DELETE RESTRICT,
    type_convention VARCHAR(50) NOT NULL, -- 'COM_OBJECTIFS', 'MINIBUS', 'LOCAUX', 'PERSONNEL', 'HORS_CADRE', 'AVENANT'
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    duree_mois INT NOT NULL,
    statut_signature VARCHAR(30) DEFAULT 'ATTENTE_TRANSMISSION', 
    -- 'ATTENTE_TRANSMISSION', 'ATTENTE_VISA_CDG', 'TRANSMIS_ASSO', 'SIGNE_CCMVR', 'SIGNE_ASSO', 'VALIDE'
    date_signature_asso TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    date_signature_ccmvr TIMESTAMP WITH TIME ZONE DEFAULT NULL,
    nom_fichier_docx TEXT,
    nom_fichier_pdf VARCHAR(255),
    audit_signature_asso JSONB,
    audit_signature_ccmvr JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 12bis. MODELES DE CONVENTIONS SOCLES & ARTICLES JURIDIQUES (CONTROLE DE GESTION)
CREATE TABLE IF NOT EXISTS public.conventions_socles (
    id VARCHAR(50) PRIMARY KEY, -- ex: 'COM_OBJECTIFS', 'PLURIANNUELLE', 'MINIBUS', 'SALLE_LOCAUX', 'MATERIEL', 'PERSONNEL', 'HORS_CADRE'
    type_code VARCHAR(50) NOT NULL,
    libelle VARCHAR(200) NOT NULL,
    articles JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_by VARCHAR(150)
);

-- 13. POLITIQUES DE SÉCURITÉ ROW LEVEL SECURITY (RLS)
ALTER TABLE public.poles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.criteres_metiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dossiers_subventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.valeurs_criteres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets_exercices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.types_prestations_nature ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tarifs_millesimes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prestations_nature_consommees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conventions_socles ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
    DROP POLICY IF EXISTS "Poles read" ON public.poles;
    CREATE POLICY "Poles read" ON public.poles FOR ALL USING (true);
    
    DROP POLICY IF EXISTS "Profiles all" ON public.profiles;
    CREATE POLICY "Profiles all" ON public.profiles FOR ALL USING (true);

    DROP POLICY IF EXISTS "Structures all" ON public.structures;
    CREATE POLICY "Structures all" ON public.structures FOR ALL USING (true);

    DROP POLICY IF EXISTS "Criteres all" ON public.criteres_metiers;
    CREATE POLICY "Criteres all" ON public.criteres_metiers FOR ALL USING (true);

    DROP POLICY IF EXISTS "Dossiers all" ON public.dossiers_subventions;
    CREATE POLICY "Dossiers all" ON public.dossiers_subventions FOR ALL USING (true);

    DROP POLICY IF EXISTS "Valeurs all" ON public.valeurs_criteres;
    CREATE POLICY "Valeurs all" ON public.valeurs_criteres FOR ALL USING (true);

    DROP POLICY IF EXISTS "Budgets all" ON public.budgets_exercices;
    CREATE POLICY "Budgets all" ON public.budgets_exercices FOR ALL USING (true);

    DROP POLICY IF EXISTS "Types nature all" ON public.types_prestations_nature;
    CREATE POLICY "Types nature all" ON public.types_prestations_nature FOR ALL USING (true);

    DROP POLICY IF EXISTS "Tarifs all" ON public.tarifs_millesimes;
    CREATE POLICY "Tarifs all" ON public.tarifs_millesimes FOR ALL USING (true);

    DROP POLICY IF EXISTS "Prestations all" ON public.prestations_nature_consommees;
    CREATE POLICY "Prestations all" ON public.prestations_nature_consommees FOR ALL USING (true);

    DROP POLICY IF EXISTS "Conventions all" ON public.conventions;
    CREATE POLICY "Conventions all" ON public.conventions FOR ALL USING (true);
    DROP POLICY IF EXISTS "Socles all" ON public.conventions_socles;
    CREATE POLICY "Socles all" ON public.conventions_socles FOR ALL USING (true);
END $$;

-- ==============================================================================
-- 14. MODULE SERVICES TECHNIQUES : AGENTS, ÉQUIPEMENTS & AGENDA PARTAGÉ
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.agents_techniques (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    prenom VARCHAR(100) NOT NULL,
    nom VARCHAR(100) NOT NULL,
    identifiant VARCHAR(80) UNIQUE NOT NULL,
    code_acces VARCHAR(100) NOT NULL DEFAULT '1234',
    specialite VARCHAR(150) DEFAULT 'Agent technique polyvalent',
    telephone VARCHAR(30),
    est_chef BOOLEAN NOT NULL DEFAULT FALSE,
    actif BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.equipements_sites (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nom VARCHAR(200) NOT NULL,
    type_entite VARCHAR(50) NOT NULL DEFAULT 'EQUIPEMENT_COMMUNAUTAIRE',
    commune VARCHAR(120) NOT NULL,
    pole_code VARCHAR(30) DEFAULT 'TECHNIQUE',
    structure_id UUID REFERENCES public.structures(id) ON DELETE SET NULL,
    actif BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.interventions_techniques (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    statut VARCHAR(25) NOT NULL DEFAULT 'REALISE',
    annee INT NOT NULL DEFAULT 2027,
    pole_code VARCHAR(30) DEFAULT 'TECHNIQUE',
    structure_id UUID REFERENCES public.structures(id) ON DELETE SET NULL,
    equipement_id UUID REFERENCES public.equipements_sites(id) ON DELETE SET NULL,
    structure_nom VARCHAR(255) NOT NULL,
    commune VARCHAR(120) NOT NULL,
    date_intervention DATE NOT NULL,
    heure_arrivee VARCHAR(10),
    heure_depart VARCHAR(10),
    duree_heures NUMERIC(8,2) NOT NULL DEFAULT 0,
    detail_intervention TEXT NOT NULL,
    agent_declarant_id UUID REFERENCES public.agents_techniques(id) ON DELETE SET NULL,
    agent_declarant_nom VARCHAR(180),
    agents_presents JSONB NOT NULL DEFAULT '[]'::jsonb,
    nb_agents INT NOT NULL DEFAULT 1,
    heures_agents_total NUMERIC(8,2) NOT NULL DEFAULT 0,
    tarif_horaire_applique NUMERIC(10,2) NOT NULL DEFAULT 26.00,
    cout_main_oeuvre NUMERIC(12,2) NOT NULL DEFAULT 0,
    achat_materiel_montant NUMERIC(12,2) NOT NULL DEFAULT 0,
    achat_materiel_detail TEXT,
    cout_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    cree_par_email VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interventions_tech_annee_date ON public.interventions_techniques (annee, date_intervention DESC);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_statut ON public.interventions_techniques (statut);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_structure ON public.interventions_techniques (structure_id);

ALTER TABLE public.agents_techniques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipements_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interventions_techniques ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS "Agents tech all" ON public.agents_techniques;
    CREATE POLICY "Agents tech all" ON public.agents_techniques FOR ALL USING (true);

    DROP POLICY IF EXISTS "Equipements sites all" ON public.equipements_sites;
    CREATE POLICY "Equipements sites all" ON public.equipements_sites FOR ALL USING (true);

    DROP POLICY IF EXISTS "Interventions tech all" ON public.interventions_techniques;
    CREATE POLICY "Interventions tech all" ON public.interventions_techniques FOR ALL USING (true);
END $$;
