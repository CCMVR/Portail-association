-- ==============================================================================
-- MIGRATION v6.2.0 : DURCISSEMENT POST-AUDIT (RLS, VUES, METADATA, CONVENTIONS, ENFANCE)
-- Communauté de Communes Marches du Velay Rochebaron (CCMVR)
-- 100 % Idempotent — Exécuter dans Supabase SQL Editor après sql/00 à sql/06.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- A. COLONNE DEDIEE metadata JSONB SUR dossiers_subventions + BACKFILL SUR
-- ------------------------------------------------------------------------------
ALTER TABLE public.dossiers_subventions
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE
    rec RECORD;
    v_parsed JSONB;
    v_human_notes TEXT;
BEGIN
    FOR rec IN
        SELECT id, notes_internes_pole, metadata
        FROM public.dossiers_subventions
        WHERE notes_internes_pole IS NOT NULL
          AND left(trim(notes_internes_pole), 1) = '{'
    LOOP
        BEGIN
            v_parsed := trim(rec.notes_internes_pole)::jsonb;
            IF jsonb_typeof(v_parsed) = 'object' THEN
                v_human_notes := NULLIF(trim(coalesce(v_parsed->>'notes', '')), '');
                UPDATE public.dossiers_subventions
                SET metadata = v_parsed || coalesce(rec.metadata, '{}'::jsonb),
                    notes_internes_pole = v_human_notes
                WHERE id = rec.id;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            -- Ignorer les blobs non JSON valides sans bloquer la migration
            NULL;
        END;
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- B. VUES SECURISEES ASSOCIATIONS & ELUS (MASQUAGE STRICT NOTES & IBAN/BIC)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ccmvr_elu_can_read_dossier(p_dossier_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.ccmvr_is_elu()
       AND EXISTS (
           SELECT 1
           FROM public.dossiers_subventions d
           WHERE d.id = p_dossier_id
             AND d.statut_workflow <> 'BROUILLON'
       );
$$;

REVOKE ALL ON FUNCTION public.ccmvr_elu_can_read_dossier(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ccmvr_elu_can_read_dossier(UUID) TO authenticated;

-- Vue Association (expose metadata, masque notes_internes_pole et notes_internes_cdg)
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
    d.document_complementaire_nom,
    d.metadata
FROM public.dossiers_subventions d
WHERE d.structure_id = public.ccmvr_user_structure_id();

GRANT SELECT ON public.v_dossiers_association TO authenticated;
REVOKE ALL ON public.v_dossiers_association FROM anon;

-- Vue Élus : dossiers sans notes internes instructeurs/CdG
DROP VIEW IF EXISTS public.v_dossiers_elu;
CREATE VIEW public.v_dossiers_elu AS
SELECT
    d.id,
    d.code_hex,
    d.structure_id,
    d.pole_id,
    d.annee,
    d.intitule_projet,
    d.montant_demande,
    d.montant_propose_pole,
    d.montant_vote,
    d.statut_workflow,
    d.motif_incomplet,
    NULL::TEXT AS notes_internes_pole,
    NULL::TEXT AS notes_internes_cdg,
    d.date_depot,
    d.date_visa_cdg,
    d.date_vote_conseil,
    d.date_avis_pole,
    d.date_commission,
    d.nature_demande,
    d.nature_categories,
    d.nature_details,
    d.description_projet,
    d.motivation_demande,
    d.historique_etapes,
    d.commentaire_association,
    d.created_at,
    d.updated_at,
    d.document_complementaire_path,
    d.document_complementaire_nom,
    (coalesce(d.metadata, '{}'::jsonb) - 'notes' - 'notes_internes') AS metadata
FROM public.dossiers_subventions d
WHERE (public.ccmvr_is_elu() OR public.ccmvr_is_admin())
  AND d.statut_workflow <> 'BROUILLON';

GRANT SELECT ON public.v_dossiers_elu TO authenticated;
REVOKE ALL ON public.v_dossiers_elu FROM anon;

-- Vue Élus : structures sans IBAN / BIC
DROP VIEW IF EXISTS public.v_structures_elu;
CREATE VIEW public.v_structures_elu AS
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
    NULL::TEXT AS iban,
    NULL::TEXT AS bic,
    s.date_signature_cer,
    s.signataire_cer_nom,
    s.signataires_habilites,
    s.created_at,
    s.updated_at
FROM public.structures s
WHERE public.ccmvr_is_elu() OR public.ccmvr_is_admin();

GRANT SELECT ON public.v_structures_elu TO authenticated;
REVOKE ALL ON public.v_structures_elu FROM anon;

-- Suppression des SELECT directs des Élus sur structures et dossiers_subventions bruts
DROP POLICY IF EXISTS "Structures_select_elu" ON public.structures;
DROP POLICY IF EXISTS "Dossiers_select_elu" ON public.dossiers_subventions;

-- Mise à jour des politiques annexes pour Élus via helper SECURITY DEFINER
DROP POLICY IF EXISTS "Budgets_select_elu" ON public.budgets_exercices;
DROP POLICY IF EXISTS "Budgets_select_scoped" ON public.budgets_exercices;
CREATE POLICY "Budgets_select_scoped" ON public.budgets_exercices FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_elu_can_read_dossier(dossier_id)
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

DROP POLICY IF EXISTS "Valeurs_select_elu" ON public.valeurs_criteres;
DROP POLICY IF EXISTS "Valeurs_select_scoped" ON public.valeurs_criteres;
CREATE POLICY "Valeurs_select_scoped" ON public.valeurs_criteres FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_elu_can_read_dossier(dossier_id)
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

DROP POLICY IF EXISTS "Justificatifs_meta_select" ON public.justificatifs_dossiers;
CREATE POLICY "Justificatifs_meta_select" ON public.justificatifs_dossiers FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_elu_can_read_dossier(dossier_id)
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

-- ------------------------------------------------------------------------------
-- C & E. PERMISSIONS FINES ASSOCIATIONS (edit_dossiers) + ccmvr_asso_update_dossier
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
    v_struct_id UUID;
BEGIN
    IF public.ccmvr_user_role() <> 'association' THEN
        RETURN FALSE;
    END IF;
    IF p_editable_only AND NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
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
    IF NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
        RAISE EXCEPTION 'Votre compte secondaire est en lecture seule et ne peut pas supprimer un brouillon.';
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
    v_patch_meta JSONB := '{}'::jsonb;
    v_merged_meta JSONB;
    v_nature_details JSONB;
    v_result JSONB;
BEGIN
    IF NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
        RAISE EXCEPTION 'Votre compte secondaire est en lecture seule pour les dossiers de subvention.';
    END IF;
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
        IF v_target_statut = 'DEPOSE' AND NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
            RAISE EXCEPTION 'Seul le compte principal (ou un compte habilité) peut transmettre définitivement une demande.';
        END IF;
    ELSE
        -- Dossier INCOMPLET ou RETOUR_INCOMPLET_SOUMIS
        IF v_target_statut NOT IN ('INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS', 'DEPOSE') THEN
            v_target_statut := 'RETOUR_INCOMPLET_SOUMIS';
        END IF;
        IF v_target_statut IN ('RETOUR_INCOMPLET_SOUMIS', 'DEPOSE') AND NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
            RAISE EXCEPTION 'Seul le compte principal (ou un compte habilité) peut renvoyer les compléments au service instructeur.';
        END IF;
    END IF;

    -- Fusion sécurisée des métadonnées JSONB sans écraser les notes internes du pôle
    v_merged_meta := coalesce(v_existing.metadata, '{}'::jsonb);
    IF p_patch ? 'metadata' AND p_patch->'metadata' IS NOT NULL AND jsonb_typeof(p_patch->'metadata') = 'object' THEN
        v_patch_meta := (p_patch->'metadata') - 'notes' - 'notes_internes';
        v_merged_meta := v_merged_meta || v_patch_meta;
    ELSIF p_patch ? 'notes_internes_pole' AND p_patch->>'notes_internes_pole' IS NOT NULL AND left(trim(p_patch->>'notes_internes_pole'), 1) = '{' THEN
        BEGIN
            v_patch_meta := ((p_patch->>'notes_internes_pole')::jsonb) - 'notes' - 'notes_internes';
            v_merged_meta := v_merged_meta || v_patch_meta;
        EXCEPTION WHEN OTHERS THEN
            v_merged_meta := coalesce(v_existing.metadata, '{}'::jsonb);
        END;
    END IF;

    -- Cast sûr de nature_details (accepte JSONB ou texte JSON/libre)
    v_nature_details := v_existing.nature_details;
    IF p_patch ? 'nature_details' THEN
        IF p_patch->'nature_details' IS NULL OR jsonb_typeof(p_patch->'nature_details') = 'null' THEN
            v_nature_details := NULL;
        ELSIF jsonb_typeof(p_patch->'nature_details') IN ('object', 'array') THEN
            v_nature_details := p_patch->'nature_details';
        ELSIF jsonb_typeof(p_patch->'nature_details') = 'string' THEN
            BEGIN
                IF left(trim(p_patch->>'nature_details'), 1) IN ('{', '[') THEN
                    v_nature_details := (p_patch->>'nature_details')::jsonb;
                ELSE
                    v_nature_details := to_jsonb(p_patch->>'nature_details');
                END IF;
            EXCEPTION WHEN OTHERS THEN
                v_nature_details := to_jsonb(p_patch->>'nature_details');
            END;
        ELSE
            v_nature_details := p_patch->'nature_details';
        END IF;
    END IF;

    UPDATE public.dossiers_subventions
    SET
        intitule_projet = COALESCE(NULLIF(p_patch->>'intitule_projet', ''), intitule_projet),
        montant_demande = CASE WHEN p_patch ? 'montant_demande' THEN COALESCE((p_patch->>'montant_demande')::numeric, montant_demande) ELSE montant_demande END,
        statut_workflow = v_target_statut,
        nature_demande = CASE WHEN p_patch ? 'nature_demande' THEN COALESCE(p_patch->>'nature_demande', nature_demande) ELSE nature_demande END,
        nature_categories = CASE WHEN p_patch ? 'nature_categories' THEN COALESCE(p_patch->'nature_categories', nature_categories) ELSE nature_categories END,
        nature_details = v_nature_details,
        description_projet = CASE WHEN p_patch ? 'description_projet' THEN COALESCE(p_patch->>'description_projet', description_projet) ELSE description_projet END,
        motivation_demande = CASE WHEN p_patch ? 'motivation_demande' THEN COALESCE(p_patch->>'motivation_demande', motivation_demande) ELSE motivation_demande END,
        commentaire_association = CASE WHEN p_patch ? 'commentaire_association' THEN COALESCE(p_patch->>'commentaire_association', commentaire_association) ELSE commentaire_association END,
        document_complementaire_path = CASE WHEN p_patch ? 'document_complementaire_path' THEN NULLIF(p_patch->>'document_complementaire_path', '') ELSE document_complementaire_path END,
        document_complementaire_nom = CASE WHEN p_patch ? 'document_complementaire_nom' THEN NULLIF(p_patch->>'document_complementaire_nom', '') ELSE document_complementaire_nom END,
        metadata = v_merged_meta,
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

-- ------------------------------------------------------------------------------
-- D. VERROUILLAGE CONVENTIONS (SIGNATURE UNIQUEMENT VIA EDGE FUNCTION service_role)
-- ------------------------------------------------------------------------------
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
    );

CREATE OR REPLACE FUNCTION public.ccmvr_guard_conventions_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_jwt_role TEXT;
BEGIN
    v_jwt_role := coalesce(auth.role(), '');
    IF v_jwt_role = 'service_role' THEN
        RETURN NEW;
    END IF;

    v_role := public.ccmvr_user_role();
    IF v_role IN ('association', 'elu') THEN
        RAISE EXCEPTION 'Les écritures directes sur les conventions sont interdites aux comptes % (signature via OTP sécurisé uniquement).', v_role;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.statut_signature = 'VALIDE' THEN
        IF NEW.code_hex IS DISTINCT FROM OLD.code_hex
           OR NEW.structure_id IS DISTINCT FROM OLD.structure_id
           OR NEW.dossier_id IS DISTINCT FROM OLD.dossier_id
           OR NEW.pole_id IS DISTINCT FROM OLD.pole_id
           OR NEW.type_convention IS DISTINCT FROM OLD.type_convention
           OR NEW.date_debut IS DISTINCT FROM OLD.date_debut
           OR NEW.date_fin IS DISTINCT FROM OLD.date_fin
           OR NEW.duree_mois IS DISTINCT FROM OLD.duree_mois
           OR NEW.parent_convention_id IS DISTINCT FROM OLD.parent_convention_id
           OR NEW.montant_delta IS DISTINCT FROM OLD.montant_delta
           OR NEW.montant_nouveau IS DISTINCT FROM OLD.montant_nouveau
           OR NEW.custom_meta IS DISTINCT FROM OLD.custom_meta
           OR NEW.nom_fichier_docx IS DISTINCT FROM OLD.nom_fichier_docx
           OR NEW.statut_signature IS DISTINCT FROM OLD.statut_signature
           OR NEW.date_signature_ccmvr IS DISTINCT FROM OLD.date_signature_ccmvr
           OR NEW.date_signature_asso IS DISTINCT FROM OLD.date_signature_asso
           OR NEW.audit_signature_ccmvr IS DISTINCT FROM OLD.audit_signature_ccmvr
           OR NEW.audit_signature_asso IS DISTINCT FROM OLD.audit_signature_asso THEN
            RAISE EXCEPTION 'Convention exécutoire (VALIDE 2/2) verrouillée : toute modification contractuelle doit passer par un avenant.';
        END IF;
    END IF;

    IF v_role = 'pole_metier' AND TG_OP = 'UPDATE' THEN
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
    BEFORE INSERT OR UPDATE ON public.conventions
    FOR EACH ROW EXECUTE FUNCTION public.ccmvr_guard_conventions_write();

-- ------------------------------------------------------------------------------
-- F. POLITIQUES STORAGE DURCIES (justificatifs-subventions & demandesub2027_docs)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth" ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_is_elu()
            OR public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments')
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
            OR public.ccmvr_user_role() IN ('pole_metier', 'pole_accueil', 'pole_batiments')
            OR (
                public.ccmvr_user_role() = 'association'
                AND public.ccmvr_asso_has_perm('edit_dossiers')
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
                AND split_part(name, '/', 2) <> 'conventions'
                AND name NOT LIKE '%/conventions/%'
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_update_auth" ON storage.objects;
CREATE POLICY "Justificatifs_update_auth" ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_user_role() IN ('pole_metier', 'pole_accueil', 'pole_batiments')
            OR (
                public.ccmvr_user_role() = 'association'
                AND public.ccmvr_asso_has_perm('edit_dossiers')
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
                AND split_part(name, '/', 2) <> 'conventions'
                AND name NOT LIKE '%/conventions/%'
            )
        )
    )
    WITH CHECK (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR public.ccmvr_user_role() IN ('pole_metier', 'pole_accueil', 'pole_batiments')
            OR (
                public.ccmvr_user_role() = 'association'
                AND public.ccmvr_asso_has_perm('edit_dossiers')
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
                AND split_part(name, '/', 2) <> 'conventions'
                AND name NOT LIKE '%/conventions/%'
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
                AND public.ccmvr_asso_has_perm('edit_dossiers')
                AND split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
                AND split_part(name, '/', 2) <> 'conventions'
                AND name NOT LIKE '%/conventions/%'
            )
        )
    );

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
        AND public.ccmvr_asso_has_perm('edit_dossiers')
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

-- ------------------------------------------------------------------------------
-- G. VERROUILLAGE RPC & MODULE ENFANCE 2027
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.ccmvr_register_association_structure(text, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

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
  v_jwt_role text := coalesce(auth.role(), '');
  v_user_role text := public.ccmvr_user_role();
BEGIN
  IF v_jwt_role <> 'service_role'
     AND NOT (v_user_role = 'admin' OR (v_user_role = 'pole_metier' AND public.ccmvr_user_pole_code() = 'ENFANCE')) THEN
    RAISE EXCEPTION 'Création directe réservée au Contrôle de Gestion et au Pôle Enfance-Jeunesse.';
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
    v_siren, v_siret, v_nom, NULLIF(trim(coalesce(p_commune, '')), ''), v_email, false, true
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

REVOKE ALL ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text) TO authenticated;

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
  v_rib_count integer;
  v_rib_mail boolean;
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

  SELECT count(*) INTO v_rib_count
  FROM public.demandesub2027_documents
  WHERE dossier_id = v_dossier.id AND doc_type = 'rib';
  v_rib_mail := lower(coalesce(v_dossier.declaration->>'rib_par_mail', 'false')) = 'true';

  IF v_rib_count = 0 AND NOT v_rib_mail THEN
    RAISE EXCEPTION 'Veuillez déposer votre RIB (PDF/JPG/PNG) ou cocher l''envoi par mail avant validation.';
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
       OR coalesce(v_dossier.declaration->>'q4', '') NOT IN ('oui', 'non')
       OR coalesce(v_dossier.declaration->>'q5', '') <> 'oui'
       OR coalesce(v_dossier.declaration->>'q7', '') <> 'oui'
       OR length(trim(coalesce(v_dossier.declaration->>'fait_le', ''))) = 0
       OR length(trim(coalesce(v_dossier.declaration->>'fait_a', ''))) = 0 THEN
      RAISE EXCEPTION 'Tous les engagements obligatoires (q1, q2, q3, q5, Contrat d''Engagement Républicain q7, date et lieu) doivent être renseignés et validés.';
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

  v_portail_id := public.demandesub2027_sync_to_portail_dossier(v_dossier.id, NULL);

  RETURN public.demandesub2027_build_dossier_json(v_asso.id);
END;
$$;

REVOKE ALL ON FUNCTION public.demandesub2027_submit_dossier_internal(uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;

-- Pont canonique Enfance -> Portail : alerte trésorerie exacte à 150 jours + écriture metadata JSONB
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
  v_existing_meta jsonb;
  v_target_wf text;
  v_services_txt text;
  v_intitule text;
  v_code_hex text;
  v_meta_json jsonb;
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
  v_jours_treso numeric(8,2) := 0;
  v_dep_pub numeric(5,2) := 0;
  v_dep_ccmvr numeric(5,2) := 0;
  v_caf numeric(12,2) := 0;
  v_frng numeric(12,2) := 0;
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
      coalesce(NULLIF(v_asso.email_contact, ''), ''),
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

  v_meta_json := jsonb_build_object(
    'description_projet', v_desc,
    'motivation_demande', coalesce(v_dos.motivation_globale, v_services_txt),
    'nature_demande', 'MONETAIRE',
    'nature_categories', jsonb_build_array(),
    'statut_nature', 'SANS_OBJET',
    'enfance_2027_dossier_id', v_dos.id,
    'enfance_2027_siren', v_asso.siren,
    'enfance_2027_parcours', v_dos.parcours
  );

  v_portail_id := v_dos.portail_dossier_id;
  IF v_portail_id IS NOT NULL THEN
    SELECT statut_workflow, metadata INTO v_existing_wf, v_existing_meta
    FROM public.dossiers_subventions
    WHERE id = v_portail_id;

    IF NOT FOUND THEN
      v_portail_id := NULL;
      v_existing_wf := NULL;
      v_existing_meta := '{}'::jsonb;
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
      statut_workflow, metadata, date_depot, nature_demande,
      description_projet, motivation_demande
    )
    VALUES (
      v_code_hex, v_structure_id, v_pole_id, 2027, v_intitule, coalesce(v_dos.subvention_demandee_total, 0),
      v_target_wf, v_meta_json, coalesce(v_dos.submitted_at, NOW()), 'MONETAIRE',
      v_desc, coalesce(v_dos.motivation_globale, v_services_txt)
    )
    ON CONFLICT (code_hex) DO UPDATE SET
      intitule_projet = EXCLUDED.intitule_projet,
      montant_demande = EXCLUDED.montant_demande,
      description_projet = EXCLUDED.description_projet,
      motivation_demande = EXCLUDED.motivation_demande,
      metadata = coalesce(public.dossiers_subventions.metadata, '{}'::jsonb) || EXCLUDED.metadata,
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

      UPDATE public.dossiers_subventions
      SET
        intitule_projet = v_intitule,
        montant_demande = coalesce(v_dos.subvention_demandee_total, 0),
        statut_workflow = v_target_wf,
        metadata = coalesce(v_existing_meta, '{}'::jsonb) || v_meta_json,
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
    coalesce(v_rec.r70_familles,0) + coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + coalesce(v_rec.r70_73_autres_caf,0) + coalesce(v_rec.r70_75_cotisations,0)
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
    v_jours_treso := round((v_treso / v_base_treso * 365.0)::numeric, 2);
  END IF;
  IF v_tot_prod > 0 THEN
    v_dep_pub := LEAST(100, GREATEST(0, round(((coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + coalesce(v_rec.r70_73_autres_caf,0) + v_tot_74) / v_tot_prod * 100.0)::numeric, 2)));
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
    (v_jours_treso > 150.0), (v_frng < 0 AND v_jours_treso < 90.0)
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
