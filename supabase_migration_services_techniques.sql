-- ==============================================================================
-- MIGRATION SQL SUPABASE : MODULE SERVICES TECHNIQUES, INTERVENTIONS & AGENDA
-- Communauté de Communes Marches du Velay Rochebaron (CCMVR)
-- À exécuter dans le SQL Editor de Supabase (idempotent / sans perte de données)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Ajout du pôle TECHNIQUE dans la table des pôles (si absent)
INSERT INTO public.poles (code, libelle, email_referent) VALUES
    ('TECHNIQUE', 'Services Techniques & Régie Intercommunale', 'technique@ccmvr.fr')
ON CONFLICT (code) DO UPDATE SET libelle = EXCLUDED.libelle, email_referent = EXCLUDED.email_referent;

-- 2. Table des Agents Techniques (comptes individuels sans e-mail obligatoire)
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

-- 3. Table des Équipements Communautaires, Salles & Sites (ajoutables par Pôles & CDG)
CREATE TABLE IF NOT EXISTS public.equipements_sites (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nom VARCHAR(200) NOT NULL,
    type_entite VARCHAR(50) NOT NULL DEFAULT 'EQUIPEMENT_COMMUNAUTAIRE', -- 'EQUIPEMENT_COMMUNAUTAIRE' | 'ASSOCIATION_LOCALE' | 'COMMUNE'
    commune VARCHAR(120) NOT NULL,
    pole_code VARCHAR(30) DEFAULT 'TECHNIQUE',
    structure_id UUID REFERENCES public.structures(id) ON DELETE SET NULL,
    actif BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. Table des Interventions Techniques & Agenda Partagé (Prévisionnel <-> Réalisé)
CREATE TABLE IF NOT EXISTS public.interventions_techniques (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    statut VARCHAR(25) NOT NULL DEFAULT 'REALISE', -- 'PREVISIONNEL' | 'REALISE' | 'ANNULE'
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

-- Index de performance pour l'agenda, le filtrage par année et le suivi par structure
CREATE INDEX IF NOT EXISTS idx_interventions_tech_annee_date
    ON public.interventions_techniques (annee, date_intervention DESC);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_statut
    ON public.interventions_techniques (statut);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_structure
    ON public.interventions_techniques (structure_id);

-- 5. S'assurer que le tarif AGENT_TECHNIQUE existe sur 2026 / 2027 / 2028
INSERT INTO public.types_prestations_nature (pole_gestionnaire, code, libelle, unite_mesure) VALUES
    ('BATIMENTS', 'AGENT_TECHNIQUE', 'Intervention agent technique régie (montage/manutention)', 'heure')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2028, 27.00 FROM public.types_prestations_nature WHERE code = 'AGENT_TECHNIQUE'
ON CONFLICT (type_prestation_id, annee_millesime) DO NOTHING;

-- 6. Politiques RLS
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
