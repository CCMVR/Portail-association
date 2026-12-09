-- ==============================================================================
-- MIGRATION SQL SUPABASE : MODULE SERVICES TECHNIQUES, INTERVENTIONS & AGENDA
-- Communauté de Communes Marches du Velay Rochebaron (CCMVR)
-- NOTE : Les tables et politiques RLS strictes sont désormais intégrées dans
-- `schema_supabase.sql` + `supabase_production_hardening.sql` +
-- `supabase_migration_v6_0_2_hardening.sql`. Ce fichier reste idempotent et sûr
-- (aucune politique `USING (true)` ni colonne `code_acces` en clair).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

INSERT INTO public.poles (code, libelle, email_referent) VALUES
    ('TECHNIQUE', 'Services Techniques & Régie Intercommunale', 'technique@ccmvr.fr')
ON CONFLICT (code) DO UPDATE SET libelle = EXCLUDED.libelle, email_referent = EXCLUDED.email_referent;

CREATE TABLE IF NOT EXISTS public.agents_techniques (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    prenom VARCHAR(100) NOT NULL,
    nom VARCHAR(100) NOT NULL,
    identifiant VARCHAR(80) UNIQUE NOT NULL,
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

CREATE INDEX IF NOT EXISTS idx_interventions_tech_annee_date
    ON public.interventions_techniques (annee, date_intervention DESC);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_statut
    ON public.interventions_techniques (statut);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_structure
    ON public.interventions_techniques (structure_id);

INSERT INTO public.types_prestations_nature (pole_gestionnaire, code, libelle, unite_mesure) VALUES
    ('BATIMENTS', 'AGENT_TECHNIQUE', 'Intervention agent technique régie (montage/manutention)', 'heure')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tarifs_millesimes (type_prestation_id, annee_millesime, tarif_unitaire_ht)
SELECT id, 2028, 27.00 FROM public.types_prestations_nature WHERE code = 'AGENT_TECHNIQUE'
ON CONFLICT (type_prestation_id, annee_millesime) DO NOTHING;

ALTER TABLE public.agents_techniques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipements_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interventions_techniques ENABLE ROW LEVEL SECURITY;
