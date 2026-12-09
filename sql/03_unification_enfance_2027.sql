-- ==============================================================================
-- MIGRATION SQL UNIFIÉE v6.0 — PORTAIL CCMVR + MODULE ENFANCE-JEUNESSE 2027
-- Script 100 % idempotent, non destructif et compatible production publique.
--
-- Objectifs :
--   1. Ajout du rôle 'elu' (Élus & Commission en lecture seule stricte)
--   2. Intégration des 8 tables demandesub2027_* dans la base du Portail Général
--   3. Liaison directe SIREN / structure_id <-> structures et portail_dossier_id <-> dossiers_subventions
--   4. Verrou optimiste anti-écrasement (updated_at) pour les structures multi-interlocuteurs
--   5. Pont atomique demandesub2027_sync_to_portail_dossier() + RPC authentifiées Portail
--   6. Politiques RLS multi-rôles (Admin, Pôle ENFANCE, Élus, Association) & Storage privé
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. HELPERS RÔLES & DROITS (SECURITY DEFINER, ZÉRO ÉCRITURE POUR 'elu')
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ccmvr_is_elu()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT COALESCE((SELECT role = 'elu' FROM public.profiles WHERE id = auth.uid() LIMIT 1), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.ccmvr_can_read_enfance_2027()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT role IN ('admin', 'elu') OR (role = 'pole_metier' AND pole_code = 'ENFANCE')
         FROM public.profiles WHERE id = auth.uid() LIMIT 1),
        FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.ccmvr_can_write_enfance_2027()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT role = 'admin' OR (role = 'pole_metier' AND pole_code = 'ENFANCE')
         FROM public.profiles WHERE id = auth.uid() LIMIT 1),
        FALSE
    );
$$;

-- Unification admin : s'appuie sur public.profiles (controle@ccmvr.fr & admin@ccmvr.fr)
CREATE OR REPLACE FUNCTION public.demandesub2027_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
    SELECT public.ccmvr_is_admin();
$$;

-- Assainissement éventuel du profil elus@ccmvr.fr s'il existe déjà dans public.profiles
UPDATE public.profiles
SET role = 'elu',
    pole_code = NULL,
    structure_id = NULL,
    nom_complet = COALESCE(nom_complet, 'Élus & Commission CCMVR'),
    updated_at = NOW()
WHERE lower(email) = 'elus@ccmvr.fr';

-- Politiques SELECT strictement en lecture seule pour le rôle 'elu' sur le Portail Général
DROP POLICY IF EXISTS "Structures_select_elu" ON public.structures;
CREATE POLICY "Structures_select_elu" ON public.structures
    FOR SELECT TO authenticated
    USING (public.ccmvr_is_elu());

DROP POLICY IF EXISTS "Dossiers_select_elu" ON public.dossiers_subventions;
CREATE POLICY "Dossiers_select_elu" ON public.dossiers_subventions
    FOR SELECT TO authenticated
    USING (public.ccmvr_is_elu() AND statut_workflow <> 'BROUILLON');

DROP POLICY IF EXISTS "Budgets_select_elu" ON public.budgets_exercices;
CREATE POLICY "Budgets_select_elu" ON public.budgets_exercices
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_elu()
        AND EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            WHERE d.id = dossier_id AND d.statut_workflow <> 'BROUILLON'
        )
    );

DROP POLICY IF EXISTS "Conventions_select_elu" ON public.conventions;
CREATE POLICY "Conventions_select_elu" ON public.conventions
    FOR SELECT TO authenticated
    USING (public.ccmvr_is_elu());

DROP POLICY IF EXISTS "Prestations_select_elu" ON public.prestations_nature_consommees;
CREATE POLICY "Prestations_select_elu" ON public.prestations_nature_consommees
    FOR SELECT TO authenticated
    USING (public.ccmvr_is_elu());

DROP POLICY IF EXISTS "Interventions_select_elu" ON public.interventions_techniques;
CREATE POLICY "Interventions_select_elu" ON public.interventions_techniques
    FOR SELECT TO authenticated
    USING (public.ccmvr_is_elu() AND statut = 'REALISE');

DROP POLICY IF EXISTS "Valeurs_select_elu" ON public.valeurs_criteres;
CREATE POLICY "Valeurs_select_elu" ON public.valeurs_criteres
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_elu()
        AND EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            WHERE d.id = dossier_id AND d.statut_workflow <> 'BROUILLON'
        )
    );

DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_staff()
            OR public.ccmvr_is_elu()
            OR EXISTS (
                SELECT 1 FROM public.dossiers_subventions d
                WHERE d.id::text = split_part(name, '/', 1)
                  AND d.structure_id = public.ccmvr_user_structure_id()
            )
        )
    );

-- ------------------------------------------------------------------------------
-- 2. FONCTIONS UTILITAIRES demandesub2027_
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.demandesub2027_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_gen_code_acces()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_len constant int := length(v_alphabet);
  v_bytes bytea := gen_random_bytes(8);
  v_res text := '';
  v_i int;
BEGIN
  FOR v_i IN 0..7 LOOP
    v_res := v_res || substr(v_alphabet, (get_byte(v_bytes, v_i) % v_len) + 1, 1);
  END LOOP;
  RETURN v_res;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. TABLES demandesub2027_* + COLONNES DE LIAISON PORTAIL
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.demandesub2027_associations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  siren text NOT NULL UNIQUE,
  siret_siege text,
  nom text NOT NULL,
  commune text,
  email_contact text,
  structure_id uuid REFERENCES public.structures(id) ON DELETE SET NULL,
  access_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  code_acces text NOT NULL DEFAULT public.demandesub2027_gen_code_acces(),
  created_by_self boolean NOT NULL DEFAULT false,
  is_verified boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_asso_siren_chk CHECK (siren ~ '^[0-9]{9}$')
);

ALTER TABLE public.demandesub2027_associations
  ADD COLUMN IF NOT EXISTS structure_id uuid REFERENCES public.structures(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS demandesub2027_idx_asso_siren
  ON public.demandesub2027_associations(siren);
CREATE INDEX IF NOT EXISTS demandesub2027_idx_asso_token
  ON public.demandesub2027_associations(access_token);
CREATE INDEX IF NOT EXISTS demandesub2027_idx_asso_structure_id
  ON public.demandesub2027_associations(structure_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_dossiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  association_id uuid NOT NULL REFERENCES public.demandesub2027_associations(id) ON DELETE CASCADE,
  annee_campagne integer NOT NULL DEFAULT 2027,
  parcours text NOT NULL DEFAULT 'en_ligne',
  statut text NOT NULL DEFAULT 'non_commence',
  declarant_nom text,
  nb_min_ca_statuts integer,
  nb_adherents integer,
  membres_ca jsonb NOT NULL DEFAULT '[]'::jsonb,
  membres_bureau jsonb NOT NULL DEFAULT '[]'::jsonb,
  subv_ccmvr_histo jsonb NOT NULL DEFAULT '{}'::jsonb,
  subvention_demandee_total numeric(12,2) NOT NULL DEFAULT 0,
  motivation_globale text,
  projet_asso_2026 text,
  projet_asso_2027 text,
  rh_globales jsonb NOT NULL DEFAULT '{}'::jsonb,
  commentaire_charges text,
  commentaire_recettes text,
  no_cr_n1 boolean NOT NULL DEFAULT false,
  no_bilan_n1 boolean NOT NULL DEFAULT false,
  declaration jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz,
  validated_at timestamptz,
  admin_notes text,
  admin_simulation_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  portail_dossier_id uuid REFERENCES public.dossiers_subventions(id) ON DELETE SET NULL,
  updated_by_email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_dossier_uniq UNIQUE (association_id, annee_campagne),
  CONSTRAINT demandesub2027_dossier_parcours_chk CHECK (parcours IN ('en_ligne', 'cerfa')),
  CONSTRAINT demandesub2027_dossier_statut_chk CHECK (statut IN ('non_commence', 'brouillon', 'soumis', 'a_corriger', 'valide'))
);

ALTER TABLE public.demandesub2027_dossiers
  ADD COLUMN IF NOT EXISTS portail_dossier_id uuid REFERENCES public.dossiers_subventions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by_email text;

CREATE INDEX IF NOT EXISTS demandesub2027_idx_dossiers_asso
  ON public.demandesub2027_dossiers(association_id);
CREATE INDEX IF NOT EXISTS demandesub2027_idx_dossiers_statut
  ON public.demandesub2027_dossiers(statut);
CREATE INDEX IF NOT EXISTS demandesub2027_idx_dossiers_portail
  ON public.demandesub2027_dossiers(portail_dossier_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.demandesub2027_dossiers(id) ON DELETE CASCADE,
  client_key text NOT NULL,
  ordre integer NOT NULL DEFAULT 0,
  type_service text NOT NULL,
  libelle text NOT NULL,
  sous_options jsonb NOT NULL DEFAULT '{}'::jsonb,
  subvention_demandee numeric(12,2) NOT NULL DEFAULT 0,
  motivation text,
  details_2026 jsonb NOT NULL DEFAULT '{}'::jsonb,
  details_2027 jsonb NOT NULL DEFAULT '{}'::jsonb,
  mode_ventilation text NOT NULL DEFAULT 'analytique_reel',
  pourcentage_cle numeric(5,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_services_uniq_key UNIQUE (dossier_id, client_key),
  CONSTRAINT demandesub2027_services_type_chk CHECK (
    type_service IN (
      'creche',
      'periscolaire_mms',
      'periscolaire_mercredi',
      'extrascolaire',
      'ados',
      'autre_caf',
      'classique'
    )
  ),
  CONSTRAINT demandesub2027_services_vent_chk CHECK (
    mode_ventilation IN ('analytique_reel', 'cle_pourcentage', 'mixte')
  )
);

CREATE INDEX IF NOT EXISTS demandesub2027_idx_services_dossier
  ON public.demandesub2027_services(dossier_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.demandesub2027_dossiers(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.demandesub2027_services(id) ON DELETE CASCADE,
  annee integer NOT NULL,
  total_60_61_62 numeric(12,2),
  c60212_fournitures numeric(12,2),
  c60214_alimentation numeric(12,2),
  c60635_petit_equip numeric(12,2),
  c611_prestations numeric(12,2),
  c6132_loyer numeric(12,2),
  c6135_loc_materiel numeric(12,2),
  c6156_maintenance numeric(12,2),
  c621_personnel_ext numeric(12,2),
  c622_honoraires numeric(12,2),
  c624_transport numeric(12,2),
  autres_60_61_62_saisi numeric(12,2),
  c63_impots numeric(12,2),
  c64_personnel numeric(12,2),
  c65_autres_gestion numeric(12,2),
  c66_financieres numeric(12,2),
  c67_exceptionnelles numeric(12,2),
  c68_dotations numeric(12,2),
  autres_charges_service numeric(12,2),
  heures_benevolat numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_charges_annee_chk CHECK (annee BETWEEN 2020 AND 2035)
);

CREATE UNIQUE INDEX IF NOT EXISTS demandesub2027_uidx_charges_global
  ON public.demandesub2027_charges(dossier_id, annee)
  WHERE service_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS demandesub2027_uidx_charges_service
  ON public.demandesub2027_charges(dossier_id, service_id, annee)
  WHERE service_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS demandesub2027_idx_charges_dossier
  ON public.demandesub2027_charges(dossier_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_recettes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.demandesub2027_dossiers(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.demandesub2027_services(id) ON DELETE CASCADE,
  annee integer NOT NULL,
  total_70_73 numeric(12,2),
  r70_familles numeric(12,2),
  r70_73_ps_caf numeric(12,2),
  r70_73_ctg_caf numeric(12,2),
  r70_75_cotisations numeric(12,2),
  total_74 numeric(12,2),
  r74_ccmvr numeric(12,2),
  r74_ajc numeric(12,2),
  r76_financiers numeric(12,2),
  r77_exceptionnels numeric(12,2),
  r78_reprises numeric(12,2),
  r79_transferts numeric(12,2),
  r75_autres numeric(12,2),
  autres_recettes_service numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_recettes_annee_chk CHECK (annee BETWEEN 2020 AND 2035)
);

CREATE UNIQUE INDEX IF NOT EXISTS demandesub2027_uidx_recettes_global
  ON public.demandesub2027_recettes(dossier_id, annee)
  WHERE service_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS demandesub2027_uidx_recettes_service
  ON public.demandesub2027_recettes(dossier_id, service_id, annee)
  WHERE service_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS demandesub2027_idx_recettes_dossier
  ON public.demandesub2027_recettes(dossier_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_bilan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.demandesub2027_dossiers(id) ON DELETE CASCADE,
  annee integer NOT NULL,
  actif_immobilise numeric(12,2),
  actif_circulant_total numeric(12,2),
  creances_clients numeric(12,2),
  disponibilites numeric(12,2),
  stock numeric(12,2),
  vmp numeric(12,2),
  charges_constatees_avance numeric(12,2),
  total_actif numeric(12,2),
  fonds_propres_total numeric(12,2),
  fonds_associatifs numeric(12,2),
  reserves numeric(12,2),
  report_a_nouveau numeric(12,2),
  resultat_exercice numeric(12,2),
  subventions_investissement numeric(12,2),
  fonds_dedies numeric(12,2),
  provisions numeric(12,2),
  dettes_total numeric(12,2),
  dettes_plus_1an numeric(12,2),
  dettes_moins_1an numeric(12,2),
  dettes_fournisseurs_fisc_soc numeric(12,2),
  produits_constates_avance numeric(12,2),
  total_passif numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_bilan_uniq UNIQUE (dossier_id, annee),
  CONSTRAINT demandesub2027_bilan_annee_chk CHECK (annee BETWEEN 2020 AND 2035)
);

CREATE INDEX IF NOT EXISTS demandesub2027_idx_bilan_dossier
  ON public.demandesub2027_bilan(dossier_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_historique_modifs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.demandesub2027_dossiers(id) ON DELETE CASCADE,
  table_cible text NOT NULL,
  annee integer NOT NULL,
  champ text NOT NULL,
  service_libelle text,
  ancienne_valeur text,
  nouvelle_valeur text,
  motif text NOT NULL,
  auteur text NOT NULL DEFAULT 'association',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS demandesub2027_idx_histo_dossier
  ON public.demandesub2027_historique_modifs(dossier_id);

CREATE TABLE IF NOT EXISTS public.demandesub2027_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.demandesub2027_dossiers(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demandesub2027_docs_type_chk CHECK (doc_type IN ('rib', 'cerfa', 'autre')),
  CONSTRAINT demandesub2027_docs_size_chk CHECK (size_bytes > 0 AND size_bytes <= 3145728)
);

CREATE INDEX IF NOT EXISTS demandesub2027_idx_docs_dossier
  ON public.demandesub2027_documents(dossier_id);

-- Triggers updated_at
DROP TRIGGER IF EXISTS demandesub2027_trg_asso_updated_at ON public.demandesub2027_associations;
CREATE TRIGGER demandesub2027_trg_asso_updated_at
  BEFORE UPDATE ON public.demandesub2027_associations
  FOR EACH ROW EXECUTE FUNCTION public.demandesub2027_set_updated_at();

DROP TRIGGER IF EXISTS demandesub2027_trg_dossiers_updated_at ON public.demandesub2027_dossiers;
CREATE TRIGGER demandesub2027_trg_dossiers_updated_at
  BEFORE UPDATE ON public.demandesub2027_dossiers
  FOR EACH ROW EXECUTE FUNCTION public.demandesub2027_set_updated_at();

DROP TRIGGER IF EXISTS demandesub2027_trg_services_updated_at ON public.demandesub2027_services;
CREATE TRIGGER demandesub2027_trg_services_updated_at
  BEFORE UPDATE ON public.demandesub2027_services
  FOR EACH ROW EXECUTE FUNCTION public.demandesub2027_set_updated_at();

DROP TRIGGER IF EXISTS demandesub2027_trg_charges_updated_at ON public.demandesub2027_charges;
CREATE TRIGGER demandesub2027_trg_charges_updated_at
  BEFORE UPDATE ON public.demandesub2027_charges
  FOR EACH ROW EXECUTE FUNCTION public.demandesub2027_set_updated_at();

DROP TRIGGER IF EXISTS demandesub2027_trg_recettes_updated_at ON public.demandesub2027_recettes;
CREATE TRIGGER demandesub2027_trg_recettes_updated_at
  BEFORE UPDATE ON public.demandesub2027_recettes
  FOR EACH ROW EXECUTE FUNCTION public.demandesub2027_set_updated_at();

DROP TRIGGER IF EXISTS demandesub2027_trg_bilan_updated_at ON public.demandesub2027_bilan;
CREATE TRIGGER demandesub2027_trg_bilan_updated_at
  BEFORE UPDATE ON public.demandesub2027_bilan
  FOR EACH ROW EXECUTE FUNCTION public.demandesub2027_set_updated_at();

-- ------------------------------------------------------------------------------
-- 4. RLS STRICT MULTI-RÔLES SUR LES 8 TABLES demandesub2027_*
-- ------------------------------------------------------------------------------

ALTER TABLE public.demandesub2027_associations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_dossiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_recettes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_bilan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_historique_modifs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandesub2027_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.demandesub2027_associations FROM anon;
REVOKE ALL ON public.demandesub2027_dossiers FROM anon;
REVOKE ALL ON public.demandesub2027_services FROM anon;
REVOKE ALL ON public.demandesub2027_charges FROM anon;
REVOKE ALL ON public.demandesub2027_recettes FROM anon;
REVOKE ALL ON public.demandesub2027_bilan FROM anon;
REVOKE ALL ON public.demandesub2027_historique_modifs FROM anon;
REVOKE ALL ON public.demandesub2027_documents FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_associations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_dossiers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_services TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_charges TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_recettes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_bilan TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_historique_modifs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demandesub2027_documents TO authenticated;

-- Admin : accès complet
DROP POLICY IF EXISTS demandesub2027_admin_all_asso ON public.demandesub2027_associations;
CREATE POLICY demandesub2027_admin_all_asso ON public.demandesub2027_associations
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_dossiers ON public.demandesub2027_dossiers;
CREATE POLICY demandesub2027_admin_all_dossiers ON public.demandesub2027_dossiers
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_services ON public.demandesub2027_services;
CREATE POLICY demandesub2027_admin_all_services ON public.demandesub2027_services
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_charges ON public.demandesub2027_charges;
CREATE POLICY demandesub2027_admin_all_charges ON public.demandesub2027_charges
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_recettes ON public.demandesub2027_recettes;
CREATE POLICY demandesub2027_admin_all_recettes ON public.demandesub2027_recettes
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_bilan ON public.demandesub2027_bilan;
CREATE POLICY demandesub2027_admin_all_bilan ON public.demandesub2027_bilan
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_histo ON public.demandesub2027_historique_modifs;
CREATE POLICY demandesub2027_admin_all_histo ON public.demandesub2027_historique_modifs
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS demandesub2027_admin_all_docs ON public.demandesub2027_documents;
CREATE POLICY demandesub2027_admin_all_docs ON public.demandesub2027_documents
  FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

-- Lecture seule multi-rôles : Admin + Pôle ENFANCE + Élus (elu)
DROP POLICY IF EXISTS demandesub2027_staff_select_asso ON public.demandesub2027_associations;
CREATE POLICY demandesub2027_staff_select_asso ON public.demandesub2027_associations
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_dossiers ON public.demandesub2027_dossiers;
CREATE POLICY demandesub2027_staff_select_dossiers ON public.demandesub2027_dossiers
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_services ON public.demandesub2027_services;
CREATE POLICY demandesub2027_staff_select_services ON public.demandesub2027_services
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_charges ON public.demandesub2027_charges;
CREATE POLICY demandesub2027_staff_select_charges ON public.demandesub2027_charges
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_recettes ON public.demandesub2027_recettes;
CREATE POLICY demandesub2027_staff_select_recettes ON public.demandesub2027_recettes
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_bilan ON public.demandesub2027_bilan;
CREATE POLICY demandesub2027_staff_select_bilan ON public.demandesub2027_bilan
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_histo ON public.demandesub2027_historique_modifs;
CREATE POLICY demandesub2027_staff_select_histo ON public.demandesub2027_historique_modifs
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_docs ON public.demandesub2027_documents;
CREATE POLICY demandesub2027_staff_select_docs ON public.demandesub2027_documents
  FOR SELECT TO authenticated USING (public.ccmvr_can_read_enfance_2027());

-- Écriture ciblée pour le Pôle ENFANCE (arbitrages, notes internes, vérification fiche, sans DELETE)
DROP POLICY IF EXISTS demandesub2027_enfance_update_dossiers ON public.demandesub2027_dossiers;
CREATE POLICY demandesub2027_enfance_update_dossiers ON public.demandesub2027_dossiers
  FOR UPDATE TO authenticated
  USING (public.ccmvr_can_write_enfance_2027())
  WITH CHECK (public.ccmvr_can_write_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_enfance_update_asso ON public.demandesub2027_associations;
CREATE POLICY demandesub2027_enfance_update_asso ON public.demandesub2027_associations
  FOR UPDATE TO authenticated
  USING (public.ccmvr_can_write_enfance_2027())
  WITH CHECK (public.ccmvr_can_write_enfance_2027());

-- ------------------------------------------------------------------------------
-- 5. FONCTIONS INTERNES DE RÉSOLUTION, SÉCURITÉ & PONT ATOMIQUE PORTAIL
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.demandesub2027_is_valid_upload_token(p_token text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.demandesub2027_associations a
    JOIN public.demandesub2027_dossiers d
      ON d.association_id = a.id AND d.annee_campagne = 2027
    WHERE a.access_token = coalesce(p_token, '')
      AND d.statut IN ('non_commence', 'brouillon', 'a_corriger')
  );
$$;

-- Helper interne : résout ou initialise la fiche demandesub2027_associations + dossier 2027
-- à partir de la session Supabase Auth du Portail (Association ou Admin en Supervision).
CREATE OR REPLACE FUNCTION public.demandesub2027_resolve_auth_association(p_structure_id uuid DEFAULT NULL)
RETURNS public.demandesub2027_associations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_role text;
  v_structure_id uuid;
  v_struct public.structures%ROWTYPE;
  v_siren text;
  v_siret text;
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise sur le Portail CCMVR.';
  END IF;

  v_role := public.ccmvr_user_role();
  IF public.ccmvr_is_admin() AND p_structure_id IS NOT NULL THEN
    v_structure_id := p_structure_id;
  ELSIF v_role = 'association' THEN
    v_structure_id := public.ccmvr_user_structure_id();
  ELSIF public.ccmvr_can_write_enfance_2027() AND p_structure_id IS NOT NULL THEN
    v_structure_id := p_structure_id;
  ELSE
    RAISE EXCEPTION 'Accès refusé à l''espace de saisie association.';
  END IF;

  IF v_structure_id IS NULL THEN
    RAISE EXCEPTION 'Aucune structure associative rattachée à ce compte.';
  END IF;

  SELECT * INTO v_struct
  FROM public.structures
  WHERE id = v_structure_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Structure introuvable dans l''annuaire du Portail.';
  END IF;

  v_siret := regexp_replace(coalesce(v_struct.siret, ''), '\D', '', 'g');
  IF length(v_siret) >= 9 THEN
    v_siren := left(v_siret, 9);
  ELSE
    RAISE EXCEPTION 'Le numéro SIRET/SIREN de cette structure est invalide.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE structure_id = v_structure_id
     OR siren = v_siren
  ORDER BY (structure_id = v_structure_id) DESC
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.demandesub2027_associations (
      siren, siret_siege, nom, commune, email_contact, structure_id, created_by_self, is_verified
    )
    VALUES (
      v_siren,
      CASE WHEN length(v_siret) = 14 THEN v_siret ELSE NULL END,
      coalesce(NULLIF(trim(v_struct.nom_officiel), ''), 'Association ' || v_siren),
      NULLIF(trim(coalesce(v_struct.ville, '')), ''),
      NULLIF(lower(trim(coalesce(v_struct.email_contact, ''))), ''),
      v_structure_id,
      false,
      true
    )
    RETURNING * INTO v_asso;
  ELSIF v_asso.structure_id IS NULL THEN
    UPDATE public.demandesub2027_associations
    SET structure_id = v_structure_id
    WHERE id = v_asso.id
    RETURNING * INTO v_asso;
  END IF;

  SELECT id INTO v_dossier_id
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id AND annee_campagne = 2027;

  IF NOT FOUND THEN
    INSERT INTO public.demandesub2027_dossiers (
      association_id, annee_campagne, parcours, statut
    )
    VALUES (
      v_asso.id, 2027, 'en_ligne', 'non_commence'
    )
    RETURNING id INTO v_dossier_id;
  END IF;

  RETURN v_asso;
END;
$$;

-- Pont atomique vers dossiers_subventions + budgets_exercices du Portail Général
CREATE OR REPLACE FUNCTION public.demandesub2027_sync_to_portail_dossier(
  p_enfance_dossier_id uuid,
  p_force_statut text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_dos public.demandesub2027_dossiers%ROWTYPE;
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_pole_id uuid;
  v_structure_id uuid;
  v_portail_id uuid;
  v_existing_wf text;
  v_existing_notes text;
  v_target_wf text;
  v_merged_notes text;
  v_services_txt text;
  v_intitule text;
  v_code_hex text;
  v_notes_json text;
  v_desc text;
  v_chg public.demandesub2027_charges%ROWTYPE;
  v_rec public.demandesub2027_recettes%ROWTYPE;
  v_bil public.demandesub2027_bilan%ROWTYPE;
  v_tot_chg numeric(12,2) := 0;
  v_tot_prod numeric(12,2) := 0;
  v_treso numeric(12,2) := 0;
  v_treso_mois numeric(5,2) := 0;
  v_dep_pub numeric(5,2) := 0;
  v_dep_ccmvr numeric(5,2) := 0;
  v_frng numeric(12,2) := 0;
  v_caf numeric(12,2) := 0;
  v_is_staff boolean := public.ccmvr_can_write_enfance_2027();
BEGIN
  SELECT * INTO v_dos
  FROM public.demandesub2027_dossiers
  WHERE id = p_enfance_dossier_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dossier Enfance-Jeunesse introuvable.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE id = v_dos.association_id;

  SELECT id INTO v_pole_id
  FROM public.poles
  WHERE code = 'ENFANCE'
  LIMIT 1;

  IF v_pole_id IS NULL THEN
    RAISE EXCEPTION 'Pôle ENFANCE introuvable dans public.poles.';
  END IF;

  -- Résoudre ou créer la fiche public.structures correspondante
  v_structure_id := v_asso.structure_id;
  IF v_structure_id IS NULL THEN
    SELECT id INTO v_structure_id
    FROM public.structures
    WHERE left(regexp_replace(coalesce(siret, ''), '\D', '', 'g'), 9) = v_asso.siren
    LIMIT 1;
  END IF;

  IF v_structure_id IS NULL THEN
    INSERT INTO public.structures (
      siret, nom_officiel, ville, email_contact, representant_nom
    )
    VALUES (
      coalesce(NULLIF(v_asso.siret_siege, ''), v_asso.siren || '00000'),
      v_asso.nom,
      v_asso.commune,
      coalesce(NULLIF(v_asso.email_contact, ''), 'contact+' || v_asso.siren || '@association.local'),
      v_dos.declarant_nom
    )
    RETURNING id INTO v_structure_id;
  END IF;

  IF v_asso.structure_id IS DISTINCT FROM v_structure_id THEN
    UPDATE public.demandesub2027_associations
    SET structure_id = v_structure_id
    WHERE id = v_asso.id;
  END IF;

  -- Libellé synthétique des services
  SELECT string_agg(s.libelle || ' (' || coalesce(round(s.subvention_demandee, 0)::text, '0') || ' €)', ' • ' ORDER BY s.ordre, s.created_at)
  INTO v_services_txt
  FROM public.demandesub2027_services s
  WHERE s.dossier_id = v_dos.id;

  IF v_services_txt IS NULL OR length(trim(v_services_txt)) = 0 THEN
    IF v_dos.parcours = 'cerfa' THEN
      v_services_txt := 'Dépôt CERFA 12156*06 (Hors conventionnement CAF)';
    ELSE
      v_services_txt := 'Fonctionnement général Enfance-Jeunesse & Solidarités';
    END IF;
  END IF;

  v_intitule := left('Fonctionnement 2027 — ' || v_services_txt, 250);
  v_desc := trim(coalesce(v_dos.motivation_globale, '') || E'\n\nServices déclarés : ' || v_services_txt);

  v_notes_json := jsonb_build_object(
    'notes', '',
    'commentaire_association', '',
    'description_projet', v_desc,
    'motivation_demande', coalesce(v_dos.motivation_globale, v_services_txt),
    'nature_demande', 'MONETAIRE',
    'nature_categories', jsonb_build_array(),
    'statut_nature', 'SANS_OBJET',
    'enfance_2027_dossier_id', v_dos.id,
    'enfance_2027_siren', v_asso.siren,
    'enfance_2027_parcours', v_dos.parcours
  )::text;

  -- Vérifier s'il existe déjà un dossier Portail lié
  v_portail_id := v_dos.portail_dossier_id;
  IF v_portail_id IS NOT NULL THEN
    SELECT statut_workflow, notes_internes_pole INTO v_existing_wf, v_existing_notes
    FROM public.dossiers_subventions
    WHERE id = v_portail_id;

    IF NOT FOUND THEN
      v_portail_id := NULL;
      v_existing_wf := NULL;
      v_existing_notes := NULL;
    END IF;
  END IF;

  IF v_portail_id IS NULL THEN
    v_code_hex := 'EJ27-' || upper(substr(md5(v_dos.id::text), 1, 5));
    v_target_wf := CASE
      WHEN p_force_statut IS NOT NULL AND v_is_staff THEN p_force_statut
      WHEN v_dos.statut IN ('soumis', 'valide') THEN 'DEPOSE'
      ELSE 'BROUILLON'
    END;

    INSERT INTO public.dossiers_subventions (
      code_hex, structure_id, pole_id, annee, intitule_projet, montant_demande,
      statut_workflow, notes_internes_pole, date_depot, nature_demande,
      description_projet, motivation_demande
    )
    VALUES (
      v_code_hex, v_structure_id, v_pole_id, 2027, v_intitule, coalesce(v_dos.subvention_demandee_total, 0),
      v_target_wf, v_notes_json, coalesce(v_dos.submitted_at, NOW()), 'MONETAIRE',
      v_desc, coalesce(v_dos.motivation_globale, v_services_txt)
    )
    ON CONFLICT (code_hex) DO UPDATE SET
      intitule_projet = EXCLUDED.intitule_projet,
      montant_demande = EXCLUDED.montant_demande,
      description_projet = EXCLUDED.description_projet,
      motivation_demande = EXCLUDED.motivation_demande,
      updated_at = NOW()
    RETURNING id INTO v_portail_id;

    UPDATE public.demandesub2027_dossiers
    SET portail_dossier_id = v_portail_id
    WHERE id = v_dos.id;
  ELSE
    -- Respect strict du trigger trg_guard_dossier_association_write côté association :
    -- ne mettre à jour dossiers_subventions que si l'utilisateur est staff OU si le workflow
    -- est encore dans un état modifiable par l'association (BROUILLON / INCOMPLET / RETOUR_INCOMPLET_SOUMIS).
    IF v_is_staff OR v_existing_wf IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS') THEN
      IF p_force_statut IS NOT NULL AND v_is_staff THEN
        v_target_wf := p_force_statut;
      ELSIF v_existing_wf = 'INCOMPLET' THEN
        v_target_wf := 'RETOUR_INCOMPLET_SOUMIS';
      ELSIF v_existing_wf IS NOT NULL AND v_existing_wf NOT IN ('BROUILLON', 'INCOMPLET') THEN
        -- Ne jamais rétrograder un dossier déjà engagé dans le circuit (DEPOSE, VISE_CDG, VALIDE_COMMISSION, VOTE_CONSEIL...)
        v_target_wf := v_existing_wf;
      ELSIF v_dos.statut IN ('soumis', 'valide') THEN
        v_target_wf := 'DEPOSE';
      ELSE
        v_target_wf := v_existing_wf;
      END IF;

      -- Fusionner les métadonnées Enfance 2027 avec les éventuelles notes déjà saisies sur le Portail
      v_merged_notes := v_notes_json;
      IF v_existing_notes IS NOT NULL AND left(trim(v_existing_notes), 1) = '{' THEN
        BEGIN
          v_merged_notes := (
            v_existing_notes::jsonb
            || jsonb_build_object(
              'enfance_2027_dossier_id', v_dos.id,
              'enfance_2027_siren', v_asso.siren,
              'enfance_2027_parcours', v_dos.parcours,
              'description_projet', v_desc,
              'motivation_demande', coalesce(v_dos.motivation_globale, v_services_txt)
            )
          )::text;
        EXCEPTION WHEN OTHERS THEN
          v_merged_notes := v_notes_json;
        END;
      END IF;

      UPDATE public.dossiers_subventions
      SET
        intitule_projet = v_intitule,
        montant_demande = coalesce(v_dos.subvention_demandee_total, 0),
        statut_workflow = v_target_wf,
        notes_internes_pole = v_merged_notes,
        description_projet = v_desc,
        motivation_demande = coalesce(v_dos.motivation_globale, v_services_txt),
        date_depot = coalesce(date_depot, v_dos.submitted_at, NOW()),
        updated_at = NOW()
      WHERE id = v_portail_id;
    END IF;
  END IF;

  -- Synchroniser également budgets_exercices pour le Cockpit 360° et les Élus
  SELECT * INTO v_chg FROM public.demandesub2027_charges
  WHERE dossier_id = v_dos.id AND service_id IS NULL AND annee = 2027 LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_chg FROM public.demandesub2027_charges
    WHERE dossier_id = v_dos.id AND service_id IS NULL AND annee = 2026 LIMIT 1;
  END IF;

  SELECT * INTO v_rec FROM public.demandesub2027_recettes
  WHERE dossier_id = v_dos.id AND service_id IS NULL AND annee = 2027 LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_rec FROM public.demandesub2027_recettes
    WHERE dossier_id = v_dos.id AND service_id IS NULL AND annee = 2026 LIMIT 1;
  END IF;

  SELECT * INTO v_bil FROM public.demandesub2027_bilan
  WHERE dossier_id = v_dos.id AND annee = 2026 LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_bil FROM public.demandesub2027_bilan
    WHERE dossier_id = v_dos.id AND annee = 2025 LIMIT 1;
  END IF;

  v_tot_chg := coalesce(v_chg.total_60_61_62, 0) + coalesce(v_chg.c63_impots, 0) + coalesce(v_chg.c64_personnel, 0)
             + coalesce(v_chg.c65_autres_gestion, 0) + coalesce(v_chg.c66_financieres, 0)
             + coalesce(v_chg.c67_exceptionnelles, 0) + coalesce(v_chg.c68_dotations, 0);
  v_tot_prod := coalesce(v_rec.total_70_73, 0) + coalesce(v_rec.total_74, 0) + coalesce(v_rec.r76_financiers, 0)
              + coalesce(v_rec.r77_exceptionnels, 0) + coalesce(v_rec.r78_reprises, 0)
              + coalesce(v_rec.r79_transferts, 0) + coalesce(v_rec.r75_autres, 0);
  v_treso := coalesce(v_bil.disponibilites, 0) + coalesce(v_bil.vmp, 0);
  v_frng := coalesce(v_bil.fonds_propres_total, 0) + coalesce(v_bil.fonds_dedies, 0) + coalesce(v_bil.provisions, 0)
          + coalesce(v_bil.dettes_plus_1an, 0) - coalesce(v_bil.actif_immobilise, 0);
  v_caf := (v_tot_prod - v_tot_chg) + coalesce(v_chg.c68_dotations, 0) - coalesce(v_rec.r78_reprises, 0);

  IF (v_tot_chg - coalesce(v_chg.c68_dotations, 0)) > 0 THEN
    v_treso_mois := round((v_treso / ((v_tot_chg - coalesce(v_chg.c68_dotations, 0)) / 12.0))::numeric, 2);
  END IF;
  IF v_tot_prod > 0 THEN
    v_dep_pub := round(((coalesce(v_rec.total_74, 0) / v_tot_prod) * 100.0)::numeric, 2);
    v_dep_ccmvr := round(((coalesce(v_dos.subvention_demandee_total, 0) / v_tot_prod) * 100.0)::numeric, 2);
  END IF;

  INSERT INTO public.budgets_exercices (
    dossier_id, annee, type_formulaire, total_charges, total_produits,
    charges_personnel, achats_charges_externes, subventions_publiques_total,
    subvention_ccmvr_demandee, cotisations, tresorerie_banque, fonds_propres_reserves,
    actif_circulant, dettes_court_terme, frng_calcule, tresorerie_mois_charges,
    taux_dependance_publique, taux_dependance_ccmvr, caf_calculee,
    alerte_tresorerie_surplus, alerte_continuite_fragile
  )
  VALUES (
    v_portail_id, 2027, 'ANALYTIQUE', v_tot_chg, v_tot_prod,
    coalesce(v_chg.c64_personnel, 0), coalesce(v_chg.total_60_61_62, 0), coalesce(v_rec.total_74, 0),
    coalesce(v_dos.subvention_demandee_total, 0), coalesce(v_rec.r70_75_cotisations, 0), v_treso, coalesce(v_bil.fonds_propres_total, 0),
    coalesce(v_bil.actif_circulant_total, 0), coalesce(v_bil.dettes_moins_1an, 0), v_frng, v_treso_mois,
    v_dep_pub, v_dep_ccmvr, v_caf,
    (v_treso_mois > 5.0), (v_frng < 0 AND v_treso_mois < 3.0)
  )
  ON CONFLICT (dossier_id) DO UPDATE SET
    total_charges = EXCLUDED.total_charges,
    total_produits = EXCLUDED.total_produits,
    charges_personnel = EXCLUDED.charges_personnel,
    achats_charges_externes = EXCLUDED.achats_charges_externes,
    subventions_publiques_total = EXCLUDED.subventions_publiques_total,
    subvention_ccmvr_demandee = EXCLUDED.subvention_ccmvr_demandee,
    cotisations = EXCLUDED.cotisations,
    tresorerie_banque = EXCLUDED.tresorerie_banque,
    fonds_propres_reserves = EXCLUDED.fonds_propres_reserves,
    actif_circulant = EXCLUDED.actif_circulant,
    dettes_court_terme = EXCLUDED.dettes_court_terme,
    frng_calcule = EXCLUDED.frng_calcule,
    tresorerie_mois_charges = EXCLUDED.tresorerie_mois_charges,
    taux_dependance_publique = EXCLUDED.taux_dependance_publique,
    taux_dependance_ccmvr = EXCLUDED.taux_dependance_ccmvr,
    caf_calculee = EXCLUDED.caf_calculee,
    alerte_tresorerie_surplus = EXCLUDED.alerte_tresorerie_surplus,
    alerte_continuite_fragile = EXCLUDED.alerte_continuite_fragile;

  RETURN v_portail_id;
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. RPC INTERNE PARTAGÉE DE LECTURE / SAUVEGARDE (AVEC VERROU OPTIMISTE)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.demandesub2027_build_dossier_json(p_asso_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
BEGIN
  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE id = p_asso_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Association introuvable.';
  END IF;

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id
    AND annee_campagne = 2027;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun dossier 2027 trouvé pour cette association.';
  END IF;

  RETURN jsonb_build_object(
    'association', jsonb_build_object(
      'id', v_asso.id,
      'structure_id', v_asso.structure_id,
      'siren', v_asso.siren,
      'siret_siege', v_asso.siret_siege,
      'nom', v_asso.nom,
      'commune', v_asso.commune,
      'email_contact', v_asso.email_contact,
      'created_by_self', v_asso.created_by_self,
      'is_verified', v_asso.is_verified
    ),
    'dossier', jsonb_build_object(
      'id', v_dossier.id,
      'portail_dossier_id', v_dossier.portail_dossier_id,
      'annee_campagne', v_dossier.annee_campagne,
      'parcours', v_dossier.parcours,
      'statut', v_dossier.statut,
      'declarant_nom', v_dossier.declarant_nom,
      'nb_min_ca_statuts', v_dossier.nb_min_ca_statuts,
      'nb_adherents', v_dossier.nb_adherents,
      'membres_ca', v_dossier.membres_ca,
      'membres_bureau', v_dossier.membres_bureau,
      'subv_ccmvr_histo', v_dossier.subv_ccmvr_histo,
      'subvention_demandee_total', v_dossier.subvention_demandee_total,
      'motivation_globale', v_dossier.motivation_globale,
      'projet_asso_2026', v_dossier.projet_asso_2026,
      'projet_asso_2027', v_dossier.projet_asso_2027,
      'rh_globales', v_dossier.rh_globales,
      'commentaire_charges', v_dossier.commentaire_charges,
      'commentaire_recettes', v_dossier.commentaire_recettes,
      'no_cr_n1', v_dossier.no_cr_n1,
      'no_bilan_n1', v_dossier.no_bilan_n1,
      'declaration', v_dossier.declaration,
      'submitted_at', v_dossier.submitted_at,
      'validated_at', v_dossier.validated_at,
      'updated_by_email', v_dossier.updated_by_email,
      'updated_at', v_dossier.updated_at
    ),
    'services', COALESCE((
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.ordre, s.created_at)
      FROM public.demandesub2027_services s
      WHERE s.dossier_id = v_dossier.id
    ), '[]'::jsonb),
    'charges', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(c) || jsonb_build_object('service_client_key', s.client_key)
        ORDER BY c.service_id NULLS FIRST, c.annee DESC
      )
      FROM public.demandesub2027_charges c
      LEFT JOIN public.demandesub2027_services s ON s.id = c.service_id
      WHERE c.dossier_id = v_dossier.id
    ), '[]'::jsonb),
    'recettes', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(r) || jsonb_build_object('service_client_key', s.client_key)
        ORDER BY r.service_id NULLS FIRST, r.annee DESC
      )
      FROM public.demandesub2027_recettes r
      LEFT JOIN public.demandesub2027_services s ON s.id = r.service_id
      WHERE r.dossier_id = v_dossier.id
    ), '[]'::jsonb),
    'bilan', COALESCE((
      SELECT jsonb_agg(to_jsonb(b) ORDER BY b.annee DESC)
      FROM public.demandesub2027_bilan b
      WHERE b.dossier_id = v_dossier.id
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', doc.id,
          'doc_type', doc.doc_type,
          'file_name', doc.file_name,
          'mime_type', doc.mime_type,
          'size_bytes', doc.size_bytes,
          'uploaded_at', doc.uploaded_at
        )
        ORDER BY doc.uploaded_at DESC
      )
      FROM public.demandesub2027_documents doc
      WHERE doc.dossier_id = v_dossier.id
    ), '[]'::jsonb),
    'historique_modifs', COALESCE((
      SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC)
      FROM public.demandesub2027_historique_modifs h
      WHERE h.dossier_id = v_dossier.id
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_save_dossier_internal(
  p_asso_id uuid,
  p_payload jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
  v_asso_json jsonb := coalesce(p_payload->'association', '{}'::jsonb);
  v_dos_json jsonb := coalesce(p_payload->'dossier', '{}'::jsonb);
  v_parcours text;
  v_item jsonb;
  v_keys text[] := ARRAY[]::text[];
  v_service_id uuid;
  v_client_key text;
  v_annee integer;
  v_subv_total numeric(12,2);
  v_service_count integer;
  v_caller_email text := NULLIF(lower(coalesce(auth.jwt() ->> 'email', '')), '');
BEGIN
  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE id = p_asso_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Association introuvable.';
  END IF;

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id
    AND annee_campagne = 2027
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun dossier 2027 trouvé pour cette association.';
  END IF;

  IF v_dossier.statut NOT IN ('non_commence', 'brouillon', 'a_corriger') THEN
    RAISE EXCEPTION 'Ce dossier est verrouillé (statut : %) et ne peut plus être modifié.', v_dossier.statut;
  END IF;

  -- Verrou optimiste anti-écrasement (tolérance 2 secondes)
  IF p_expected_updated_at IS NOT NULL
     AND v_dossier.updated_at > (p_expected_updated_at + interval '2 seconds') THEN
    RAISE EXCEPTION 'CONFLICT_UPDATED_AT: Ce dossier a été modifié entre-temps (%). Rechargez pour récupérer la dernière version.',
      coalesce(v_dossier.updated_by_email, 'un autre membre de l''association');
  END IF;

  -- 1) Mise à jour identité association
  IF p_payload ? 'association' THEN
    UPDATE public.demandesub2027_associations
    SET
      siret_siege = CASE
        WHEN v_asso_json ? 'siret_siege' THEN NULLIF(regexp_replace(coalesce(v_asso_json->>'siret_siege', ''), '\D', '', 'g'), '')
        ELSE siret_siege
      END,
      nom = CASE
        WHEN v_asso_json ? 'nom' AND length(trim(coalesce(v_asso_json->>'nom', ''))) > 0 THEN trim(v_asso_json->>'nom')
        ELSE nom
      END,
      commune = CASE
        WHEN v_asso_json ? 'commune' THEN NULLIF(trim(coalesce(v_asso_json->>'commune', '')), '')
        ELSE commune
      END,
      email_contact = CASE
        WHEN v_asso_json ? 'email_contact' THEN NULLIF(lower(trim(coalesce(v_asso_json->>'email_contact', ''))), '')
        ELSE email_contact
      END
    WHERE id = v_asso.id;
  END IF;

  -- 2) Mise à jour des champs du dossier
  v_parcours := coalesce(NULLIF(v_dos_json->>'parcours', ''), v_dossier.parcours);
  IF v_parcours NOT IN ('en_ligne', 'cerfa') THEN
    v_parcours := v_dossier.parcours;
  END IF;

  UPDATE public.demandesub2027_dossiers
  SET
    parcours = v_parcours,
    statut = CASE WHEN statut = 'non_commence' THEN 'brouillon' ELSE statut END,
    declarant_nom = CASE WHEN v_dos_json ? 'declarant_nom' THEN NULLIF(trim(coalesce(v_dos_json->>'declarant_nom', '')), '') ELSE declarant_nom END,
    nb_min_ca_statuts = CASE WHEN v_dos_json ? 'nb_min_ca_statuts' THEN NULLIF(v_dos_json->>'nb_min_ca_statuts', '')::integer ELSE nb_min_ca_statuts END,
    nb_adherents = CASE WHEN v_dos_json ? 'nb_adherents' THEN NULLIF(v_dos_json->>'nb_adherents', '')::integer ELSE nb_adherents END,
    membres_ca = CASE WHEN v_dos_json ? 'membres_ca' THEN coalesce(v_dos_json->'membres_ca', '[]'::jsonb) ELSE membres_ca END,
    membres_bureau = CASE WHEN v_dos_json ? 'membres_bureau' THEN coalesce(v_dos_json->'membres_bureau', '[]'::jsonb) ELSE membres_bureau END,
    subv_ccmvr_histo = CASE WHEN v_dos_json ? 'subv_ccmvr_histo' THEN coalesce(v_dos_json->'subv_ccmvr_histo', '{}'::jsonb) ELSE subv_ccmvr_histo END,
    subvention_demandee_total = CASE WHEN v_dos_json ? 'subvention_demandee_total' THEN coalesce(NULLIF(v_dos_json->>'subvention_demandee_total', '')::numeric(12,2), 0) ELSE subvention_demandee_total END,
    motivation_globale = CASE WHEN v_dos_json ? 'motivation_globale' THEN v_dos_json->>'motivation_globale' ELSE motivation_globale END,
    projet_asso_2026 = CASE WHEN v_dos_json ? 'projet_asso_2026' THEN v_dos_json->>'projet_asso_2026' ELSE projet_asso_2026 END,
    projet_asso_2027 = CASE WHEN v_dos_json ? 'projet_asso_2027' THEN v_dos_json->>'projet_asso_2027' ELSE projet_asso_2027 END,
    rh_globales = CASE WHEN v_dos_json ? 'rh_globales' THEN coalesce(v_dos_json->'rh_globales', '{}'::jsonb) ELSE rh_globales END,
    commentaire_charges = CASE WHEN v_dos_json ? 'commentaire_charges' THEN v_dos_json->>'commentaire_charges' ELSE commentaire_charges END,
    commentaire_recettes = CASE WHEN v_dos_json ? 'commentaire_recettes' THEN v_dos_json->>'commentaire_recettes' ELSE commentaire_recettes END,
    no_cr_n1 = CASE WHEN v_dos_json ? 'no_cr_n1' THEN coalesce((v_dos_json->>'no_cr_n1')::boolean, false) ELSE no_cr_n1 END,
    no_bilan_n1 = CASE WHEN v_dos_json ? 'no_bilan_n1' THEN coalesce((v_dos_json->>'no_bilan_n1')::boolean, false) ELSE no_bilan_n1 END,
    declaration = CASE WHEN v_dos_json ? 'declaration' THEN coalesce(v_dos_json->'declaration', '{}'::jsonb) ELSE declaration END,
    updated_by_email = coalesce(v_caller_email, updated_by_email, 'association')
  WHERE id = v_dossier.id;

  -- 3) Synchronisation des services
  IF p_payload ? 'services' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'services', '[]'::jsonb))
    LOOP
      v_client_key := NULLIF(trim(coalesce(v_item->>'client_key', '')), '');
      IF v_client_key IS NULL THEN
        RAISE EXCEPTION 'Chaque service doit posséder un identifiant client_key.';
      END IF;
      v_keys := array_append(v_keys, v_client_key);

      INSERT INTO public.demandesub2027_services (
        dossier_id, client_key, ordre, type_service, libelle, sous_options,
        subvention_demandee, motivation, details_2026, details_2027,
        mode_ventilation, pourcentage_cle
      )
      VALUES (
        v_dossier.id,
        v_client_key,
        coalesce(NULLIF(v_item->>'ordre', '')::integer, 0),
        v_item->>'type_service',
        coalesce(NULLIF(trim(coalesce(v_item->>'libelle', '')), ''), v_item->>'type_service'),
        coalesce(v_item->'sous_options', '{}'::jsonb),
        coalesce(NULLIF(v_item->>'subvention_demandee', '')::numeric(12,2), 0),
        v_item->>'motivation',
        coalesce(v_item->'details_2026', '{}'::jsonb),
        coalesce(v_item->'details_2027', '{}'::jsonb),
        coalesce(NULLIF(v_item->>'mode_ventilation', ''), 'analytique_reel'),
        NULLIF(v_item->>'pourcentage_cle', '')::numeric(5,2)
      )
      ON CONFLICT (dossier_id, client_key) DO UPDATE SET
        ordre = EXCLUDED.ordre,
        type_service = EXCLUDED.type_service,
        libelle = EXCLUDED.libelle,
        sous_options = EXCLUDED.sous_options,
        subvention_demandee = EXCLUDED.subvention_demandee,
        motivation = EXCLUDED.motivation,
        details_2026 = EXCLUDED.details_2026,
        details_2027 = EXCLUDED.details_2027,
        mode_ventilation = EXCLUDED.mode_ventilation,
        pourcentage_cle = EXCLUDED.pourcentage_cle;
    END LOOP;

    DELETE FROM public.demandesub2027_services
    WHERE dossier_id = v_dossier.id
      AND NOT (client_key = ANY(v_keys));

    SELECT count(*), coalesce(sum(subvention_demandee), 0)
    INTO v_service_count, v_subv_total
    FROM public.demandesub2027_services
    WHERE dossier_id = v_dossier.id;

    IF v_service_count > 0 THEN
      UPDATE public.demandesub2027_dossiers
      SET subvention_demandee_total = v_subv_total
      WHERE id = v_dossier.id;
    END IF;
  END IF;

  -- 4) Synchronisation des Charges
  IF p_payload ? 'charges' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'charges', '[]'::jsonb))
    LOOP
      v_annee := (v_item->>'annee')::integer;
      v_client_key := NULLIF(trim(coalesce(v_item->>'service_client_key', '')), '');
      v_service_id := NULL;

      IF v_client_key IS NOT NULL THEN
        SELECT id INTO v_service_id
        FROM public.demandesub2027_services
        WHERE dossier_id = v_dossier.id AND client_key = v_client_key;

        IF v_service_id IS NULL THEN
          CONTINUE;
        END IF;
      END IF;

      IF v_service_id IS NULL THEN
        INSERT INTO public.demandesub2027_charges (
          dossier_id, service_id, annee,
          total_60_61_62, c60212_fournitures, c60214_alimentation, c60635_petit_equip,
          c611_prestations, c6132_loyer, c6135_loc_materiel, c6156_maintenance,
          c621_personnel_ext, c622_honoraires, c624_transport, autres_60_61_62_saisi,
          c63_impots, c64_personnel, c65_autres_gestion, c66_financieres,
          c67_exceptionnelles, c68_dotations, autres_charges_service, heures_benevolat
        )
        VALUES (
          v_dossier.id, NULL, v_annee,
          NULLIF(v_item->>'total_60_61_62', '')::numeric(12,2),
          NULLIF(v_item->>'c60212_fournitures', '')::numeric(12,2),
          NULLIF(v_item->>'c60214_alimentation', '')::numeric(12,2),
          NULLIF(v_item->>'c60635_petit_equip', '')::numeric(12,2),
          NULLIF(v_item->>'c611_prestations', '')::numeric(12,2),
          NULLIF(v_item->>'c6132_loyer', '')::numeric(12,2),
          NULLIF(v_item->>'c6135_loc_materiel', '')::numeric(12,2),
          NULLIF(v_item->>'c6156_maintenance', '')::numeric(12,2),
          NULLIF(v_item->>'c621_personnel_ext', '')::numeric(12,2),
          NULLIF(v_item->>'c622_honoraires', '')::numeric(12,2),
          NULLIF(v_item->>'c624_transport', '')::numeric(12,2),
          NULLIF(v_item->>'autres_60_61_62_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'c63_impots', '')::numeric(12,2),
          NULLIF(v_item->>'c64_personnel', '')::numeric(12,2),
          NULLIF(v_item->>'c65_autres_gestion', '')::numeric(12,2),
          NULLIF(v_item->>'c66_financieres', '')::numeric(12,2),
          NULLIF(v_item->>'c67_exceptionnelles', '')::numeric(12,2),
          NULLIF(v_item->>'c68_dotations', '')::numeric(12,2),
          NULLIF(v_item->>'autres_charges_service', '')::numeric(12,2),
          NULLIF(v_item->>'heures_benevolat', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, annee) WHERE service_id IS NULL DO UPDATE SET
          total_60_61_62 = EXCLUDED.total_60_61_62,
          c60212_fournitures = EXCLUDED.c60212_fournitures,
          c60214_alimentation = EXCLUDED.c60214_alimentation,
          c60635_petit_equip = EXCLUDED.c60635_petit_equip,
          c611_prestations = EXCLUDED.c611_prestations,
          c6132_loyer = EXCLUDED.c6132_loyer,
          c6135_loc_materiel = EXCLUDED.c6135_loc_materiel,
          c6156_maintenance = EXCLUDED.c6156_maintenance,
          c621_personnel_ext = EXCLUDED.c621_personnel_ext,
          c622_honoraires = EXCLUDED.c622_honoraires,
          c624_transport = EXCLUDED.c624_transport,
          autres_60_61_62_saisi = EXCLUDED.autres_60_61_62_saisi,
          c63_impots = EXCLUDED.c63_impots,
          c64_personnel = EXCLUDED.c64_personnel,
          c65_autres_gestion = EXCLUDED.c65_autres_gestion,
          c66_financieres = EXCLUDED.c66_financieres,
          c67_exceptionnelles = EXCLUDED.c67_exceptionnelles,
          c68_dotations = EXCLUDED.c68_dotations,
          autres_charges_service = EXCLUDED.autres_charges_service,
          heures_benevolat = EXCLUDED.heures_benevolat;
      ELSE
        INSERT INTO public.demandesub2027_charges (
          dossier_id, service_id, annee,
          total_60_61_62, c60212_fournitures, c60214_alimentation, c60635_petit_equip,
          c611_prestations, c6132_loyer, c6135_loc_materiel, c6156_maintenance,
          c621_personnel_ext, c622_honoraires, c624_transport, autres_60_61_62_saisi,
          c63_impots, c64_personnel, c65_autres_gestion, c66_financieres,
          c67_exceptionnelles, c68_dotations, autres_charges_service, heures_benevolat
        )
        VALUES (
          v_dossier.id, v_service_id, v_annee,
          NULLIF(v_item->>'total_60_61_62', '')::numeric(12,2),
          NULLIF(v_item->>'c60212_fournitures', '')::numeric(12,2),
          NULLIF(v_item->>'c60214_alimentation', '')::numeric(12,2),
          NULLIF(v_item->>'c60635_petit_equip', '')::numeric(12,2),
          NULLIF(v_item->>'c611_prestations', '')::numeric(12,2),
          NULLIF(v_item->>'c6132_loyer', '')::numeric(12,2),
          NULLIF(v_item->>'c6135_loc_materiel', '')::numeric(12,2),
          NULLIF(v_item->>'c6156_maintenance', '')::numeric(12,2),
          NULLIF(v_item->>'c621_personnel_ext', '')::numeric(12,2),
          NULLIF(v_item->>'c622_honoraires', '')::numeric(12,2),
          NULLIF(v_item->>'c624_transport', '')::numeric(12,2),
          NULLIF(v_item->>'autres_60_61_62_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'c63_impots', '')::numeric(12,2),
          NULLIF(v_item->>'c64_personnel', '')::numeric(12,2),
          NULLIF(v_item->>'c65_autres_gestion', '')::numeric(12,2),
          NULLIF(v_item->>'c66_financieres', '')::numeric(12,2),
          NULLIF(v_item->>'c67_exceptionnelles', '')::numeric(12,2),
          NULLIF(v_item->>'c68_dotations', '')::numeric(12,2),
          NULLIF(v_item->>'autres_charges_service', '')::numeric(12,2),
          NULLIF(v_item->>'heures_benevolat', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, service_id, annee) WHERE service_id IS NOT NULL DO UPDATE SET
          total_60_61_62 = EXCLUDED.total_60_61_62,
          c60212_fournitures = EXCLUDED.c60212_fournitures,
          c60214_alimentation = EXCLUDED.c60214_alimentation,
          c60635_petit_equip = EXCLUDED.c60635_petit_equip,
          c611_prestations = EXCLUDED.c611_prestations,
          c6132_loyer = EXCLUDED.c6132_loyer,
          c6135_loc_materiel = EXCLUDED.c6135_loc_materiel,
          c6156_maintenance = EXCLUDED.c6156_maintenance,
          c621_personnel_ext = EXCLUDED.c621_personnel_ext,
          c622_honoraires = EXCLUDED.c622_honoraires,
          c624_transport = EXCLUDED.c624_transport,
          autres_60_61_62_saisi = EXCLUDED.autres_60_61_62_saisi,
          c63_impots = EXCLUDED.c63_impots,
          c64_personnel = EXCLUDED.c64_personnel,
          c65_autres_gestion = EXCLUDED.c65_autres_gestion,
          c66_financieres = EXCLUDED.c66_financieres,
          c67_exceptionnelles = EXCLUDED.c67_exceptionnelles,
          c68_dotations = EXCLUDED.c68_dotations,
          autres_charges_service = EXCLUDED.autres_charges_service,
          heures_benevolat = EXCLUDED.heures_benevolat;
      END IF;
    END LOOP;
  END IF;

  -- 5) Synchronisation des Recettes
  IF p_payload ? 'recettes' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'recettes', '[]'::jsonb))
    LOOP
      v_annee := (v_item->>'annee')::integer;
      v_client_key := NULLIF(trim(coalesce(v_item->>'service_client_key', '')), '');
      v_service_id := NULL;

      IF v_client_key IS NOT NULL THEN
        SELECT id INTO v_service_id
        FROM public.demandesub2027_services
        WHERE dossier_id = v_dossier.id AND client_key = v_client_key;

        IF v_service_id IS NULL THEN
          CONTINUE;
        END IF;
      END IF;

      IF v_service_id IS NULL THEN
        INSERT INTO public.demandesub2027_recettes (
          dossier_id, service_id, annee,
          total_70_73, r70_familles, r70_73_ps_caf, r70_73_ctg_caf, r70_75_cotisations,
          total_74, r74_ccmvr, r74_ajc, r76_financiers, r77_exceptionnels,
          r78_reprises, r79_transferts, r75_autres, autres_recettes_service
        )
        VALUES (
          v_dossier.id, NULL, v_annee,
          NULLIF(v_item->>'total_70_73', '')::numeric(12,2),
          NULLIF(v_item->>'r70_familles', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ps_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ctg_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_75_cotisations', '')::numeric(12,2),
          NULLIF(v_item->>'total_74', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ccmvr', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ajc', '')::numeric(12,2),
          NULLIF(v_item->>'r76_financiers', '')::numeric(12,2),
          NULLIF(v_item->>'r77_exceptionnels', '')::numeric(12,2),
          NULLIF(v_item->>'r78_reprises', '')::numeric(12,2),
          NULLIF(v_item->>'r79_transferts', '')::numeric(12,2),
          NULLIF(v_item->>'r75_autres', '')::numeric(12,2),
          NULLIF(v_item->>'autres_recettes_service', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, annee) WHERE service_id IS NULL DO UPDATE SET
          total_70_73 = EXCLUDED.total_70_73,
          r70_familles = EXCLUDED.r70_familles,
          r70_73_ps_caf = EXCLUDED.r70_73_ps_caf,
          r70_73_ctg_caf = EXCLUDED.r70_73_ctg_caf,
          r70_75_cotisations = EXCLUDED.r70_75_cotisations,
          total_74 = EXCLUDED.total_74,
          r74_ccmvr = EXCLUDED.r74_ccmvr,
          r74_ajc = EXCLUDED.r74_ajc,
          r76_financiers = EXCLUDED.r76_financiers,
          r77_exceptionnels = EXCLUDED.r77_exceptionnels,
          r78_reprises = EXCLUDED.r78_reprises,
          r79_transferts = EXCLUDED.r79_transferts,
          r75_autres = EXCLUDED.r75_autres,
          autres_recettes_service = EXCLUDED.autres_recettes_service;
      ELSE
        INSERT INTO public.demandesub2027_recettes (
          dossier_id, service_id, annee,
          total_70_73, r70_familles, r70_73_ps_caf, r70_73_ctg_caf, r70_75_cotisations,
          total_74, r74_ccmvr, r74_ajc, r76_financiers, r77_exceptionnels,
          r78_reprises, r79_transferts, r75_autres, autres_recettes_service
        )
        VALUES (
          v_dossier.id, v_service_id, v_annee,
          NULLIF(v_item->>'total_70_73', '')::numeric(12,2),
          NULLIF(v_item->>'r70_familles', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ps_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ctg_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_75_cotisations', '')::numeric(12,2),
          NULLIF(v_item->>'total_74', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ccmvr', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ajc', '')::numeric(12,2),
          NULLIF(v_item->>'r76_financiers', '')::numeric(12,2),
          NULLIF(v_item->>'r77_exceptionnels', '')::numeric(12,2),
          NULLIF(v_item->>'r78_reprises', '')::numeric(12,2),
          NULLIF(v_item->>'r79_transferts', '')::numeric(12,2),
          NULLIF(v_item->>'r75_autres', '')::numeric(12,2),
          NULLIF(v_item->>'autres_recettes_service', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, service_id, annee) WHERE service_id IS NOT NULL DO UPDATE SET
          total_70_73 = EXCLUDED.total_70_73,
          r70_familles = EXCLUDED.r70_familles,
          r70_73_ps_caf = EXCLUDED.r70_73_ps_caf,
          r70_73_ctg_caf = EXCLUDED.r70_73_ctg_caf,
          r70_75_cotisations = EXCLUDED.r70_75_cotisations,
          total_74 = EXCLUDED.total_74,
          r74_ccmvr = EXCLUDED.r74_ccmvr,
          r74_ajc = EXCLUDED.r74_ajc,
          r76_financiers = EXCLUDED.r76_financiers,
          r77_exceptionnels = EXCLUDED.r77_exceptionnels,
          r78_reprises = EXCLUDED.r78_reprises,
          r79_transferts = EXCLUDED.r79_transferts,
          r75_autres = EXCLUDED.r75_autres,
          autres_recettes_service = EXCLUDED.autres_recettes_service;
      END IF;
    END LOOP;
  END IF;

  -- 6) Synchronisation du Bilan comptable
  IF p_payload ? 'bilan' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'bilan', '[]'::jsonb))
    LOOP
      v_annee := (v_item->>'annee')::integer;
      INSERT INTO public.demandesub2027_bilan (
        dossier_id, annee,
        actif_immobilise, actif_circulant_total, creances_clients, disponibilites,
        stock, vmp, charges_constatees_avance, total_actif,
        fonds_propres_total, fonds_associatifs, reserves, report_a_nouveau,
        resultat_exercice, subventions_investissement, fonds_dedies, provisions,
        dettes_total, dettes_plus_1an, dettes_moins_1an,
        dettes_fournisseurs_fisc_soc, produits_constates_avance, total_passif
      )
      VALUES (
        v_dossier.id, v_annee,
        NULLIF(v_item->>'actif_immobilise', '')::numeric(12,2),
        NULLIF(v_item->>'actif_circulant_total', '')::numeric(12,2),
        NULLIF(v_item->>'creances_clients', '')::numeric(12,2),
        NULLIF(v_item->>'disponibilites', '')::numeric(12,2),
        NULLIF(v_item->>'stock', '')::numeric(12,2),
        NULLIF(v_item->>'vmp', '')::numeric(12,2),
        NULLIF(v_item->>'charges_constatees_avance', '')::numeric(12,2),
        NULLIF(v_item->>'total_actif', '')::numeric(12,2),
        NULLIF(v_item->>'fonds_propres_total', '')::numeric(12,2),
        NULLIF(v_item->>'fonds_associatifs', '')::numeric(12,2),
        NULLIF(v_item->>'reserves', '')::numeric(12,2),
        NULLIF(v_item->>'report_a_nouveau', '')::numeric(12,2),
        NULLIF(v_item->>'resultat_exercice', '')::numeric(12,2),
        NULLIF(v_item->>'subventions_investissement', '')::numeric(12,2),
        NULLIF(v_item->>'fonds_dedies', '')::numeric(12,2),
        NULLIF(v_item->>'provisions', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_total', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_plus_1an', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_moins_1an', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_fournisseurs_fisc_soc', '')::numeric(12,2),
        NULLIF(v_item->>'produits_constates_avance', '')::numeric(12,2),
        NULLIF(v_item->>'total_passif', '')::numeric(12,2)
      )
      ON CONFLICT (dossier_id, annee) DO UPDATE SET
        actif_immobilise = EXCLUDED.actif_immobilise,
        actif_circulant_total = EXCLUDED.actif_circulant_total,
        creances_clients = EXCLUDED.creances_clients,
        disponibilites = EXCLUDED.disponibilites,
        stock = EXCLUDED.stock,
        vmp = EXCLUDED.vmp,
        charges_constatees_avance = EXCLUDED.charges_constatees_avance,
        total_actif = EXCLUDED.total_actif,
        fonds_propres_total = EXCLUDED.fonds_propres_total,
        fonds_associatifs = EXCLUDED.fonds_associatifs,
        reserves = EXCLUDED.reserves,
        report_a_nouveau = EXCLUDED.report_a_nouveau,
        resultat_exercice = EXCLUDED.resultat_exercice,
        subventions_investissement = EXCLUDED.subventions_investissement,
        fonds_dedies = EXCLUDED.fonds_dedies,
        provisions = EXCLUDED.provisions,
        dettes_total = EXCLUDED.dettes_total,
        dettes_plus_1an = EXCLUDED.dettes_plus_1an,
        dettes_moins_1an = EXCLUDED.dettes_moins_1an,
        dettes_fournisseurs_fisc_soc = EXCLUDED.dettes_fournisseurs_fisc_soc,
        produits_constates_avance = EXCLUDED.produits_constates_avance,
        total_passif = EXCLUDED.total_passif;
    END LOOP;
  END IF;

  -- 7) Journalisation des corrections sur 2024/2025
  IF p_payload ? 'historique_modifs_nouveaux' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'historique_modifs_nouveaux', '[]'::jsonb))
    LOOP
      INSERT INTO public.demandesub2027_historique_modifs (
        dossier_id, table_cible, annee, champ, service_libelle,
        ancienne_valeur, nouvelle_valeur, motif, auteur
      )
      VALUES (
        v_dossier.id,
        coalesce(v_item->>'table_cible', 'inconnu'),
        coalesce((v_item->>'annee')::integer, 2025),
        coalesce(v_item->>'champ', ''),
        v_item->>'service_libelle',
        v_item->>'ancienne_valeur',
        v_item->>'nouvelle_valeur',
        coalesce(NULLIF(trim(coalesce(v_item->>'motif', '')), ''), 'Correction signalée par l''association'),
        coalesce(v_caller_email, 'association')
      );
    END LOOP;
  END IF;

  RETURN public.demandesub2027_build_dossier_json(v_asso.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_submit_dossier_internal(
  p_asso_id uuid,
  p_payload jsonb DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
  v_service_count integer;
  v_cerfa_count integer;
  v_portail_id uuid;
BEGIN
  IF p_payload IS NOT NULL AND p_payload <> '{}'::jsonb THEN
    PERFORM public.demandesub2027_save_dossier_internal(p_asso_id, p_payload, p_expected_updated_at);
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE id = p_asso_id;

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id AND annee_campagne = 2027
  FOR UPDATE;

  IF v_dossier.statut NOT IN ('non_commence', 'brouillon', 'a_corriger') THEN
    RAISE EXCEPTION 'Ce dossier a déjà été soumis.';
  END IF;

  IF length(trim(coalesce(v_asso.nom, ''))) = 0
     OR v_asso.email_contact IS NULL
     OR length(trim(coalesce(v_dossier.declarant_nom, ''))) = 0 THEN
    RAISE EXCEPTION 'Identité incomplète (nom, email et déclarant obligatoires).';
  END IF;

  IF coalesce(v_dossier.subvention_demandee_total, 0) <= 0 THEN
    RAISE EXCEPTION 'Le montant total de subvention demandé en 2027 doit être supérieur à 0 €.';
  END IF;

  IF v_dossier.parcours = 'en_ligne' THEN
    SELECT count(*) INTO v_service_count
    FROM public.demandesub2027_services
    WHERE dossier_id = v_dossier.id;

    IF v_service_count = 0 THEN
      RAISE EXCEPTION 'Veuillez sélectionner au moins un service dans l''onglet Services.';
    END IF;

    IF coalesce(v_dossier.declaration->>'q1', '') <> 'oui'
       OR coalesce(v_dossier.declaration->>'q2', '') <> 'oui'
       OR coalesce(v_dossier.declaration->>'q3', '') <> 'oui'
       OR coalesce(v_dossier.declaration->>'q4', '') NOT IN ('oui', 'non') THEN
      RAISE EXCEPTION 'Les engagements légaux obligatoires (obligations sociales/fiscales, Contrat d''Engagement Républicain et exactitude des informations) doivent être validés par « Oui ».';
    END IF;
  ELSE
    SELECT count(*) INTO v_cerfa_count
    FROM public.demandesub2027_documents
    WHERE dossier_id = v_dossier.id AND doc_type = 'cerfa';

    IF v_cerfa_count = 0 THEN
      RAISE EXCEPTION 'Veuillez déposer votre formulaire CERFA (PDF) avant de valider.';
    END IF;
  END IF;

  UPDATE public.demandesub2027_dossiers
  SET
    statut = 'soumis',
    submitted_at = now()
  WHERE id = v_dossier.id;

  -- Pont automatique vers dossiers_subventions + budgets_exercices
  v_portail_id := public.demandesub2027_sync_to_portail_dossier(v_dossier.id, NULL);

  RETURN public.demandesub2027_build_dossier_json(v_asso.id);
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. RPC AUTHENTIFIÉES PORTAIL UNIFIÉ + WRAPPERS HÉRITÉS PAR TOKEN
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.demandesub2027_get_my_dossier_auth(p_structure_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  v_asso := public.demandesub2027_resolve_auth_association(p_structure_id);
  RETURN public.demandesub2027_build_dossier_json(v_asso.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_save_my_dossier_auth(
  p_payload jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL,
  p_structure_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  v_asso := public.demandesub2027_resolve_auth_association(p_structure_id);
  RETURN public.demandesub2027_save_dossier_internal(v_asso.id, p_payload, p_expected_updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_submit_my_dossier_auth(
  p_payload jsonb DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL,
  p_structure_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  v_asso := public.demandesub2027_resolve_auth_association(p_structure_id);
  RETURN public.demandesub2027_submit_dossier_internal(v_asso.id, p_payload, p_expected_updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_register_my_document_auth(
  p_doc_type text,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_size_bytes bigint,
  p_structure_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
  v_doc public.demandesub2027_documents%ROWTYPE;
  v_expected_prefix text;
BEGIN
  v_asso := public.demandesub2027_resolve_auth_association(p_structure_id);

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id AND annee_campagne = 2027;

  IF NOT FOUND OR v_dossier.statut NOT IN ('non_commence', 'brouillon', 'a_corriger') THEN
    RAISE EXCEPTION 'Dossier verrouillé : impossible d''ajouter un document.';
  END IF;

  IF p_doc_type NOT IN ('rib', 'cerfa', 'autre') THEN
    RAISE EXCEPTION 'Type de document invalide.';
  END IF;

  v_expected_prefix := 'auth/' || v_asso.structure_id::text || '/';
  IF coalesce(p_storage_path, '') NOT LIKE (v_expected_prefix || '%') THEN
    RAISE EXCEPTION 'Chemin de stockage non autorisé.';
  END IF;

  IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > 3145728 THEN
    RAISE EXCEPTION 'Taille de fichier invalide (maximum 3 Mo).';
  END IF;

  INSERT INTO public.demandesub2027_documents (
    dossier_id, doc_type, storage_path, file_name, mime_type, size_bytes
  )
  VALUES (
    v_dossier.id, p_doc_type, p_storage_path, p_file_name, p_mime_type, p_size_bytes
  )
  RETURNING * INTO v_doc;

  RETURN jsonb_build_object(
    'id', v_doc.id,
    'doc_type', v_doc.doc_type,
    'file_name', v_doc.file_name,
    'mime_type', v_doc.mime_type,
    'size_bytes', v_doc.size_bytes,
    'uploaded_at', v_doc.uploaded_at
  );
END;
$$;

-- Report du montant simulé / arbitré vers dossiers_subventions (Admin & Pôle ENFANCE uniquement)
CREATE OR REPLACE FUNCTION public.demandesub2027_apply_proposition_to_portail(
  p_enfance_dossier_id uuid,
  p_montant_propose numeric,
  p_notes_internes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_portail_id uuid;
BEGIN
  IF NOT public.ccmvr_can_write_enfance_2027() THEN
    RAISE EXCEPTION 'Droits insuffisants : réservé au Contrôle de Gestion ou au Pôle Enfance-Jeunesse.';
  END IF;

  v_portail_id := public.demandesub2027_sync_to_portail_dossier(p_enfance_dossier_id, NULL);

  UPDATE public.dossiers_subventions
  SET
    montant_propose_pole = round(coalesce(p_montant_propose, 0), 2),
    updated_at = NOW()
  WHERE id = v_portail_id;

  IF p_notes_internes IS NOT NULL THEN
    UPDATE public.demandesub2027_dossiers
    SET admin_notes = p_notes_internes
    WHERE id = p_enfance_dossier_id;
  END IF;

  RETURN jsonb_build_object(
    'portail_dossier_id', v_portail_id,
    'montant_propose_pole', round(coalesce(p_montant_propose, 0), 2)
  );
END;
$$;

-- Changement de statut Back-Office synchronisé (Admin & Pôle ENFANCE uniquement)
CREATE OR REPLACE FUNCTION public.demandesub2027_set_statut_staff(
  p_enfance_dossier_id uuid,
  p_new_statut text,
  p_motif text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_dos public.demandesub2027_dossiers%ROWTYPE;
BEGIN
  IF NOT public.ccmvr_can_write_enfance_2027() THEN
    RAISE EXCEPTION 'Droits insuffisants : réservé au Contrôle de Gestion ou au Pôle Enfance-Jeunesse.';
  END IF;

  IF p_new_statut NOT IN ('a_corriger', 'valide', 'soumis') THEN
    RAISE EXCEPTION 'Statut cible invalide (%).', p_new_statut;
  END IF;

  UPDATE public.demandesub2027_dossiers
  SET
    statut = p_new_statut,
    validated_at = CASE WHEN p_new_statut = 'valide' THEN NOW() ELSE validated_at END,
    updated_by_email = coalesce(lower(auth.jwt() ->> 'email'), 'staff')
  WHERE id = p_enfance_dossier_id
  RETURNING * INTO v_dos;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dossier introuvable.';
  END IF;

  IF v_dos.portail_dossier_id IS NOT NULL THEN
    IF p_new_statut = 'a_corriger' THEN
      UPDATE public.dossiers_subventions
      SET
        statut_workflow = 'INCOMPLET',
        motif_incomplet = coalesce(NULLIF(trim(coalesce(p_motif, '')), ''), 'Dossier rouvert pour correction dans le module Enfance-Jeunesse 2027.'),
        updated_at = NOW()
      WHERE id = v_dos.portail_dossier_id;
    ELSIF p_new_statut = 'valide' THEN
      PERFORM public.demandesub2027_sync_to_portail_dossier(v_dos.id, NULL);
    END IF;
  END IF;

  RETURN to_jsonb(v_dos);
END;
$$;

-- Fonctions héritées par token (rétro-compatibilité complète si accès via ?t=<token>)
CREATE OR REPLACE FUNCTION public.demandesub2027_auth_by_code(p_siren text, p_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_digits text := regexp_replace(coalesce(p_siren, ''), '\D', '', 'g');
  v_siren text;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_asso record;
BEGIN
  IF length(v_digits) = 14 THEN
    v_siren := left(v_digits, 9);
  ELSE
    v_siren := v_digits;
  END IF;

  IF v_siren !~ '^[0-9]{9}$' OR length(v_code) < 4 THEN
    RAISE EXCEPTION 'SIREN ou code d''accès invalide.';
  END IF;

  SELECT a.access_token, a.nom, a.siren
  INTO v_asso
  FROM public.demandesub2027_associations a
  WHERE a.siren = v_siren
    AND upper(regexp_replace(a.code_acces, '[^A-Za-z0-9]', '', 'g')) = v_code;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SIREN ou code d''accès invalide.';
  END IF;

  RETURN jsonb_build_object(
    'access_token', v_asso.access_token,
    'nom', v_asso.nom,
    'siren', v_asso.siren
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_register_new_asso(
  p_siren text,
  p_siret text,
  p_nom text,
  p_email text,
  p_commune text DEFAULT NULL,
  p_parcours text DEFAULT 'en_ligne'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_digits_siren text := regexp_replace(coalesce(p_siren, ''), '\D', '', 'g');
  v_digits_siret text := regexp_replace(coalesce(p_siret, ''), '\D', '', 'g');
  v_siren text;
  v_siret text;
  v_nom text := trim(coalesce(p_nom, ''));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_parcours text := coalesce(p_parcours, 'en_ligne');
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier_id uuid;
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  IF length(v_digits_siren) = 9 THEN
    v_siren := v_digits_siren;
  ELSIF length(v_digits_siret) = 14 THEN
    v_siren := left(v_digits_siret, 9);
  ELSE
    RAISE EXCEPTION 'Veuillez saisir un numéro SIREN valide (9 chiffres) ou SIRET valide (14 chiffres).';
  END IF;

  IF length(v_digits_siret) = 14 THEN
    IF left(v_digits_siret, 9) <> v_siren THEN
      RAISE EXCEPTION 'Le SIRET saisi ne correspond pas au SIREN indiqué.';
    END IF;
    v_siret := v_digits_siret;
  ELSE
    v_siret := NULLIF(v_digits_siret, '');
  END IF;

  IF length(v_nom) < 2 THEN
    RAISE EXCEPTION 'Le nom de l''association est obligatoire.';
  END IF;

  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Veuillez saisir une adresse email de contact valide.';
  END IF;

  IF v_parcours NOT IN ('en_ligne', 'cerfa') THEN
    v_parcours := 'en_ligne';
  END IF;

  IF EXISTS (SELECT 1 FROM public.demandesub2027_associations WHERE siren = v_siren) THEN
    RAISE EXCEPTION 'Une fiche existe déjà pour le SIREN %. Utilisez votre compte Portail ou contactez la CCMVR.', v_siren;
  END IF;

  INSERT INTO public.demandesub2027_associations (
    siren, siret_siege, nom, commune, email_contact, created_by_self, is_verified
  )
  VALUES (
    v_siren, v_siret, v_nom, NULLIF(trim(coalesce(p_commune, '')), ''), v_email, true, false
  )
  RETURNING * INTO v_asso;

  INSERT INTO public.demandesub2027_dossiers (
    association_id, annee_campagne, parcours, statut
  )
  VALUES (
    v_asso.id, 2027, v_parcours, 'brouillon'
  )
  RETURNING id INTO v_dossier_id;

  RETURN jsonb_build_object(
    'association_id', v_asso.id,
    'dossier_id', v_dossier_id,
    'siren', v_asso.siren,
    'nom', v_asso.nom,
    'access_token', v_asso.access_token,
    'code_acces', v_asso.code_acces
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_get_dossier(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien ou jeton d''accès invalide.';
  END IF;

  RETURN public.demandesub2027_build_dossier_json(v_asso.id);
END;
$$;

DROP FUNCTION IF EXISTS public.demandesub2027_save_dossier(text, jsonb);
CREATE OR REPLACE FUNCTION public.demandesub2027_save_dossier(
  p_token text,
  p_payload jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien ou jeton d''accès invalide.';
  END IF;

  RETURN public.demandesub2027_save_dossier_internal(v_asso.id, p_payload, p_expected_updated_at);
END;
$$;

DROP FUNCTION IF EXISTS public.demandesub2027_submit_dossier(text, jsonb);
CREATE OR REPLACE FUNCTION public.demandesub2027_submit_dossier(
  p_token text,
  p_payload jsonb DEFAULT NULL,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien ou jeton d''accès invalide.';
  END IF;

  RETURN public.demandesub2027_submit_dossier_internal(v_asso.id, p_payload, p_expected_updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_register_document(
  p_token text,
  p_doc_type text,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_size_bytes bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
  v_doc public.demandesub2027_documents%ROWTYPE;
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jeton d''accès invalide.';
  END IF;

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id AND annee_campagne = 2027;

  IF NOT FOUND OR v_dossier.statut NOT IN ('non_commence', 'brouillon', 'a_corriger') THEN
    RAISE EXCEPTION 'Dossier verrouillé : impossible d''ajouter un document.';
  END IF;

  IF p_doc_type NOT IN ('rib', 'cerfa', 'autre') THEN
    RAISE EXCEPTION 'Type de document invalide.';
  END IF;

  IF coalesce(p_storage_path, '') NOT LIKE (p_token || '/%') THEN
    RAISE EXCEPTION 'Chemin de stockage non autorisé.';
  END IF;

  IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > 3145728 THEN
    RAISE EXCEPTION 'Taille de fichier invalide (maximum 3 Mo).';
  END IF;

  INSERT INTO public.demandesub2027_documents (
    dossier_id, doc_type, storage_path, file_name, mime_type, size_bytes
  )
  VALUES (
    v_dossier.id, p_doc_type, p_storage_path, p_file_name, p_mime_type, p_size_bytes
  )
  RETURNING * INTO v_doc;

  RETURN jsonb_build_object(
    'id', v_doc.id,
    'doc_type', v_doc.doc_type,
    'file_name', v_doc.file_name,
    'mime_type', v_doc.mime_type,
    'size_bytes', v_doc.size_bytes,
    'uploaded_at', v_doc.uploaded_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_delete_association_admin(p_association_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_paths jsonb;
BEGIN
  IF NOT public.ccmvr_is_admin() THEN
    RAISE EXCEPTION 'Action réservée au Contrôle de Gestion / Admin CCMVR.';
  END IF;

  SELECT coalesce(jsonb_agg(doc.storage_path), '[]'::jsonb)
  INTO v_paths
  FROM public.demandesub2027_documents doc
  JOIN public.demandesub2027_dossiers d ON d.id = doc.dossier_id
  WHERE d.association_id = p_association_id;

  DELETE FROM public.demandesub2027_associations
  WHERE id = p_association_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Association introuvable.';
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'storage_paths', v_paths
  );
END;
$$;

-- Droits d'exécution RPC (révocation explicite des helpers internes SECURITY DEFINER)
REVOKE ALL ON FUNCTION public.demandesub2027_gen_code_acces() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_resolve_auth_association(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_build_dossier_json(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_save_dossier_internal(uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_submit_dossier_internal(uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.ccmvr_is_elu() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ccmvr_can_read_enfance_2027() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ccmvr_can_write_enfance_2027() TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_is_valid_upload_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_get_my_dossier_auth(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_save_my_dossier_auth(jsonb, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_submit_my_dossier_auth(jsonb, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_register_my_document_auth(text, text, text, text, bigint, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_apply_proposition_to_portail(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_set_statut_staff(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_delete_association_admin(uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.demandesub2027_auth_by_code(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_get_dossier(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_save_dossier(text, jsonb, timestamptz) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_submit_dossier(text, jsonb, timestamptz) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_register_document(text, text, text, text, text, bigint) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 8. SUPABASE STORAGE — Bucket privé demandesub2027_docs (Multi-rôles & Auth)
-- ------------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'demandesub2027_docs',
  'demandesub2027_docs',
  false,
  3145728,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS demandesub2027_storage_anon_insert ON storage.objects;
DROP POLICY IF EXISTS demandesub2027_storage_auth_insert ON storage.objects;
CREATE POLICY demandesub2027_storage_auth_insert
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'demandesub2027_docs'
    AND NOT public.ccmvr_is_elu()
    AND (
      public.ccmvr_can_write_enfance_2027()
      OR (
        public.ccmvr_user_role() = 'association'
        AND (storage.foldername(name))[1] = 'auth'
        AND (storage.foldername(name))[2] = public.ccmvr_user_structure_id()::text
        AND EXISTS (
          SELECT 1
          FROM public.demandesub2027_associations a
          JOIN public.demandesub2027_dossiers d ON d.association_id = a.id AND d.annee_campagne = 2027
          WHERE a.structure_id = public.ccmvr_user_structure_id()
            AND d.statut IN ('non_commence', 'brouillon', 'a_corriger')
        )
      )
      OR public.demandesub2027_is_valid_upload_token((storage.foldername(name))[1])
    )
  );

DROP POLICY IF EXISTS demandesub2027_storage_admin_select ON storage.objects;
DROP POLICY IF EXISTS demandesub2027_storage_staff_select ON storage.objects;
CREATE POLICY demandesub2027_storage_staff_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'demandesub2027_docs'
    AND (
      public.ccmvr_can_read_enfance_2027()
      OR (
        public.ccmvr_user_role() = 'association'
        AND (storage.foldername(name))[1] = 'auth'
        AND (storage.foldername(name))[2] = public.ccmvr_user_structure_id()::text
      )
    )
  );

DROP POLICY IF EXISTS demandesub2027_storage_admin_delete ON storage.objects;
CREATE POLICY demandesub2027_storage_admin_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'demandesub2027_docs'
    AND public.ccmvr_is_admin()
  );
