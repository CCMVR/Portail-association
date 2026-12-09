-- ==============================================================================
-- MIGRATION CONSOLIDÉE IDEMPOTENTE v6.0.2 — DURCISSEMENT SÉCURITÉ, RLS & PERSISTANCE
-- Portail CCMVR — À exécuter dans Supabase SQL Editor après les scripts de base
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. NOUVELLES TABLES & COLONNES DE PERSISTANCE MULTI-POSTES (HORS LOCALSTORAGE)
-- ------------------------------------------------------------------------------

-- 1.1 Table des OTP sécurisés côté serveur (accès exclusif service_role)
CREATE TABLE IF NOT EXISTS public.ccmvr_otps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'signature')),
    email TEXT NOT NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    convention_id UUID REFERENCES public.conventions(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ccmvr_otps_lookup
    ON public.ccmvr_otps (purpose, lower(email), created_at DESC);

ALTER TABLE public.ccmvr_otps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ccmvr_otps FROM PUBLIC, anon, authenticated;

-- 1.2 Table des métadonnées de justificatifs (Bucket justificatifs-subventions)
CREATE TABLE IF NOT EXISTS public.justificatifs_dossiers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dossier_id UUID REFERENCES public.dossiers_subventions(id) ON DELETE CASCADE,
    structure_id UUID NOT NULL REFERENCES public.structures(id) ON DELETE CASCADE,
    volet_id TEXT,
    code_variable TEXT,
    nom_fichier TEXT NOT NULL,
    taille_octets BIGINT,
    type_mime TEXT,
    storage_path TEXT NOT NULL,
    storage_type TEXT DEFAULT 'SUPABASE_STORAGE',
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.justificatifs_dossiers
    ADD COLUMN IF NOT EXISTS storage_type TEXT DEFAULT 'SUPABASE_STORAGE';

CREATE INDEX IF NOT EXISTS idx_justificatifs_dossiers_dossier
    ON public.justificatifs_dossiers (dossier_id);
CREATE INDEX IF NOT EXISTS idx_justificatifs_dossiers_structure
    ON public.justificatifs_dossiers (structure_id);

ALTER TABLE public.justificatifs_dossiers ENABLE ROW LEVEL SECURITY;

-- 1.3 Colonnes additionnelles pour persistance complète en base
ALTER TABLE public.structures
    ADD COLUMN IF NOT EXISTS signataires_habilites JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.conventions
    ADD COLUMN IF NOT EXISTS scan_storage_path TEXT,
    ADD COLUMN IF NOT EXISTS custom_meta JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS visa_cdg_valide BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS date_visa_cdg TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS parent_convention_id UUID REFERENCES public.conventions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS montant_delta NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS montant_nouveau NUMERIC(12,2);

ALTER TABLE public.dossiers_subventions
    ADD COLUMN IF NOT EXISTS nature_demande TEXT DEFAULT 'MONETAIRE',
    ADD COLUMN IF NOT EXISTS nature_categories JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS nature_details TEXT,
    ADD COLUMN IF NOT EXISTS description_projet TEXT,
    ADD COLUMN IF NOT EXISTS motivation_demande TEXT,
    ADD COLUMN IF NOT EXISTS historique_etapes JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS commentaire_association TEXT,
    ADD COLUMN IF NOT EXISTS date_avis_pole TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS date_retour_cdg TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS date_commission TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS document_complementaire_path TEXT,
    ADD COLUMN IF NOT EXISTS document_complementaire_nom TEXT;

ALTER TABLE public.dossiers_subventions
    ALTER COLUMN nature_demande SET DEFAULT 'MONETAIRE';

-- 1.4 Déduplication & contrainte d'unicité sur criteres_metiers
DELETE FROM public.criteres_metiers a
USING public.criteres_metiers b
WHERE a.id > b.id
  AND a.pole_id IS NOT DISTINCT FROM b.pole_id
  AND a.annee_millesime = b.annee_millesime
  AND a.code_variable = b.code_variable;

CREATE UNIQUE INDEX IF NOT EXISTS idx_criteres_metiers_unique
    ON public.criteres_metiers (pole_id, annee_millesime, code_variable);

-- 1.5 Contrainte FK sur profiles.structure_id -> structures(id)
DO $$
BEGIN
    UPDATE public.profiles p
    SET structure_id = NULL
    WHERE structure_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.structures s WHERE s.id = p.structure_id);

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'fk_profiles_structure_id'
          AND conrelid = 'public.profiles'::regclass
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT fk_profiles_structure_id
            FOREIGN KEY (structure_id) REFERENCES public.structures(id) ON DELETE SET NULL;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. HELPER SECURITY DEFINER & RPC ASSOCIATION (RÉSOUT LE BLOCAGE RLS EN CASCADE)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ccmvr_asso_owns_dossier(
    p_dossier_id UUID,
    p_editable_only BOOLEAN DEFAULT FALSE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_struct_id UUID;
BEGIN
    v_role := public.ccmvr_user_role();
    IF v_role <> 'association' THEN
        RETURN FALSE;
    END IF;
    v_struct_id := public.ccmvr_user_structure_id();
    IF v_struct_id IS NULL OR p_dossier_id IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.dossiers_subventions d
        WHERE d.id = p_dossier_id
          AND d.structure_id = v_struct_id
          AND (
              NOT p_editable_only
              OR d.statut_workflow IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS')
          )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ccmvr_asso_owns_dossier(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ccmvr_asso_owns_dossier(UUID, BOOLEAN) TO authenticated;

-- Politiques RLS sur justificatifs_dossiers
DROP POLICY IF EXISTS "Justificatifs_meta_select" ON public.justificatifs_dossiers;
CREATE POLICY "Justificatifs_meta_select" ON public.justificatifs_dossiers FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_is_elu()
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
        )
        OR (
            public.ccmvr_user_role() = 'pole_metier'
            AND EXISTS (
                SELECT 1
                FROM public.dossiers_subventions d
                JOIN public.poles p ON p.id = d.pole_id
                WHERE d.id = dossier_id
                  AND d.statut_workflow <> 'BROUILLON'
                  AND p.code = public.ccmvr_user_pole_code()
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_meta_insert" ON public.justificatifs_dossiers;
CREATE POLICY "Justificatifs_meta_insert" ON public.justificatifs_dossiers FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (
            public.ccmvr_user_role() = 'pole_metier'
            AND EXISTS (
                SELECT 1
                FROM public.dossiers_subventions d
                JOIN public.poles p ON p.id = d.pole_id
                WHERE d.id = dossier_id
                  AND p.code = public.ccmvr_user_pole_code()
            )
        )
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND (dossier_id IS NULL OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE))
        )
    );

DROP POLICY IF EXISTS "Justificatifs_meta_update" ON public.justificatifs_dossiers;
CREATE POLICY "Justificatifs_meta_update" ON public.justificatifs_dossiers FOR UPDATE TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND (dossier_id IS NULL OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE))
        )
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND (dossier_id IS NULL OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE))
        )
    );

DROP POLICY IF EXISTS "Justificatifs_meta_delete" ON public.justificatifs_dossiers;
CREATE POLICY "Justificatifs_meta_delete" ON public.justificatifs_dossiers FOR DELETE TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND (dossier_id IS NULL OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE))
        )
    );

-- Réécriture budgets_exercices & valeurs_criteres (lecture/écriture association via ccmvr_asso_owns_dossier)
DROP POLICY IF EXISTS "Budgets_select_scoped" ON public.budgets_exercices;
CREATE POLICY "Budgets_select_scoped" ON public.budgets_exercices FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_is_elu()
        OR public.ccmvr_asso_owns_dossier(dossier_id, FALSE)
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id
              AND public.ccmvr_user_role() = 'pole_metier'
              AND p.code = public.ccmvr_user_pole_code()
              AND d.statut_workflow <> 'BROUILLON'
        )
    );

DROP POLICY IF EXISTS "Budgets_write_scoped" ON public.budgets_exercices;
CREATE POLICY "Budgets_write_scoped" ON public.budgets_exercices FOR ALL TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE)
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id
              AND public.ccmvr_user_role() = 'pole_metier'
              AND p.code = public.ccmvr_user_pole_code()
              AND d.statut_workflow <> 'BROUILLON'
        )
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE)
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id
              AND public.ccmvr_user_role() = 'pole_metier'
              AND p.code = public.ccmvr_user_pole_code()
              AND d.statut_workflow <> 'BROUILLON'
        )
    );

DROP POLICY IF EXISTS "Valeurs_select_scoped" ON public.valeurs_criteres;
DROP POLICY IF EXISTS "Valeurs_select_elu" ON public.valeurs_criteres;
CREATE POLICY "Valeurs_select_scoped" ON public.valeurs_criteres FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_is_elu()
        OR public.ccmvr_asso_owns_dossier(dossier_id, FALSE)
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id
              AND public.ccmvr_user_role() = 'pole_metier'
              AND p.code = public.ccmvr_user_pole_code()
              AND d.statut_workflow <> 'BROUILLON'
        )
    );

DROP POLICY IF EXISTS "Valeurs_write_scoped" ON public.valeurs_criteres;
CREATE POLICY "Valeurs_write_scoped" ON public.valeurs_criteres FOR ALL TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE)
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id
              AND public.ccmvr_user_role() = 'pole_metier'
              AND p.code = public.ccmvr_user_pole_code()
              AND d.statut_workflow <> 'BROUILLON'
        )
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR public.ccmvr_asso_owns_dossier(dossier_id, TRUE)
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id
              AND public.ccmvr_user_role() = 'pole_metier'
              AND p.code = public.ccmvr_user_pole_code()
              AND d.statut_workflow <> 'BROUILLON'
        )
    );

-- Vue v_dossiers_association mise à jour (expose document_complementaire_* en fin de projection)
DROP VIEW IF EXISTS public.v_dossiers_association;
CREATE VIEW public.v_dossiers_association AS
SELECT
    d.id,
    d.code_hex,
    d.structure_id,
    d.pole_id,
    d.annee,
    d.intitule_projet,
    d.montant_demande,
    CASE WHEN d.statut_workflow = 'VOTE_CONSEIL' THEN d.montant_propose_pole ELSE NULL END AS montant_propose_pole,
    CASE WHEN d.statut_workflow = 'VOTE_CONSEIL' THEN d.montant_vote ELSE NULL END AS montant_vote,
    d.statut_workflow,
    d.motif_incomplet,
    NULL::TEXT AS notes_internes_pole,
    NULL::TEXT AS notes_internes_cdg,
    d.date_depot,
    d.date_visa_cdg,
    d.date_vote_conseil,
    d.nature_demande,
    d.nature_categories,
    d.nature_details,
    d.description_projet,
    d.motivation_demande,
    CASE WHEN d.statut_workflow = 'VOTE_CONSEIL' THEN d.historique_etapes ELSE NULL END AS historique_etapes,
    d.commentaire_association,
    d.created_at,
    d.updated_at,
    d.document_complementaire_path,
    d.document_complementaire_nom
FROM public.dossiers_subventions d
WHERE d.structure_id = public.ccmvr_user_structure_id();

GRANT SELECT ON public.v_dossiers_association TO authenticated;
REVOKE ALL ON public.v_dossiers_association FROM anon;

-- RPC SECURITY DEFINER pour mise à jour sécurisée d'un dossier brouillon/incomplet par l'association
CREATE OR REPLACE FUNCTION public.ccmvr_asso_update_dossier(
    p_dossier_id UUID,
    p_patch JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing public.dossiers_subventions%ROWTYPE;
    v_target_statut TEXT;
    v_merged_notes TEXT;
    v_patch_notes JSONB;
    v_existing_notes JSONB := '{}'::jsonb;
    v_result JSONB;
BEGIN
    IF NOT public.ccmvr_asso_owns_dossier(p_dossier_id, TRUE) THEN
        RAISE EXCEPTION 'Dossier introuvable, non autorisé ou déjà verrouillé en instruction.';
    END IF;

    SELECT * INTO v_existing
    FROM public.dossiers_subventions
    WHERE id = p_dossier_id
    FOR UPDATE;

    v_target_statut := COALESCE(NULLIF(trim(p_patch->>'statut_workflow'), ''), v_existing.statut_workflow);
    IF v_existing.statut_workflow = 'BROUILLON' THEN
        IF v_target_statut NOT IN ('BROUILLON', 'DEPOSE') THEN
            v_target_statut := 'BROUILLON';
        END IF;
    ELSE
        IF v_target_statut NOT IN ('INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS') THEN
            v_target_statut := 'RETOUR_INCOMPLET_SOUMIS';
        END IF;
    END IF;

    v_merged_notes := v_existing.notes_internes_pole;
    IF p_patch ? 'notes_internes_pole' AND p_patch->>'notes_internes_pole' IS NOT NULL THEN
        IF left(trim(COALESCE(v_existing.notes_internes_pole, '')), 1) = '{' THEN
            BEGIN
                v_existing_notes := v_existing.notes_internes_pole::jsonb;
            EXCEPTION WHEN OTHERS THEN
                v_existing_notes := '{}'::jsonb;
            END;
        END IF;
        IF left(trim(p_patch->>'notes_internes_pole'), 1) = '{' THEN
            BEGIN
                v_patch_notes := (p_patch->>'notes_internes_pole')::jsonb;
                -- Préserver strictement les notes internes du Pôle
                v_merged_notes := (
                    v_existing_notes
                    || (v_patch_notes - 'notes')
                    || jsonb_build_object('notes', COALESCE(v_existing_notes->'notes', '""'::jsonb))
                )::text;
            EXCEPTION WHEN OTHERS THEN
                v_merged_notes := v_existing.notes_internes_pole;
            END;
        END IF;
    END IF;

    UPDATE public.dossiers_subventions
    SET
        intitule_projet = COALESCE(NULLIF(p_patch->>'intitule_projet', ''), intitule_projet),
        montant_demande = CASE WHEN p_patch ? 'montant_demande' THEN COALESCE((p_patch->>'montant_demande')::numeric, montant_demande) ELSE montant_demande END,
        statut_workflow = v_target_statut,
        nature_demande = CASE WHEN p_patch ? 'nature_demande' THEN COALESCE(p_patch->>'nature_demande', nature_demande) ELSE nature_demande END,
        nature_categories = CASE WHEN p_patch ? 'nature_categories' THEN COALESCE(p_patch->'nature_categories', nature_categories) ELSE nature_categories END,
        nature_details = CASE WHEN p_patch ? 'nature_details' THEN COALESCE(p_patch->'nature_details', nature_details) ELSE nature_details END,
        description_projet = CASE WHEN p_patch ? 'description_projet' THEN COALESCE(p_patch->>'description_projet', description_projet) ELSE description_projet END,
        motivation_demande = CASE WHEN p_patch ? 'motivation_demande' THEN COALESCE(p_patch->>'motivation_demande', motivation_demande) ELSE motivation_demande END,
        commentaire_association = CASE WHEN p_patch ? 'commentaire_association' THEN COALESCE(p_patch->>'commentaire_association', commentaire_association) ELSE commentaire_association END,
        document_complementaire_path = CASE WHEN p_patch ? 'document_complementaire_path' THEN NULLIF(p_patch->>'document_complementaire_path', '') ELSE document_complementaire_path END,
        document_complementaire_nom = CASE WHEN p_patch ? 'document_complementaire_nom' THEN NULLIF(p_patch->>'document_complementaire_nom', '') ELSE document_complementaire_nom END,
        notes_internes_pole = v_merged_notes,
        date_depot = CASE WHEN v_existing.statut_workflow = 'BROUILLON' AND v_target_statut = 'DEPOSE' THEN NOW() ELSE date_depot END,
        updated_at = NOW()
    WHERE id = p_dossier_id;

    SELECT to_jsonb(v) INTO v_result
    FROM public.v_dossiers_association v
    WHERE v.id = p_dossier_id;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.ccmvr_asso_update_dossier(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ccmvr_asso_update_dossier(UUID, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.ccmvr_asso_delete_draft_dossier(p_dossier_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_struct_id UUID;
BEGIN
    IF public.ccmvr_user_role() <> 'association' THEN
        RAISE EXCEPTION 'Action réservée aux associations.';
    END IF;
    v_struct_id := public.ccmvr_user_structure_id();

    DELETE FROM public.dossiers_subventions
    WHERE id = p_dossier_id
      AND structure_id = v_struct_id
      AND statut_workflow = 'BROUILLON';

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.ccmvr_asso_delete_draft_dossier(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ccmvr_asso_delete_draft_dossier(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. VERROUILLAGE ANTI-IDOR PROFILES, STRUCTURES & AGENT_TECHNIQUE
-- ------------------------------------------------------------------------------

-- Supprimer l'insertion directe dans profiles (uniquement via RPC / Edge Function)
DROP POLICY IF EXISTS "Profiles_insert_self_asso" ON public.profiles;

DROP POLICY IF EXISTS "Profiles_update_self_asso" ON public.profiles;
CREATE POLICY "Profiles_update_self_asso" ON public.profiles FOR UPDATE TO authenticated
    USING (id = auth.uid() AND (public.ccmvr_is_admin() OR public.ccmvr_user_role() = 'association'))
    WITH CHECK (
        id = auth.uid()
        AND (
            public.ccmvr_is_admin()
            OR (
                role = 'association'
                AND pole_code IS NULL
                AND structure_id IS NOT DISTINCT FROM public.ccmvr_user_structure_id()
            )
        )
    );

CREATE OR REPLACE FUNCTION public.ccmvr_guard_profiles_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.ccmvr_is_admin() THEN
        IF NEW.role IS DISTINCT FROM OLD.role
           OR NEW.pole_code IS DISTINCT FROM OLD.pole_code
           OR NEW.structure_id IS DISTINCT FROM OLD.structure_id
           OR NEW.permissions IS DISTINCT FROM OLD.permissions THEN
            RAISE EXCEPTION 'Modification non autorisée des privilèges ou du rattachement du profil.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_update ON public.profiles;
CREATE TRIGGER trg_guard_profiles_update
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.ccmvr_guard_profiles_update();

-- Suppression du droit INSERT direct sur structures pour association / null
DROP POLICY IF EXISTS "Structures_insert_auth_asso" ON public.structures;
CREATE POLICY "Structures_insert_auth_asso" ON public.structures FOR INSERT TO authenticated
    WITH CHECK (public.ccmvr_is_admin() OR public.ccmvr_user_role() = 'pole_metier');

-- Retrait de agent_technique du SELECT complet structures (qui contient IBAN/BIC)
DROP POLICY IF EXISTS "Structures_select_staff_or_own" ON public.structures;
CREATE POLICY "Structures_select_staff_or_own" ON public.structures FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_staff()
        OR id = public.ccmvr_user_structure_id()
    );

-- Vue annuaire allégée (sans IBAN/BIC) pour les agents techniques terrain
DROP VIEW IF EXISTS public.v_structures_directory;
CREATE VIEW public.v_structures_directory AS
SELECT
    s.id,
    s.siret,
    s.rna,
    s.nom_officiel,
    s.nom_dusage,
    s.adresse_siege,
    s.code_postal,
    s.ville,
    s.email_contact,
    s.telephone,
    s.representant_nom,
    s.representant_prenom,
    s.representant_fonction,
    s.created_at,
    s.updated_at
FROM public.structures s
WHERE public.ccmvr_is_staff()
   OR public.ccmvr_user_role() = 'agent_technique'
   OR s.id = public.ccmvr_user_structure_id();

GRANT SELECT ON public.v_structures_directory TO authenticated;
REVOKE ALL ON public.v_structures_directory FROM anon;

-- Trigger verrouillant les champs certifiés INSEE côté association
CREATE OR REPLACE FUNCTION public.ccmvr_guard_structures_asso_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF public.ccmvr_user_role() = 'association' THEN
        IF NULLIF(trim(OLD.siret), '') IS NOT NULL AND NEW.siret IS DISTINCT FROM OLD.siret THEN
            RAISE EXCEPTION 'Le SIRET certifié INSEE ne peut être modifié que par le Contrôle de Gestion.';
        END IF;
        IF NULLIF(trim(OLD.nom_officiel), '') IS NOT NULL AND NEW.nom_officiel IS DISTINCT FROM OLD.nom_officiel THEN
            RAISE EXCEPTION 'La dénomination officielle ne peut être modifiée que par le Contrôle de Gestion.';
        END IF;
        IF NULLIF(trim(OLD.rna), '') IS NOT NULL AND NEW.rna IS DISTINCT FROM OLD.rna THEN
            RAISE EXCEPTION 'Le numéro RNA ne peut être modifié que par le Contrôle de Gestion.';
        END IF;
        IF NULLIF(trim(OLD.adresse_siege), '') IS NOT NULL AND NEW.adresse_siege IS DISTINCT FROM OLD.adresse_siege THEN
            RAISE EXCEPTION 'L''adresse certifiée du siège ne peut être modifiée que par le Contrôle de Gestion.';
        END IF;
        IF NULLIF(trim(OLD.code_postal), '') IS NOT NULL AND NEW.code_postal IS DISTINCT FROM OLD.code_postal THEN
            RAISE EXCEPTION 'Le code postal certifié ne peut être modifié que par le Contrôle de Gestion.';
        END IF;
        IF NULLIF(trim(OLD.ville), '') IS NOT NULL AND NEW.ville IS DISTINCT FROM OLD.ville THEN
            RAISE EXCEPTION 'La commune certifiée ne peut être modifiée que par le Contrôle de Gestion.';
        END IF;
        IF OLD.date_signature_cer IS NOT NULL AND NEW.date_signature_cer IS DISTINCT FROM OLD.date_signature_cer THEN
            RAISE EXCEPTION 'La date de souscription du CER est verrouillée.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_structures_asso_update ON public.structures;
CREATE TRIGGER trg_guard_structures_asso_update
    BEFORE UPDATE ON public.structures
    FOR EACH ROW EXECUTE FUNCTION public.ccmvr_guard_structures_asso_update();

-- Durcissement de la revendication d'une structure préexistante dans ccmvr_register_association_structure
CREATE OR REPLACE FUNCTION public.ccmvr_register_association_structure(
    p_siret text,
    p_rna text DEFAULT '',
    p_nom_officiel text DEFAULT '',
    p_nom_dusage text DEFAULT '',
    p_adresse_siege text DEFAULT '',
    p_code_postal text DEFAULT '',
    p_ville text DEFAULT '',
    p_email_contact text DEFAULT '',
    p_telephone text DEFAULT '',
    p_representant_prenom text DEFAULT '',
    p_representant_nom text DEFAULT '',
    p_representant_fonction text DEFAULT 'Président(e)',
    p_signataire_cer_nom text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid;
    v_existing_role text;
    v_existing_structure_id uuid;
    v_auth_email text;
    v_siret text;
    v_fonction text;
    v_signataire text;
    v_struct public.structures%ROWTYPE;
    v_already_claimed boolean := FALSE;
    v_existing_contact text;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentification requise.';
    END IF;

    SELECT role, structure_id INTO v_existing_role, v_existing_structure_id
    FROM public.profiles
    WHERE id = v_uid
    LIMIT 1;

    IF v_existing_role IS NOT NULL AND v_existing_role <> 'association' THEN
        RAISE EXCEPTION 'Action réservée aux comptes associations.';
    END IF;

    v_siret := regexp_replace(COALESCE(p_siret, ''), '\s+', '', 'g');
    IF char_length(v_siret) <> 14 THEN
        RAISE EXCEPTION 'SIRET invalide (14 chiffres requis).';
    END IF;

    SELECT lower(email) INTO v_auth_email
    FROM auth.users
    WHERE id = v_uid
    LIMIT 1;

    IF v_auth_email IS NULL THEN
        RAISE EXCEPTION 'Compte utilisateur introuvable.';
    END IF;

    v_fonction := COALESCE(
        NULLIF(trim(regexp_replace(COALESCE(p_representant_fonction, ''), '\s*\([^)]*\)\s*$', '')), ''),
        'Président(e)'
    );
    v_signataire := COALESCE(
        NULLIF(trim(p_signataire_cer_nom), ''),
        NULLIF(trim(COALESCE(p_representant_prenom, '') || ' ' || COALESCE(p_representant_nom, '')), '')
    );

    SELECT * INTO v_struct
    FROM public.structures
    WHERE siret = v_siret
    LIMIT 1;

    IF FOUND THEN
        SELECT EXISTS(
            SELECT 1
            FROM public.profiles
            WHERE structure_id = v_struct.id
              AND id <> v_uid
        ) INTO v_already_claimed;

        IF v_already_claimed THEN
            RAISE EXCEPTION 'Cette association (SIRET %) dispose déjà d''un compte actif sur le portail. Veuillez vous connecter ou utiliser « Mot de passe oublié ».', v_siret;
        END IF;
        IF v_existing_structure_id IS NOT NULL AND v_existing_structure_id <> v_struct.id THEN
            RAISE EXCEPTION 'Ce compte utilisateur est déjà rattaché à une autre structure associative.';
        END IF;

        v_existing_contact := lower(trim(COALESCE(v_struct.email_contact, '')));
        IF v_existing_contact <> ''
           AND v_existing_contact !~ '@association\.local$'
           AND v_existing_contact <> v_auth_email THEN
            RAISE EXCEPTION 'Cette structure pré-enregistrée est rattachée à une autre adresse de contact officielle. Contactez le Contrôle de Gestion CCMVR pour activer ce compte.';
        END IF;

        UPDATE public.structures
        SET
            rna = COALESCE(NULLIF(trim(rna), ''), NULLIF(trim(p_rna), '')),
            nom_dusage = COALESCE(NULLIF(trim(nom_dusage), ''), NULLIF(trim(p_nom_dusage), ''), nom_officiel),
            adresse_siege = COALESCE(NULLIF(trim(adresse_siege), ''), NULLIF(trim(p_adresse_siege), '')),
            code_postal = COALESCE(NULLIF(trim(code_postal), ''), NULLIF(trim(p_code_postal), '')),
            ville = COALESCE(NULLIF(trim(ville), ''), NULLIF(trim(p_ville), '')),
            email_contact = COALESCE(NULLIF(lower(trim(p_email_contact)), ''), v_auth_email, email_contact),
            telephone = COALESCE(NULLIF(trim(p_telephone), ''), telephone),
            representant_prenom = COALESCE(NULLIF(trim(p_representant_prenom), ''), representant_prenom),
            representant_nom = COALESCE(NULLIF(trim(p_representant_nom), ''), representant_nom),
            representant_fonction = COALESCE(NULLIF(v_fonction, ''), representant_fonction),
            signataire_cer_nom = COALESCE(v_signataire, signataire_cer_nom),
            date_signature_cer = COALESCE(date_signature_cer, NOW()),
            updated_at = NOW()
        WHERE id = v_struct.id
        RETURNING * INTO v_struct;
    ELSE
        IF v_existing_structure_id IS NOT NULL THEN
            RAISE EXCEPTION 'Ce compte utilisateur est déjà rattaché à une structure associative existante.';
        END IF;
        IF NULLIF(trim(p_nom_officiel), '') IS NULL THEN
            RAISE EXCEPTION 'Nom officiel de l''association requis.';
        END IF;

        INSERT INTO public.structures (
            siret, rna, nom_officiel, nom_dusage, adresse_siege, code_postal, ville,
            email_contact, telephone, representant_prenom, representant_nom, representant_fonction,
            iban, bic, signataire_cer_nom, date_signature_cer
        ) VALUES (
            v_siret,
            NULLIF(trim(p_rna), ''),
            trim(p_nom_officiel),
            COALESCE(NULLIF(trim(p_nom_dusage), ''), trim(p_nom_officiel)),
            NULLIF(trim(p_adresse_siege), ''),
            NULLIF(trim(p_code_postal), ''),
            NULLIF(trim(p_ville), ''),
            COALESCE(NULLIF(lower(trim(p_email_contact)), ''), v_auth_email),
            NULLIF(trim(p_telephone), ''),
            NULLIF(trim(p_representant_prenom), ''),
            NULLIF(trim(p_representant_nom), ''),
            v_fonction,
            '',
            '',
            v_signataire,
            NOW()
        )
        RETURNING * INTO v_struct;
    END IF;

    INSERT INTO public.profiles (
        id, email, nom_complet, role, pole_code, structure_id, updated_at
    ) VALUES (
        v_uid,
        v_auth_email,
        COALESCE(
            NULLIF(trim(COALESCE(p_representant_prenom, '') || ' ' || COALESCE(p_representant_nom, '')), ''),
            v_struct.nom_officiel
        ),
        'association',
        NULL,
        v_struct.id,
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        nom_complet = COALESCE(NULLIF(EXCLUDED.nom_complet, ''), public.profiles.nom_complet),
        role = 'association',
        pole_code = NULL,
        structure_id = EXCLUDED.structure_id,
        updated_at = NOW();

    RETURN to_jsonb(v_struct);
END;
$$;

REVOKE ALL ON FUNCTION public.ccmvr_register_association_structure(text, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ccmvr_register_association_structure(text, text, text, text, text, text, text, text, text, text, text, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. GARDE-FOUS DOSSIERS, CONVENTIONS, PRESTATIONS MINIBUS & INTERVENTIONS TECH
-- ------------------------------------------------------------------------------

-- 4.1 Protection renforcée sur dossiers_subventions (association & pole_metier)
CREATE OR REPLACE FUNCTION public.ccmvr_guard_dossier_association_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
BEGIN
    v_role := public.ccmvr_user_role();
    IF v_role = 'association' OR v_role IS NULL THEN
        IF TG_OP = 'INSERT' THEN
            NEW.montant_propose_pole := NULL;
            NEW.montant_vote := NULL;
            NEW.notes_internes_cdg := NULL;
            NEW.date_visa_cdg := NULL;
            NEW.date_vote_conseil := NULL;
            NEW.date_avis_pole := NULL;
            NEW.date_retour_cdg := NULL;
            NEW.date_commission := NULL;
            NEW.historique_etapes := '[]'::jsonb;
            IF NEW.statut_workflow NOT IN ('BROUILLON', 'DEPOSE') THEN
                NEW.statut_workflow := 'DEPOSE';
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            NEW.montant_propose_pole := OLD.montant_propose_pole;
            NEW.montant_vote := OLD.montant_vote;
            NEW.notes_internes_cdg := OLD.notes_internes_cdg;
            NEW.date_visa_cdg := OLD.date_visa_cdg;
            NEW.date_vote_conseil := OLD.date_vote_conseil;
            NEW.date_avis_pole := OLD.date_avis_pole;
            NEW.date_retour_cdg := OLD.date_retour_cdg;
            NEW.date_commission := OLD.date_commission;
            NEW.historique_etapes := OLD.historique_etapes;
            NEW.code_hex := OLD.code_hex;
            NEW.pole_id := OLD.pole_id;
            IF OLD.statut_workflow NOT IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS') THEN
                RAISE EXCEPTION 'Modification interdite : dossier déjà en cours d''instruction.';
            END IF;
            IF NEW.statut_workflow NOT IN ('BROUILLON', 'DEPOSE', 'RETOUR_INCOMPLET_SOUMIS') THEN
                NEW.statut_workflow := 'RETOUR_INCOMPLET_SOUMIS';
            END IF;
        END IF;
    ELSIF v_role = 'pole_metier' AND TG_OP = 'UPDATE' THEN
        IF NEW.montant_vote IS DISTINCT FROM OLD.montant_vote
           OR NEW.date_visa_cdg IS DISTINCT FROM OLD.date_visa_cdg
           OR NEW.notes_internes_cdg IS DISTINCT FROM OLD.notes_internes_cdg
           OR NEW.date_vote_conseil IS DISTINCT FROM OLD.date_vote_conseil
           OR NEW.date_commission IS DISTINCT FROM OLD.date_commission THEN
            RAISE EXCEPTION 'Action réservée au Contrôle de Gestion / Conseil Communautaire.';
        END IF;
        IF NEW.statut_workflow IS DISTINCT FROM OLD.statut_workflow
           AND NEW.statut_workflow IN ('VISE_CDG', 'VALIDE_COMMISSION', 'VOTE_CONSEIL', 'RETOUR_CDG_POLE') THEN
            RAISE EXCEPTION 'Seul le Contrôle de Gestion peut acter cette étape de validation.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 4.2 Conventions : masquage avant transmission + trigger anti-falsification + restriction régie
DROP POLICY IF EXISTS "Conventions_select_scoped" ON public.conventions;
CREATE POLICY "Conventions_select_scoped" ON public.conventions FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_is_elu()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
            AND type_convention IN ('MINIBUS', 'CONV_MINIBUS', 'LOCAUX', 'CONV_LOCAUX', 'PERSONNEL', 'CONV_PERSONNEL', 'MATERIEL'))
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND statut_signature NOT IN ('ATTENTE_TRANSMISSION', 'ATTENTE_VISA_CDG')
        )
    );

DROP POLICY IF EXISTS "Conventions_write_staff" ON public.conventions;
CREATE POLICY "Conventions_write_staff" ON public.conventions FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (
            public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
            AND type_convention IN ('MINIBUS', 'CONV_MINIBUS', 'LOCAUX', 'CONV_LOCAUX', 'PERSONNEL', 'CONV_PERSONNEL', 'MATERIEL')
        )
    );

DROP POLICY IF EXISTS "Conventions_update_scoped" ON public.conventions;
CREATE POLICY "Conventions_update_scoped" ON public.conventions FOR UPDATE TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (
            public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
            AND type_convention IN ('MINIBUS', 'CONV_MINIBUS', 'LOCAUX', 'CONV_LOCAUX', 'PERSONNEL', 'CONV_PERSONNEL', 'MATERIEL')
        )
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND statut_signature IN ('TRANSMIS_ASSO', 'SIGNE_CCMVR')
        )
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (
            public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
            AND type_convention IN ('MINIBUS', 'CONV_MINIBUS', 'LOCAUX', 'CONV_LOCAUX', 'PERSONNEL', 'CONV_PERSONNEL', 'MATERIEL')
        )
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND statut_signature IN ('TRANSMIS_ASSO', 'SIGNE_CCMVR', 'SIGNE_ASSO', 'VALIDE')
        )
    );

CREATE OR REPLACE FUNCTION public.ccmvr_guard_conventions_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
BEGIN
    v_role := public.ccmvr_user_role();
    IF v_role = 'association' AND TG_OP = 'UPDATE' THEN
        IF NEW.code_hex IS DISTINCT FROM OLD.code_hex
           OR NEW.structure_id IS DISTINCT FROM OLD.structure_id
           OR NEW.dossier_id IS DISTINCT FROM OLD.dossier_id
           OR NEW.pole_id IS DISTINCT FROM OLD.pole_id
           OR NEW.type_convention IS DISTINCT FROM OLD.type_convention
           OR NEW.date_debut IS DISTINCT FROM OLD.date_debut
           OR NEW.date_fin IS DISTINCT FROM OLD.date_fin
           OR NEW.duree_mois IS DISTINCT FROM OLD.duree_mois
           OR NEW.date_signature_ccmvr IS DISTINCT FROM OLD.date_signature_ccmvr
           OR NEW.audit_signature_ccmvr IS DISTINCT FROM OLD.audit_signature_ccmvr
           OR NEW.nom_fichier_docx IS DISTINCT FROM OLD.nom_fichier_docx
           OR NEW.nom_fichier_pdf IS DISTINCT FROM OLD.nom_fichier_pdf
           OR NEW.scan_storage_path IS DISTINCT FROM OLD.scan_storage_path
           OR NEW.custom_meta IS DISTINCT FROM OLD.custom_meta
           OR NEW.visa_cdg_valide IS DISTINCT FROM OLD.visa_cdg_valide
           OR NEW.date_visa_cdg IS DISTINCT FROM OLD.date_visa_cdg
           OR NEW.parent_convention_id IS DISTINCT FROM OLD.parent_convention_id
           OR NEW.montant_delta IS DISTINCT FROM OLD.montant_delta
           OR NEW.montant_nouveau IS DISTINCT FROM OLD.montant_nouveau THEN
            RAISE EXCEPTION 'Modification des clauses, montants ou signature Présidente interdite pour une association.';
        END IF;
        IF OLD.statut_signature NOT IN ('TRANSMIS_ASSO', 'SIGNE_CCMVR') THEN
            RAISE EXCEPTION 'Cette convention n''est pas ouverte à la signature association.';
        END IF;
        IF NEW.statut_signature = 'VALIDE' AND OLD.date_signature_ccmvr IS NULL THEN
            RAISE EXCEPTION 'La convention ne peut devenir exécutoire sans signature préalable de la Présidente CCMVR.';
        END IF;
        IF NEW.statut_signature NOT IN ('SIGNE_ASSO', 'VALIDE') THEN
            RAISE EXCEPTION 'Statut de signature cible invalide pour une association.';
        END IF;
    ELSIF v_role = 'pole_metier' AND TG_OP = 'UPDATE' THEN
        IF NEW.visa_cdg_valide IS DISTINCT FROM OLD.visa_cdg_valide
           OR NEW.date_visa_cdg IS DISTINCT FROM OLD.date_visa_cdg THEN
            RAISE EXCEPTION 'Le visa Contrôle de Gestion sur un avenant est réservé à l''administrateur.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_conventions_write ON public.conventions;
CREATE TRIGGER trg_guard_conventions_write
    BEFORE UPDATE ON public.conventions
    FOR EACH ROW EXECUTE FUNCTION public.ccmvr_guard_conventions_write();

-- 4.3 Prestations Minibus : type MINIBUS_KM, tarif officiel & quantité >= 0
DROP POLICY IF EXISTS "Prestations_insert_asso_minibus" ON public.prestations_nature_consommees;
CREATE POLICY "Prestations_insert_asso_minibus" ON public.prestations_nature_consommees FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_user_role() = 'association'
        AND structure_id = public.ccmvr_user_structure_id()
        AND statut = 'DEMANDE_RESERVATION'
        AND quantite >= 0
        AND EXISTS (
            SELECT 1 FROM public.types_prestations_nature t
            WHERE t.id = type_prestation_id AND t.code = 'MINIBUS_KM'
        )
        AND (
            NOT EXISTS (
                SELECT 1 FROM public.tarifs_millesimes tm
                WHERE tm.type_prestation_id = prestations_nature_consommees.type_prestation_id
                  AND tm.annee_millesime = prestations_nature_consommees.annee
            )
            OR EXISTS (
                SELECT 1 FROM public.tarifs_millesimes tm
                WHERE tm.type_prestation_id = prestations_nature_consommees.type_prestation_id
                  AND tm.annee_millesime = prestations_nature_consommees.annee
                  AND prestations_nature_consommees.tarif_unitaire_applique = tm.tarif_unitaire_ht
            )
        )
        AND EXISTS (
            SELECT 1 FROM public.conventions c
            WHERE c.structure_id = public.ccmvr_user_structure_id()
              AND c.statut_signature = 'VALIDE'
              AND (
                  upper(COALESCE(c.type_convention, '')) LIKE '%MINIBUS%'
                  OR upper(COALESCE(c.nom_fichier_docx, '')) LIKE '%MINIBUS%'
              )
        )
    );

CREATE OR REPLACE FUNCTION public.ccmvr_guard_prestation_asso_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF public.ccmvr_user_role() = 'association' THEN
        IF NEW.structure_id IS DISTINCT FROM OLD.structure_id
           OR NEW.dossier_id IS DISTINCT FROM OLD.dossier_id
           OR NEW.type_prestation_id IS DISTINCT FROM OLD.type_prestation_id
           OR NEW.annee IS DISTINCT FROM OLD.annee
           OR NEW.tarif_unitaire_applique IS DISTINCT FROM OLD.tarif_unitaire_applique THEN
            RAISE EXCEPTION 'Modification non autorisée des paramètres comptables de la prestation.';
        END IF;
        IF NEW.quantite < 0 THEN
            RAISE EXCEPTION 'Quantité invalide.';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.types_prestations_nature t
            WHERE t.id = OLD.type_prestation_id AND t.code = 'MINIBUS_KM'
        ) THEN
            RAISE EXCEPTION 'Seules les réservations Minibus peuvent être mises à jour par une association.';
        END IF;
        IF OLD.statut NOT IN ('DEMANDE_RESERVATION', 'RESERVE', 'CONFIRME') THEN
            RAISE EXCEPTION 'Prestation verrouillée : état des lieux déjà clôturé.';
        END IF;
        IF NEW.statut NOT IN (OLD.statut, 'VALIDE') THEN
            RAISE EXCEPTION 'Transition de statut non autorisée pour une association.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 4.4 Interventions techniques : cloisonner UPDATE de agent_technique à ses propres déclarations
DROP POLICY IF EXISTS "Interventions_update_internal" ON public.interventions_techniques;
CREATE POLICY "Interventions_update_internal" ON public.interventions_techniques FOR UPDATE TO authenticated
    USING (
        public.ccmvr_is_staff()
        OR (
            public.ccmvr_user_role() = 'agent_technique'
            AND agent_declarant_id IN (
                SELECT a.id FROM public.agents_techniques a WHERE a.auth_user_id = auth.uid()
            )
        )
    )
    WITH CHECK (
        public.ccmvr_is_staff()
        OR (
            public.ccmvr_user_role() = 'agent_technique'
            AND agent_declarant_id IN (
                SELECT a.id FROM public.agents_techniques a WHERE a.auth_user_id = auth.uid()
            )
        )
    );

-- ------------------------------------------------------------------------------
-- 5. BUCKET STORAGE PRIVÉ `justificatifs-subventions` (CLOISONNÉ + MIME/TAILLE)
-- ------------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'justificatifs-subventions',
    'justificatifs-subventions',
    false,
    10485760,
    ARRAY[
        'application/pdf',
        'image/jpeg',
        'image/png',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 10485760,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth" ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_is_elu()
            OR (
                public.ccmvr_user_role() = 'pole_metier'
                AND (
                    EXISTS (
                        SELECT 1 FROM public.dossiers_subventions d
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE (d.id::text = split_part(name, '/', 1) OR d.id::text = split_part(name, '/', 2))
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1 FROM public.justificatifs_dossiers j
                        JOIN public.dossiers_subventions d ON d.id = j.dossier_id
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE j.storage_path = name AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1 FROM public.conventions c
                        JOIN public.poles p ON p.id = c.pole_id
                        WHERE c.scan_storage_path = name AND p.code = public.ccmvr_user_pole_code()
                    )
                )
            )
            OR (
                public.ccmvr_user_role() = 'association'
                AND (
                    split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
                    OR (
                        split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
                        AND public.ccmvr_asso_owns_dossier(split_part(name, '/', 1)::uuid, FALSE)
                    )
                )
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_insert_auth" ON storage.objects;
CREATE POLICY "Justificatifs_insert_auth" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_user_role() = 'pole_metier'
            OR (
                public.ccmvr_user_role() = 'association'
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_update_auth" ON storage.objects;
CREATE POLICY "Justificatifs_update_auth" ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_user_role() = 'pole_metier'
            OR (
                public.ccmvr_user_role() = 'association'
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
            )
        )
    )
    WITH CHECK (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_user_role() = 'pole_metier'
            OR (
                public.ccmvr_user_role() = 'association'
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_delete_sync_relais" ON storage.objects;
CREATE POLICY "Justificatifs_delete_sync_relais" ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR (
                public.ccmvr_user_role() = 'pole_metier'
                AND EXISTS (
                    SELECT 1 FROM public.dossiers_subventions d
                    JOIN public.poles p ON p.id = d.pole_id
                    WHERE (d.id::text = split_part(name, '/', 1) OR d.id::text = split_part(name, '/', 2))
                      AND p.code = public.ccmvr_user_pole_code()
                )
            )
            OR (
                public.ccmvr_user_role() = 'association'
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
            )
        )
    );

-- ------------------------------------------------------------------------------
-- 6. ENFANCE 2027 : MASQUAGE SECRETS ÉLUS, BLOCAGE SPAM ANON & RATIO/OVERFLOW SQL
-- ------------------------------------------------------------------------------

-- 6.1 Vues sécurisées Élus (aucun access_token, code_acces ni admin_notes)
DROP VIEW IF EXISTS public.v_demandesub2027_associations_elu;
CREATE VIEW public.v_demandesub2027_associations_elu AS
SELECT
    id,
    siren,
    siret_siege,
    nom,
    commune,
    email_contact,
    structure_id,
    created_by_self,
    is_verified,
    created_at,
    updated_at
FROM public.demandesub2027_associations
WHERE public.ccmvr_can_read_enfance_2027();

GRANT SELECT ON public.v_demandesub2027_associations_elu TO authenticated;
REVOKE ALL ON public.v_demandesub2027_associations_elu FROM anon;

DROP VIEW IF EXISTS public.v_demandesub2027_dossiers_elu;
CREATE VIEW public.v_demandesub2027_dossiers_elu AS
SELECT
    id,
    association_id,
    annee_campagne,
    parcours,
    statut,
    declarant_nom,
    nb_min_ca_statuts,
    nb_adherents,
    membres_ca,
    membres_bureau,
    subv_ccmvr_histo,
    subvention_demandee_total,
    motivation_globale,
    projet_asso_2026,
    projet_asso_2027,
    rh_globales,
    commentaire_charges,
    commentaire_recettes,
    no_cr_n1,
    no_bilan_n1,
    declaration,
    submitted_at,
    validated_at,
    admin_simulation_params,
    portail_dossier_id,
    updated_by_email,
    created_at,
    updated_at
FROM public.demandesub2027_dossiers
WHERE public.ccmvr_can_read_enfance_2027()
  AND statut <> 'non_commence';

GRANT SELECT ON public.v_demandesub2027_dossiers_elu TO authenticated;
REVOKE ALL ON public.v_demandesub2027_dossiers_elu FROM anon;

-- Restreindre le SELECT direct des tables brutes (avec access_token / admin_notes) au staff en écriture
DROP POLICY IF EXISTS demandesub2027_staff_select_asso ON public.demandesub2027_associations;
CREATE POLICY demandesub2027_staff_select_asso ON public.demandesub2027_associations
    FOR SELECT TO authenticated
    USING (public.ccmvr_can_write_enfance_2027());

DROP POLICY IF EXISTS demandesub2027_staff_select_dossiers ON public.demandesub2027_dossiers;
CREATE POLICY demandesub2027_staff_select_dossiers ON public.demandesub2027_dossiers
    FOR SELECT TO authenticated
    USING (public.ccmvr_can_write_enfance_2027());

-- Bloquer la création anonyme de fiches non vérifiées (passer par compte Portail vérifié ou admin)
REVOKE EXECUTE ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text) TO authenticated;

-- 6.2 Réconciliation canonique de demandesub2027_sync_to_portail_dossier (ratios + protection overflow NUMERIC(5,2))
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
  v_tot_60_62 numeric(12,2) := 0;
  v_tot_70_73 numeric(12,2) := 0;
  v_tot_74 numeric(12,2) := 0;
  v_tot_chg numeric(12,2) := 0;
  v_tot_prod numeric(12,2) := 0;
  v_base_treso numeric(12,2) := 0;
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
    IF v_is_staff OR v_existing_wf IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS') THEN
      IF p_force_statut IS NOT NULL AND v_is_staff THEN
        v_target_wf := p_force_statut;
      ELSIF v_existing_wf = 'INCOMPLET' THEN
        v_target_wf := 'RETOUR_INCOMPLET_SOUMIS';
      ELSIF v_existing_wf IS NOT NULL AND v_existing_wf NOT IN ('BROUILLON', 'INCOMPLET') THEN
        v_target_wf := v_existing_wf;
      ELSIF v_dos.statut IN ('soumis', 'valide') THEN
        v_target_wf := 'DEPOSE';
      ELSE
        v_target_wf := v_existing_wf;
      END IF;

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

  v_tot_60_62 := coalesce(
    v_chg.total_60_61_62,
    coalesce(v_chg.c60212_fournitures,0) + coalesce(v_chg.c60214_alimentation,0) + coalesce(v_chg.c60635_petit_equip,0) +
    coalesce(v_chg.c611_prestations,0) + coalesce(v_chg.c6132_loyer,0) + coalesce(v_chg.c6135_loc_materiel,0) +
    coalesce(v_chg.c6156_maintenance,0) + coalesce(v_chg.c621_personnel_ext,0) + coalesce(v_chg.c622_honoraires,0) +
    coalesce(v_chg.c624_transport,0) + coalesce(v_chg.autres_60_61_62_saisi,0)
  );
  v_tot_chg := v_tot_60_62 + coalesce(v_chg.c63_impots,0) + coalesce(v_chg.c64_personnel,0) + coalesce(v_chg.c65_autres_gestion,0) +
    coalesce(v_chg.c66_financieres,0) + coalesce(v_chg.c67_exceptionnelles,0) + coalesce(v_chg.c68_dotations,0);

  v_tot_70_73 := coalesce(
    v_rec.total_70_73,
    coalesce(v_rec.r70_familles,0) + coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + coalesce(v_rec.r70_75_cotisations,0)
  );
  v_tot_74 := coalesce(
    v_rec.total_74,
    coalesce(v_rec.r74_ccmvr,0) + coalesce(v_rec.r74_ajc,0)
  );
  v_tot_prod := v_tot_70_73 + v_tot_74 + coalesce(v_rec.r76_financiers,0) + coalesce(v_rec.r77_exceptionnels,0) +
    coalesce(v_rec.r78_reprises,0) + coalesce(v_rec.r79_transferts,0) + coalesce(v_rec.r75_autres,0);

  v_treso := coalesce(v_bil.disponibilites, 0) + coalesce(v_bil.vmp, 0);
  v_base_treso := v_tot_chg - coalesce(v_chg.c68_dotations, 0);
  IF v_base_treso > 0 THEN
    v_treso_mois := LEAST(999.99, GREATEST(-999.99, round((v_treso / (v_base_treso / 12.0))::numeric, 2)));
  END IF;
  IF v_tot_prod > 0 THEN
    v_dep_pub := LEAST(100, GREATEST(0, round(((coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + v_tot_74) / v_tot_prod * 100.0)::numeric, 2)));
    v_dep_ccmvr := LEAST(100, GREATEST(0, round((coalesce(v_dos.subvention_demandee_total, 0) / v_tot_prod * 100.0)::numeric, 2)));
  END IF;
  v_caf := (v_tot_prod - v_tot_chg) + coalesce(v_chg.c68_dotations, 0) - coalesce(v_rec.r78_reprises, 0);
  v_frng := coalesce(v_bil.fonds_propres_total, 0) + coalesce(v_bil.fonds_dedies, 0) + coalesce(v_bil.provisions, 0)
          + coalesce(v_bil.dettes_plus_1an, 0) - coalesce(v_bil.actif_immobilise, 0);

  INSERT INTO public.budgets_exercices (
    dossier_id, annee, type_formulaire, total_charges, total_produits, charges_personnel,
    achats_charges_externes, subventions_publiques_total, subvention_ccmvr_demandee, cotisations,
    tresorerie_banque, fonds_propres_reserves, actif_circulant, dettes_court_terme, frng_calcule,
    tresorerie_mois_charges, taux_dependance_publique, taux_dependance_ccmvr, caf_calculee,
    alerte_tresorerie_surplus, alerte_continuite_fragile
  )
  VALUES (
    v_portail_id, 2027, CASE WHEN coalesce(v_dos.subvention_demandee_total, 0) >= 23000 THEN 'ANALYTIQUE' ELSE 'SIMPLIFIE' END,
    v_tot_chg, v_tot_prod, coalesce(v_chg.c64_personnel, 0),
    v_tot_60_62, v_tot_74, coalesce(v_dos.subvention_demandee_total, 0), coalesce(v_rec.r70_75_cotisations, 0),
    v_treso, coalesce(v_bil.fonds_propres_total, 0), coalesce(v_bil.actif_circulant_total, v_treso), coalesce(v_bil.dettes_moins_1an, 0),
    v_frng, v_treso_mois, v_dep_pub, v_dep_ccmvr, v_caf,
    (v_treso_mois > 5.0), (v_frng < 0 AND v_treso_mois < 3.0)
  )
  ON CONFLICT (dossier_id) DO UPDATE SET
    type_formulaire = EXCLUDED.type_formulaire,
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

REVOKE ALL ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) FROM PUBLIC, anon, authenticated;
