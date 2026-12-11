-- ==============================================================================
-- MIGRATION v6.4.0 : MODULE SPORT 2027 (GRILLE, SIMULATEUR, COMMISSION & PONT PORTAIL)
-- Communauté de Communes Marches du Velay Rochebaron
-- ==============================================================================

-- 1. Configuration de campagne Sport (valeur du point, enveloppe cible, barème 7 volets + options Nouveau mandat)
CREATE TABLE IF NOT EXISTS public.sport_campagnes_config (
    annee INTEGER PRIMARY KEY,
    valeur_point NUMERIC(10,4) NOT NULL DEFAULT 5.25,
    enveloppe_cible NUMERIC(12,2) NOT NULL DEFAULT 60000,
    date_limite DATE DEFAULT '2027-02-15',
    bareme_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.sport_campagnes_config (annee, valeur_point, enveloppe_cible, date_limite, bareme_json)
VALUES (
    2027,
    5.25,
    60000,
    '2027-02-15',
    '{
        "pts_seniors_26_59": 0,
        "pts_seniors_60_plus": 4,
        "activer_seniors_60_plus": false,
        "pts_adultes_18_25": 7,
        "pts_jeunes_7_17": 6,
        "pts_enfants_6_moins": 2,
        "pts_sport_adapte": 12,
        "pts_hors_competition": 3,
        "taux_2a_initiateurs": 0.25,
        "pts_2b_1_seance": 10,
        "pts_2b_2_seances": 20,
        "pts_2c_1_seance": 15,
        "pts_2c_2_seances": 25,
        "pts_2d_heure": 10,
        "plafond_2d_heures": 25,
        "euro_2e_heure_mois": 2,
        "plafond_2e_heures_mois": 80,
        "pts_2f_formation": 10,
        "plafond_2f_formations": 2,
        "pts_3a_standard": 20,
        "pts_3a_adapte": 40,
        "plafond_3a_activites": 2,
        "taux_3b_handicap": 0.20,
        "plafond_3b_euro": 1000,
        "pts_4a_bronze": 20,
        "pts_4a_argent": 30,
        "pts_4a_or": 40,
        "pts_4b_dep": 5,
        "pts_4b_aura": 10,
        "pts_4b_nat": 20,
        "pts_5_forum": 20,
        "pts_5_animation": 20,
        "pts_5_alsh": 20,
        "min_5_alsh": 2,
        "plafond_interventions_alsh": null,
        "pts_5_ecole": 20,
        "min_5_ecole": 2,
        "plafond_interventions_ecole": null,
        "pts_6a_stage": 15,
        "pts_6b_dep": 25,
        "pts_6b_reg": 50,
        "pts_6b_nat": 80,
        "pts_7_mixite_bureau": 10,
        "pts_7_mixite_encadrement": 10
    }'::jsonb
)
ON CONFLICT (annee) DO NOTHING;

-- 2. Dossiers Sport 2027 (1 dossier par club / SIREN et par année)
CREATE TABLE IF NOT EXISTS public.sport_dossiers_2027 (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    annee INTEGER NOT NULL DEFAULT 2027,
    structure_id UUID REFERENCES public.structures(id) ON DELETE SET NULL,
    siren TEXT,
    nom_club TEXT NOT NULL,
    portail_dossier_id UUID REFERENCES public.dossiers_subventions(id) ON DELETE SET NULL,
    statut TEXT NOT NULL DEFAULT 'non_commence' CHECK (statut IN ('non_commence', 'brouillon', 'soumis', 'incomplet', 'valide')),
    motif_incomplet TEXT,
    identite_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    grille_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    budget_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    attestation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    historique_2026_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    total_points NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_aides_directes NUMERIC(12,2) NOT NULL DEFAULT 0,
    montant_simule NUMERIC(12,2) NOT NULL DEFAULT 0,
    montant_propose NUMERIC(12,2),
    notes_internes TEXT,
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sport_dossiers_2027_annee_siren
    ON public.sport_dossiers_2027 (annee, siren)
    WHERE siren IS NOT NULL AND siren <> '';

CREATE INDEX IF NOT EXISTS idx_sport_dossiers_2027_structure_id
    ON public.sport_dossiers_2027 (structure_id);

CREATE INDEX IF NOT EXISTS idx_sport_dossiers_2027_portail_dossier_id
    ON public.sport_dossiers_2027 (portail_dossier_id);

-- 3. Pièces justificatives Sport 2027 (Bucket privé justificatifs-subventions)
CREATE TABLE IF NOT EXISTS public.sport_documents_2027 (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dossier_id UUID NOT NULL REFERENCES public.sport_dossiers_2027(id) ON DELETE CASCADE,
    doc_type TEXT NOT NULL,
    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    mime_type TEXT,
    size_bytes BIGINT,
    uploaded_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sport_documents_2027_dossier_id
    ON public.sport_documents_2027 (dossier_id);

-- 4. RLS Strict & Révocation anon
ALTER TABLE public.sport_campagnes_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sport_dossiers_2027 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sport_documents_2027 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.sport_campagnes_config FROM PUBLIC, anon;
REVOKE ALL ON public.sport_dossiers_2027 FROM PUBLIC, anon;
REVOKE ALL ON public.sport_documents_2027 FROM PUBLIC, anon;

DROP POLICY IF EXISTS "SportConfig_select_auth" ON public.sport_campagnes_config;
CREATE POLICY "SportConfig_select_auth" ON public.sport_campagnes_config
    FOR SELECT TO authenticated
    USING (true);

DROP POLICY IF EXISTS "SportConfig_write_staff" ON public.sport_campagnes_config;
CREATE POLICY "SportConfig_write_staff" ON public.sport_campagnes_config
    FOR ALL TO authenticated
    USING (public.ccmvr_user_role() = 'admin' OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT'))
    WITH CHECK (public.ccmvr_user_role() = 'admin' OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT'));

DROP POLICY IF EXISTS "SportDossiers_staff_all" ON public.sport_dossiers_2027;
CREATE POLICY "SportDossiers_staff_all" ON public.sport_dossiers_2027
    FOR ALL TO authenticated
    USING (public.ccmvr_user_role() = 'admin' OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT'))
    WITH CHECK (public.ccmvr_user_role() = 'admin' OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT'));

DROP POLICY IF EXISTS "SportDossiers_asso_select" ON public.sport_dossiers_2027;
CREATE POLICY "SportDossiers_asso_select" ON public.sport_dossiers_2027
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_user_role() = 'association'
        AND (
            structure_id = public.ccmvr_user_structure_id()
            OR (
                siren IS NOT NULL AND siren <> '' AND EXISTS (
                    SELECT 1 FROM public.structures s
                    WHERE s.id = public.ccmvr_user_structure_id()
                      AND left(regexp_replace(coalesce(s.siret, ''), '\D', '', 'g'), 9) = sport_dossiers_2027.siren
                )
            )
        )
    );

DROP POLICY IF EXISTS "SportDossiers_elu_select" ON public.sport_dossiers_2027;
CREATE POLICY "SportDossiers_elu_select" ON public.sport_dossiers_2027
    FOR SELECT TO authenticated
    USING (public.ccmvr_is_elu());

DROP POLICY IF EXISTS "SportDocs_staff_all" ON public.sport_documents_2027;
CREATE POLICY "SportDocs_staff_all" ON public.sport_documents_2027
    FOR ALL TO authenticated
    USING (public.ccmvr_user_role() = 'admin' OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT'))
    WITH CHECK (public.ccmvr_user_role() = 'admin' OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT'));

DROP POLICY IF EXISTS "SportDocs_asso_all" ON public.sport_documents_2027;
CREATE POLICY "SportDocs_asso_all" ON public.sport_documents_2027
    FOR ALL TO authenticated
    USING (
        public.ccmvr_user_role() = 'association'
        AND EXISTS (
            SELECT 1 FROM public.sport_dossiers_2027 d
            WHERE d.id = sport_documents_2027.dossier_id
              AND (d.structure_id = public.ccmvr_user_structure_id())
        )
    )
    WITH CHECK (
        public.ccmvr_user_role() = 'association'
        AND EXISTS (
            SELECT 1 FROM public.sport_dossiers_2027 d
            WHERE d.id = sport_documents_2027.dossier_id
              AND (d.structure_id = public.ccmvr_user_structure_id())
        )
    );

-- Vue Élus sans notes_internes
CREATE OR REPLACE VIEW public.v_sport_dossiers_2027_elu
WITH (security_invoker = true) AS
SELECT
    id, annee, structure_id, siren, nom_club, portail_dossier_id,
    statut, motif_incomplet, identite_json, grille_json, budget_json,
    historique_2026_json, total_points, total_aides_directes,
    montant_simule, montant_propose, submitted_at, created_at, updated_at
FROM public.sport_dossiers_2027;

REVOKE ALL ON public.v_sport_dossiers_2027_elu FROM PUBLIC, anon;
GRANT SELECT ON public.v_sport_dossiers_2027_elu TO authenticated;

-- 5. RPCs Atomiques & Sécurisées
CREATE OR REPLACE FUNCTION public.sport2027_get_my_dossier_auth(p_structure_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.ccmvr_user_role();
    v_struct_id UUID := COALESCE(p_structure_id, public.ccmvr_user_structure_id());
    v_struct RECORD;
    v_siren TEXT := '';
    v_dossier public.sport_dossiers_2027%ROWTYPE;
    v_config public.sport_campagnes_config%ROWTYPE;
    v_docs JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentification requise.';
    END IF;
    IF v_role = 'association' THEN
        v_struct_id := public.ccmvr_user_structure_id();
    ELSIF v_role NOT IN ('admin', 'pole_metier') THEN
        RAISE EXCEPTION 'Accès non autorisé.';
    END IF;

    IF v_struct_id IS NULL THEN
        RAISE EXCEPTION 'Aucune structure associée au compte.';
    END IF;

    SELECT * INTO v_struct FROM public.structures WHERE id = v_struct_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Structure introuvable (%).', v_struct_id;
    END IF;

    v_siren := left(regexp_replace(coalesce(v_struct.siret, ''), '\D', '', 'g'), 9);

    SELECT * INTO v_config FROM public.sport_campagnes_config WHERE annee = 2027;

    SELECT * INTO v_dossier
    FROM public.sport_dossiers_2027
    WHERE annee = 2027
      AND (
          structure_id = v_struct_id
          OR (v_siren <> '' AND siren = v_siren)
      )
    ORDER BY updated_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        INSERT INTO public.sport_dossiers_2027 (
            annee, structure_id, siren, nom_club, statut, identite_json
        ) VALUES (
            2027,
            v_struct_id,
            NULLIF(v_siren, ''),
            COALESCE(NULLIF(v_struct.nom_dusage, ''), v_struct.nom_officiel, 'Club Sportif'),
            'non_commence',
            jsonb_build_object(
                'nom_club', COALESCE(v_struct.nom_officiel, ''),
                'siret', COALESCE(v_struct.siret, ''),
                'rna', COALESCE(v_struct.rna, ''),
                'adresse', COALESCE(v_struct.adresse_siege, ''),
                'code_postal', COALESCE(v_struct.code_postal, ''),
                'ville', COALESCE(v_struct.ville, ''),
                'email', COALESCE(v_struct.email_contact, ''),
                'telephone', COALESCE(v_struct.telephone, ''),
                'president', trim(COALESCE(v_struct.representant_prenom, '') || ' ' || COALESCE(v_struct.representant_nom, ''))
            )
        )
        RETURNING * INTO v_dossier;
    ELSIF v_dossier.structure_id IS DISTINCT FROM v_struct_id THEN
        UPDATE public.sport_dossiers_2027
        SET structure_id = v_struct_id,
            updated_at = now()
        WHERE id = v_dossier.id
        RETURNING * INTO v_dossier;
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(doc) ORDER BY doc.created_at DESC), '[]'::jsonb)
    INTO v_docs
    FROM public.sport_documents_2027 doc
    WHERE doc.dossier_id = v_dossier.id;

    RETURN jsonb_build_object(
        'config', to_jsonb(v_config),
        'dossier', to_jsonb(v_dossier),
        'documents', v_docs
    );
END;
$$;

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
        IF NOT public.ccmvr_asso_has_perm('deposer_demande') THEN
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
        IF NOT public.ccmvr_asso_has_perm('deposer_demande') THEN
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

CREATE OR REPLACE FUNCTION public.sport2027_apply_proposition_to_portail(
    p_sport_dossier_id UUID,
    p_montant_propose NUMERIC,
    p_notes_internes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT := public.ccmvr_user_role();
    v_pole TEXT := public.ccmvr_user_pole_code();
    v_dossier public.sport_dossiers_2027%ROWTYPE;
    v_pole_id UUID;
    v_portail_id UUID;
    v_code_hex TEXT;
BEGIN
    IF NOT (v_role = 'admin' OR (v_role = 'pole_metier' AND v_pole = 'SPORT')) THEN
        RAISE EXCEPTION 'Accès refusé : réservé au Pôle Sport ou au Contrôle de Gestion.';
    END IF;

    SELECT * INTO v_dossier FROM public.sport_dossiers_2027 WHERE id = p_sport_dossier_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dossier Sport introuvable.';
    END IF;

    UPDATE public.sport_dossiers_2027
    SET montant_propose = GREATEST(0, COALESCE(p_montant_propose, 0)),
        notes_internes = COALESCE(p_notes_internes, notes_internes),
        updated_at = now()
    WHERE id = p_sport_dossier_id
    RETURNING * INTO v_dossier;

    v_portail_id := v_dossier.portail_dossier_id;
    IF v_portail_id IS NULL AND v_dossier.structure_id IS NOT NULL THEN
        SELECT id INTO v_pole_id FROM public.poles WHERE code = 'SPORT' LIMIT 1;
        v_code_hex := 'SP27-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
        INSERT INTO public.dossiers_subventions (
            code_hex, structure_id, pole_id, annee, intitule_projet,
            montant_demande, montant_propose_pole, statut_workflow, notes_internes_pole, metadata, date_depot
        ) VALUES (
            v_code_hex,
            v_dossier.structure_id,
            v_pole_id,
            2027,
            'Subvention Sport 2027 — ' || v_dossier.nom_club,
            GREATEST(0, COALESCE(v_dossier.montant_simule, p_montant_propose, 0)),
            GREATEST(0, COALESCE(p_montant_propose, 0)),
            'EN_INSTRUCTION',
            p_notes_internes,
            jsonb_build_object('source_module', 'sport_2027', 'sport_dossier_id', v_dossier.id, 'total_points', v_dossier.total_points, 'total_aides_directes', v_dossier.total_aides_directes),
            now()
        )
        RETURNING id INTO v_portail_id;

        UPDATE public.sport_dossiers_2027 SET portail_dossier_id = v_portail_id WHERE id = v_dossier.id;
    ELSIF v_portail_id IS NOT NULL THEN
        UPDATE public.dossiers_subventions
        SET montant_propose_pole = GREATEST(0, COALESCE(p_montant_propose, 0)),
            notes_internes_pole = COALESCE(p_notes_internes, notes_internes_pole)
        WHERE id = v_portail_id;
    END IF;

    RETURN jsonb_build_object(
        'sport_dossier_id', v_dossier.id,
        'portail_dossier_id', v_portail_id,
        'montant_propose', v_dossier.montant_propose
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.sport2027_set_statut_staff(
    p_sport_dossier_id UUID,
    p_new_statut TEXT,
    p_motif TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT := public.ccmvr_user_role();
    v_pole TEXT := public.ccmvr_user_pole_code();
    v_dossier public.sport_dossiers_2027%ROWTYPE;
BEGIN
    IF NOT (v_role = 'admin' OR (v_role = 'pole_metier' AND v_pole = 'SPORT')) THEN
        RAISE EXCEPTION 'Accès refusé.';
    END IF;
    IF p_new_statut NOT IN ('non_commence', 'brouillon', 'soumis', 'incomplet', 'valide') THEN
        RAISE EXCEPTION 'Statut invalide.';
    END IF;

    UPDATE public.sport_dossiers_2027
    SET statut = p_new_statut,
        motif_incomplet = CASE WHEN p_new_statut = 'incomplet' THEN p_motif ELSE NULL END,
        updated_at = now()
    WHERE id = p_sport_dossier_id
    RETURNING * INTO v_dossier;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dossier Sport introuvable.';
    END IF;

    IF v_dossier.portail_dossier_id IS NOT NULL AND p_new_statut = 'incomplet' THEN
        UPDATE public.dossiers_subventions
        SET statut_workflow = 'INCOMPLET',
            motif_incomplet = p_motif
        WHERE id = v_dossier.portail_dossier_id;
    END IF;

    RETURN to_jsonb(v_dossier);
END;
$$;

CREATE OR REPLACE FUNCTION public.sport2027_save_campagne_config(
    p_annee INTEGER,
    p_valeur_point NUMERIC,
    p_enveloppe_cible NUMERIC,
    p_bareme_json JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT := public.ccmvr_user_role();
    v_pole TEXT := public.ccmvr_user_pole_code();
    v_cfg public.sport_campagnes_config%ROWTYPE;
BEGIN
    IF NOT (v_role = 'admin' OR (v_role = 'pole_metier' AND v_pole = 'SPORT')) THEN
        RAISE EXCEPTION 'Accès refusé.';
    END IF;

    INSERT INTO public.sport_campagnes_config (annee, valeur_point, enveloppe_cible, bareme_json, updated_at)
    VALUES (COALESCE(p_annee, 2027), COALESCE(p_valeur_point, 5.25), COALESCE(p_enveloppe_cible, 60000), COALESCE(p_bareme_json, '{}'::jsonb), now())
    ON CONFLICT (annee) DO UPDATE
    SET valeur_point = EXCLUDED.valeur_point,
        enveloppe_cible = EXCLUDED.enveloppe_cible,
        bareme_json = EXCLUDED.bareme_json,
        updated_at = now()
    RETURNING * INTO v_cfg;

    RETURN to_jsonb(v_cfg);
END;
$$;

REVOKE ALL ON FUNCTION public.sport2027_get_my_dossier_auth(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_get_my_dossier_auth(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.sport2027_save_my_dossier_auth(JSONB, TIMESTAMPTZ, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_save_my_dossier_auth(JSONB, TIMESTAMPTZ, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.sport2027_submit_my_dossier_auth(JSONB, TIMESTAMPTZ, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_submit_my_dossier_auth(JSONB, TIMESTAMPTZ, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.sport2027_apply_proposition_to_portail(UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_apply_proposition_to_portail(UUID, NUMERIC, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.sport2027_set_statut_staff(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_set_statut_staff(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.sport2027_save_campagne_config(INTEGER, NUMERIC, NUMERIC, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sport2027_save_campagne_config(INTEGER, NUMERIC, NUMERIC, JSONB) TO authenticated;
