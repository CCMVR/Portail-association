-- ==============================================================================
-- MIGRATION v6.4.3 : CORRECTIFS UPLOADS ENFANCE, CHECKLIST 10 PIÈCES & INCOMPLET
-- 1. Upload Storage demandesub2027_docs via fonction SECURITY DEFINER
-- 2. Visibilité des 10 pièces structure (dossier_id IS NULL) par les pôles métiers
-- 3. Support du mode Supervision Admin dans ccmvr_asso_update_dossier
-- ==============================================================================

-- 1. Fonction SECURITY DEFINER pour vérifier le droit d'upload Enfance 2027
CREATE OR REPLACE FUNCTION public.demandesub2027_asso_can_upload_2027()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.demandesub2027_associations a
        JOIN public.demandesub2027_dossiers d
          ON d.association_id = a.id AND d.annee_campagne = 2027
        WHERE a.structure_id = public.ccmvr_user_structure_id()
          AND d.statut IN ('non_commence', 'brouillon', 'a_corriger')
    );
$$;

REVOKE ALL ON FUNCTION public.demandesub2027_asso_can_upload_2027() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demandesub2027_asso_can_upload_2027() TO authenticated;

DROP POLICY IF EXISTS "demandesub2027_storage_auth_insert" ON storage.objects;
CREATE POLICY "demandesub2027_storage_auth_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'demandesub2027_docs'
        AND NOT public.ccmvr_is_elu()
        AND (
            public.ccmvr_can_write_enfance_2027()
            OR (
                public.ccmvr_user_role() = 'association'
                AND public.ccmvr_asso_has_perm('edit_dossiers')
                AND (storage.foldername(name))[1] = 'auth'
                AND (storage.foldername(name))[2] = (public.ccmvr_user_structure_id())::text
                AND public.demandesub2027_asso_can_upload_2027()
            )
        )
    );

-- 2. Visibilité des pièces réglementaires structure (dossier_id IS NULL) par les pôles métiers
DROP POLICY IF EXISTS "Justificatifs_meta_select" ON public.justificatifs_dossiers;
CREATE POLICY "Justificatifs_meta_select" ON public.justificatifs_dossiers
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR public.ccmvr_elu_can_read_dossier(dossier_id)
        OR (
            public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
        )
        OR (
            public.ccmvr_user_role() = 'pole_metier'
            AND (
                EXISTS (
                    SELECT 1
                    FROM public.dossiers_subventions d
                    JOIN public.poles p ON p.id = d.pole_id
                    WHERE d.id = justificatifs_dossiers.dossier_id
                      AND d.statut_workflow <> 'BROUILLON'
                      AND p.code = public.ccmvr_user_pole_code()
                )
                OR (
                    dossier_id IS NULL
                    AND EXISTS (
                        SELECT 1
                        FROM public.dossiers_subventions d
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE d.structure_id = justificatifs_dossiers.structure_id
                          AND d.statut_workflow <> 'BROUILLON'
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                )
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth" ON storage.objects
    FOR SELECT TO authenticated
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
                        SELECT 1
                        FROM public.dossiers_subventions d
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE ((d.id)::text = split_part(objects.name, '/', 1) OR (d.id)::text = split_part(objects.name, '/', 2))
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1
                        FROM public.justificatifs_dossiers j
                        JOIN public.dossiers_subventions d ON d.id = j.dossier_id
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE j.storage_path = objects.name
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1
                        FROM public.justificatifs_dossiers j
                        JOIN public.dossiers_subventions d ON d.structure_id = j.structure_id
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE j.dossier_id IS NULL
                          AND j.storage_path = objects.name
                          AND d.statut_workflow <> 'BROUILLON'
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1
                        FROM public.conventions c
                        JOIN public.poles p ON p.id = c.pole_id
                        WHERE c.scan_storage_path = objects.name
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR (
                        public.ccmvr_user_pole_code() = 'SPORT'
                        AND EXISTS (
                            SELECT 1
                            FROM public.sport_documents_2027 sd
                            WHERE sd.storage_path = objects.name
                        )
                    )
                )
            )
            OR (
                public.ccmvr_user_role() = 'association'
                AND (
                    split_part(name, '/', 1) = (public.ccmvr_user_structure_id())::text
                    OR (
                        split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
                        AND public.ccmvr_asso_owns_dossier((split_part(name, '/', 1))::uuid, false)
                    )
                )
            )
        )
    );

-- 3. Autoriser aussi le mode Supervision Admin dans ccmvr_asso_update_dossier
CREATE OR REPLACE FUNCTION public.ccmvr_asso_update_dossier(p_dossier_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_existing public.dossiers_subventions%ROWTYPE;
    v_is_admin BOOLEAN := public.ccmvr_is_admin();
    v_target_statut TEXT;
    v_patch_meta JSONB := '{}'::jsonb;
    v_merged_meta JSONB;
    v_nature_details JSONB;
    v_result JSONB;
BEGIN
    IF NOT v_is_admin THEN
        IF NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
            RAISE EXCEPTION 'Votre compte secondaire est en lecture seule pour les dossiers de subvention.';
        END IF;
        IF NOT public.ccmvr_asso_owns_dossier(p_dossier_id, TRUE) THEN
            RAISE EXCEPTION 'Dossier introuvable, non autorisé ou déjà verrouillé en instruction.';
        END IF;
    END IF;

    SELECT * INTO v_existing
    FROM public.dossiers_subventions
    WHERE id = p_dossier_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dossier introuvable.';
    END IF;

    IF v_is_admin AND v_existing.statut_workflow NOT IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS') THEN
        RAISE EXCEPTION 'Dossier introuvable, non autorisé ou déjà verrouillé en instruction.';
    END IF;

    v_target_statut := COALESCE(NULLIF(trim(p_patch->>'statut_workflow'), ''), v_existing.statut_workflow);
    IF v_existing.statut_workflow = 'BROUILLON' THEN
        IF v_target_statut NOT IN ('BROUILLON', 'DEPOSE') THEN
            v_target_statut := 'BROUILLON';
        END IF;
        IF v_target_statut = 'DEPOSE' AND NOT v_is_admin AND NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
            RAISE EXCEPTION 'Seul le compte principal (ou un compte habilité) peut transmettre définitivement une demande.';
        END IF;
    ELSE
        -- Dossier INCOMPLET ou RETOUR_INCOMPLET_SOUMIS
        IF v_target_statut NOT IN ('INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS', 'DEPOSE') THEN
            v_target_statut := 'RETOUR_INCOMPLET_SOUMIS';
        END IF;
        IF v_target_statut IN ('RETOUR_INCOMPLET_SOUMIS', 'DEPOSE') AND NOT v_is_admin AND NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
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
$function$;
