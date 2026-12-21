-- ==============================================================================
-- MIGRATION v6.4.4 : DURCISSEMENT PRÉ-LANCEMENT PUBLIC & NETTOYAGE RÉFÉRENTIELS
-- 1. Verrouillage post-soumission Sport 2027 (submit_dossiers + statut + docs)
-- 2. Droits stricts sur v_sport_dossiers_2027_elu & filtrage metadata v_dossiers_association
-- 3. Purge des catégories résiduelles de test dans _SYS_GRILLES_SPORT
-- 4. Renseignement nom_complet sur le profil enfance@ccmvr.fr
-- ==============================================================================

-- 1a. Verrouiller sport2027_submit_my_dossier_auth (permission submit_dossiers + blocage si déjà soumis/validé)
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
        IF NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
            RAISE EXCEPTION 'Votre compte secondaire n''est pas habilité à transmettre définitivement la demande.';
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

    IF v_dossier.statut IN ('soumis', 'valide') AND v_role = 'association' THEN
        RAISE EXCEPTION 'Ce dossier a déjà été transmis et ne peut plus être modifié.';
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

REVOKE ALL ON FUNCTION public.sport2027_submit_my_dossier_auth(JSONB, TIMESTAMPTZ, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_submit_my_dossier_auth(JSONB, TIMESTAMPTZ, UUID) TO authenticated;

-- 1b. Verrouiller sport_documents_2027 en écriture/suppression après soumission côté association
DROP POLICY IF EXISTS "SportDocs_insert_auth" ON public.sport_documents_2027;
CREATE POLICY "SportDocs_insert_auth" ON public.sport_documents_2027
    FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
        OR (
            public.ccmvr_user_role() = 'association'
            AND public.ccmvr_asso_has_perm('edit_dossiers')
            AND EXISTS (
                SELECT 1 FROM public.sport_dossiers_2027 d
                WHERE d.id = sport_documents_2027.dossier_id
                  AND d.structure_id = public.ccmvr_user_structure_id()
                  AND d.statut IN ('non_commence', 'brouillon', 'incomplet')
            )
        )
    );

DROP POLICY IF EXISTS "SportDocs_update_auth" ON public.sport_documents_2027;
CREATE POLICY "SportDocs_update_auth" ON public.sport_documents_2027
    FOR UPDATE TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
        OR (
            public.ccmvr_user_role() = 'association'
            AND public.ccmvr_asso_has_perm('edit_dossiers')
            AND EXISTS (
                SELECT 1 FROM public.sport_dossiers_2027 d
                WHERE d.id = sport_documents_2027.dossier_id
                  AND d.structure_id = public.ccmvr_user_structure_id()
                  AND d.statut IN ('non_commence', 'brouillon', 'incomplet')
            )
        )
    )
    WITH CHECK (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
        OR (
            public.ccmvr_user_role() = 'association'
            AND public.ccmvr_asso_has_perm('edit_dossiers')
            AND EXISTS (
                SELECT 1 FROM public.sport_dossiers_2027 d
                WHERE d.id = sport_documents_2027.dossier_id
                  AND d.structure_id = public.ccmvr_user_structure_id()
                  AND d.statut IN ('non_commence', 'brouillon', 'incomplet')
            )
        )
    );

DROP POLICY IF EXISTS "SportDocs_delete_auth" ON public.sport_documents_2027;
CREATE POLICY "SportDocs_delete_auth" ON public.sport_documents_2027
    FOR DELETE TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
        OR (
            public.ccmvr_user_role() = 'association'
            AND public.ccmvr_asso_has_perm('edit_dossiers')
            AND EXISTS (
                SELECT 1 FROM public.sport_dossiers_2027 d
                WHERE d.id = sport_documents_2027.dossier_id
                  AND d.structure_id = public.ccmvr_user_structure_id()
                  AND d.statut IN ('non_commence', 'brouillon', 'incomplet')
            )
        )
    );

-- 2a. Restreindre v_sport_dossiers_2027_elu à SELECT uniquement pour authenticated
REVOKE ALL ON public.v_sport_dossiers_2027_elu FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_sport_dossiers_2027_elu TO authenticated;

-- 2b. Filtrer les clés internes éventuelles dans metadata de v_dossiers_association
CREATE OR REPLACE VIEW public.v_dossiers_association AS
SELECT
    id,
    code_hex,
    structure_id,
    pole_id,
    annee,
    intitule_projet,
    montant_demande,
    CASE
        WHEN statut_workflow::text = 'VOTE_CONSEIL'::text THEN montant_propose_pole
        ELSE NULL::numeric
    END AS montant_propose_pole,
    CASE
        WHEN statut_workflow::text = 'VOTE_CONSEIL'::text THEN montant_vote
        ELSE NULL::numeric
    END AS montant_vote,
    statut_workflow,
    motif_incomplet,
    NULL::text AS notes_internes_pole,
    NULL::text AS notes_internes_cdg,
    date_depot,
    date_visa_cdg,
    date_vote_conseil,
    nature_demande,
    nature_categories,
    nature_details,
    description_projet,
    motivation_demande,
    CASE
        WHEN statut_workflow::text = 'VOTE_CONSEIL'::text THEN historique_etapes
        ELSE NULL::jsonb
    END AS historique_etapes,
    commentaire_association,
    created_at,
    updated_at,
    document_complementaire_path,
    document_complementaire_nom,
    COALESCE(metadata, '{}'::jsonb) - 'notes'::text - 'notes_internes'::text AS metadata
FROM public.dossiers_subventions d
WHERE structure_id = public.ccmvr_user_structure_id();

REVOKE ALL ON public.v_dossiers_association FROM PUBLIC, anon;
GRANT SELECT ON public.v_dossiers_association TO authenticated;

-- 3. Purge des catégories résiduelles de test dans _SYS_GRILLES_SPORT
UPDATE public.criteres_metiers
SET aide_saisie = (
    jsonb_set(
        aide_saisie::jsonb,
        '{categories}',
        COALESCE(
            (
                SELECT jsonb_agg(cat)
                FROM jsonb_array_elements(aide_saisie::jsonb -> 'categories') AS cat
                WHERE cat ->> 'id' NOT IN ('cat_1793621055204', 'cat_1793631378576')
                  AND lower(coalesce(cat ->> 'nom', '')) NOT IN ('demande subvention enfance annuelle', 'autres demandes')
            ),
            '[]'::jsonb
        )
    )
)::text
WHERE code_variable = '_SYS_GRILLES_SPORT'
  AND aide_saisie IS NOT NULL
  AND left(trim(aide_saisie), 1) = '{';

-- 4. Renseigner nom_complet manquant sur enfance@ccmvr.fr
UPDATE public.profiles
SET nom_complet = 'Pôle Enfance Jeunesse Solidarité',
    updated_at = now()
WHERE lower(email) = 'enfance@ccmvr.fr'
  AND (nom_complet IS NULL OR trim(nom_complet) = '');
