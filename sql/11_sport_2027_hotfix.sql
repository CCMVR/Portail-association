-- ==============================================================================
-- HOTFIX v6.4.1 : Module Sport 2027 (permission edit_dossiers, 5 SIREN pilotes, Storage RLS)
-- ==============================================================================

-- 1. Harmoniser la permission compte secondaire ('edit_dossiers') dans les RPCs Sport 2027
CREATE OR REPLACE FUNCTION public.sport2027_save_my_dossier_auth(
    p_payload JSONB,
    p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
    p_structure_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.ccmvr_user_role();
    v_struct_id UUID := COALESCE(p_structure_id, public.ccmvr_user_structure_id());
    v_dossier public.sport_dossiers_2027%ROWTYPE;
    v_new_statut TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentification requise.';
    END IF;
    IF v_role = 'association' THEN
        v_struct_id := public.ccmvr_user_structure_id();
        IF NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
            RAISE EXCEPTION 'Votre compte secondaire n''est pas habilité à modifier la demande.';
        END IF;
    ELSIF v_role NOT IN ('admin', 'pole_metier') THEN
        RAISE EXCEPTION 'Accès non autorisé.';
    END IF;

    SELECT * INTO v_dossier
    FROM public.sport_dossiers_2027
    WHERE annee = 2027 AND structure_id = v_struct_id
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dossier Sport 2027 introuvable pour cette structure.';
    END IF;

    IF v_dossier.statut IN ('soumis', 'valide') AND v_role = 'association' THEN
        RAISE EXCEPTION 'Ce dossier a déjà été transmis et ne peut plus être modifié.';
    END IF;

    IF p_expected_updated_at IS NOT NULL AND abs(extract(epoch FROM (v_dossier.updated_at - p_expected_updated_at))) > 2 THEN
        RAISE EXCEPTION 'CONFLICT_UPDATED_AT: Ce dossier vient d''être modifié par un autre membre de votre club.';
    END IF;

    v_new_statut := CASE
        WHEN v_dossier.statut = 'non_commence' THEN 'brouillon'
        ELSE v_dossier.statut
    END;

    UPDATE public.sport_dossiers_2027
    SET identite_json = COALESCE(p_payload->'identite_json', identite_json),
        grille_json = COALESCE(p_payload->'grille_json', grille_json),
        budget_json = COALESCE(p_payload->'budget_json', budget_json),
        attestation_json = COALESCE(p_payload->'attestation_json', attestation_json),
        total_points = COALESCE((p_payload->>'total_points')::numeric, total_points),
        total_aides_directes = COALESCE((p_payload->>'total_aides_directes')::numeric, total_aides_directes),
        montant_simule = COALESCE((p_payload->>'montant_simule')::numeric, montant_simule),
        statut = v_new_statut,
        updated_at = now()
    WHERE id = v_dossier.id
    RETURNING * INTO v_dossier;

    RETURN to_jsonb(v_dossier);
END;
$$;

CREATE OR REPLACE FUNCTION public.sport2027_submit_my_dossier_auth(
    p_payload JSONB,
    p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
    p_structure_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.ccmvr_user_role();
    v_struct_id UUID := COALESCE(p_structure_id, public.ccmvr_user_structure_id());
    v_dossier public.sport_dossiers_2027%ROWTYPE;
    v_pole_id UUID;
    v_portail_id UUID;
    v_montant_demande NUMERIC(12,2);
    v_code_hex TEXT;
    v_meta JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentification requise.';
    END IF;
    IF v_role = 'association' THEN
        v_struct_id := public.ccmvr_user_structure_id();
        IF NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
            RAISE EXCEPTION 'Votre compte secondaire n''est pas habilité à transmettre la demande.';
        END IF;
    ELSIF v_role NOT IN ('admin', 'pole_metier') THEN
        RAISE EXCEPTION 'Accès non autorisé.';
    END IF;

    SELECT * INTO v_dossier
    FROM public.sport_dossiers_2027
    WHERE annee = 2027 AND structure_id = v_struct_id
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dossier Sport 2027 introuvable.';
    END IF;

    IF p_expected_updated_at IS NOT NULL AND abs(extract(epoch FROM (v_dossier.updated_at - p_expected_updated_at))) > 2 THEN
        RAISE EXCEPTION 'CONFLICT_UPDATED_AT: Ce dossier vient d''être modifié par un autre membre de votre club.';
    END IF;

    UPDATE public.sport_dossiers_2027
    SET identite_json = COALESCE(p_payload->'identite_json', identite_json),
        grille_json = COALESCE(p_payload->'grille_json', grille_json),
        budget_json = COALESCE(p_payload->'budget_json', budget_json),
        attestation_json = COALESCE(p_payload->'attestation_json', attestation_json),
        total_points = COALESCE((p_payload->>'total_points')::numeric, total_points),
        total_aides_directes = COALESCE((p_payload->>'total_aides_directes')::numeric, total_aides_directes),
        montant_simule = COALESCE((p_payload->>'montant_simule')::numeric, montant_simule),
        statut = 'soumis',
        motif_incomplet = NULL,
        submitted_at = COALESCE(submitted_at, now()),
        updated_at = now()
    WHERE id = v_dossier.id
    RETURNING * INTO v_dossier;

    SELECT id INTO v_pole_id FROM public.poles WHERE code = 'SPORT' LIMIT 1;
    v_montant_demande := GREATEST(0, COALESCE(NULLIF((v_dossier.budget_json->>'montant_demande')::numeric, 0), v_dossier.montant_simule, 0));
    v_meta := jsonb_build_object(
        'source_module', 'sport_2027',
        'sport_dossier_id', v_dossier.id,
        'total_points', v_dossier.total_points,
        'total_aides_directes', v_dossier.total_aides_directes,
        'montant_simule', v_dossier.montant_simule,
        'description_projet', COALESCE(v_dossier.budget_json->>'projet_club', 'Demande annuelle Sport 2027')
    );

    v_portail_id := v_dossier.portail_dossier_id;
    IF v_portail_id IS NOT NULL THEN
        UPDATE public.dossiers_subventions
        SET montant_demande = v_montant_demande,
            statut_workflow = CASE WHEN statut_workflow IN ('INCOMPLET', 'BROUILLON') THEN 'DEPOSE' ELSE statut_workflow END,
            metadata = COALESCE(metadata, '{}'::jsonb) || v_meta,
            date_depot = COALESCE(date_depot, now())
        WHERE id = v_portail_id;
    ELSE
        v_code_hex := 'SP27-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
        INSERT INTO public.dossiers_subventions (
            code_hex, structure_id, pole_id, annee, intitule_projet,
            montant_demande, statut_workflow, metadata, date_depot
        ) VALUES (
            v_code_hex,
            v_struct_id,
            v_pole_id,
            2027,
            'Subvention Sport 2027 — ' || v_dossier.nom_club,
            v_montant_demande,
            'DEPOSE',
            v_meta,
            now()
        )
        RETURNING id INTO v_portail_id;

        UPDATE public.sport_dossiers_2027
        SET portail_dossier_id = v_portail_id
        WHERE id = v_dossier.id
        RETURNING * INTO v_dossier;
    END IF;

    RETURN jsonb_build_object(
        'dossier', to_jsonb(v_dossier),
        'portail_dossier_id', v_portail_id
    );
END;
$$;

-- 2. Renseigner les 5 SIREN vérifiés sur les clubs pilotes 2026
UPDATE public.sport_dossiers_2027 SET siren = '510773112' WHERE annee = 2027 AND upper(nom_club) = 'LES ARCHERS DE LA JEUNE LOIRE' AND (siren IS NULL OR siren = '');
UPDATE public.sport_dossiers_2027 SET siren = '437922529' WHERE annee = 2027 AND upper(nom_club) = 'ATHLE 43' AND (siren IS NULL OR siren = '');
UPDATE public.sport_dossiers_2027 SET siren = '814888715' WHERE annee = 2027 AND upper(nom_club) = 'ATHLETIC CLUB SECTEUR MONISTROL (ACSM)' AND (siren IS NULL OR siren = '');
UPDATE public.sport_dossiers_2027 SET siren = '494186349' WHERE annee = 2027 AND upper(nom_club) = 'RUGBY ENTENTE VELAY EST (REVE XV)' AND (siren IS NULL OR siren = '');
UPDATE public.sport_dossiers_2027 SET siren = '420180366' WHERE annee = 2027 AND upper(nom_club) = 'MARCHES DU VELAY NATATION' AND (siren IS NULL OR siren = '');

-- 3. Autoriser le Pôle Sport à lire les pièces sport_documents_2027 dans justificatifs-subventions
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
                        SELECT 1 FROM public.dossiers_subventions d
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE (d.id::text = split_part(objects.name, '/', 1) OR d.id::text = split_part(objects.name, '/', 2))
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1 FROM public.justificatifs_dossiers j
                        JOIN public.dossiers_subventions d ON d.id = j.dossier_id
                        JOIN public.poles p ON p.id = d.pole_id
                        WHERE j.storage_path = objects.name
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR EXISTS (
                        SELECT 1 FROM public.conventions c
                        JOIN public.poles p ON p.id = c.pole_id
                        WHERE c.scan_storage_path = objects.name
                          AND p.code = public.ccmvr_user_pole_code()
                    )
                    OR (
                        public.ccmvr_user_pole_code() = 'SPORT'
                        AND EXISTS (
                            SELECT 1 FROM public.sport_documents_2027 sd
                            WHERE sd.storage_path = objects.name
                        )
                    )
                )
            )
            OR (
                public.ccmvr_user_role() = 'association'
                AND (
                    split_part(name, '/', 1) = public.ccmvr_user_structure_id()::text
                    OR (split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$' AND public.ccmvr_asso_owns_dossier(split_part(name, '/', 1)::uuid, false))
                )
            )
        )
    );
