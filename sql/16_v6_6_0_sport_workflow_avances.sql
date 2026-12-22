-- ==============================================================================
-- MIGRATION v6.6.0 : RETOURS TEST PÔLE SPORT, WORKFLOW COMMISSION/CONSEIL & AVANCES 25 %
-- ==============================================================================

-- 1. Déblocage Commission & Conseil Communautaire pour le Pôle Métier
CREATE OR REPLACE FUNCTION public.ccmvr_guard_dossier_association_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
BEGIN
    IF coalesce(auth.role(), '') = 'service_role'
       OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
        RETURN NEW;
    END IF;

    v_role := public.ccmvr_user_role();
    IF v_role = 'association' OR v_role IS NULL THEN
        IF v_role = 'association' AND NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
            RAISE EXCEPTION 'Votre compte secondaire est en lecture seule pour les dossiers de subvention.';
        END IF;
        IF TG_OP = 'INSERT' THEN
            IF v_role = 'association' AND NEW.statut_workflow <> 'BROUILLON' AND NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
                RAISE EXCEPTION 'Votre compte secondaire peut enregistrer des brouillons, mais seul le compte principal (ou un compte habilité) peut transmettre définitivement une demande.';
            END IF;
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
            IF v_role = 'association' AND NEW.statut_workflow <> 'BROUILLON' AND NOT public.ccmvr_asso_has_perm('submit_dossiers') THEN
                RAISE EXCEPTION 'Votre compte secondaire peut enregistrer des brouillons, mais seul le compte principal (ou un compte habilité) peut transmettre définitivement une demande.';
            END IF;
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
        IF NEW.date_visa_cdg IS DISTINCT FROM OLD.date_visa_cdg
           OR NEW.notes_internes_cdg IS DISTINCT FROM OLD.notes_internes_cdg THEN
            RAISE EXCEPTION 'Action réservée au Contrôle de Gestion.';
        END IF;
        IF NEW.statut_workflow IS DISTINCT FROM OLD.statut_workflow
           AND NEW.statut_workflow IN ('VISE_CDG', 'RETOUR_CDG_POLE') THEN
            RAISE EXCEPTION 'Le visa préalable CDG et le retour avec réserves sont réservés au Contrôle de Gestion.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 2. Valeur du point Sport 2027 à 5,10 € & conversion des aides directes en points
ALTER TABLE public.sport_campagnes_config
    ALTER COLUMN valeur_point SET DEFAULT 5.10;

UPDATE public.sport_campagnes_config
SET valeur_point = 5.10,
    bareme_json = COALESCE(bareme_json, '{}'::jsonb) || '{"convertir_aides_en_points": true}'::jsonb,
    updated_at = now()
WHERE annee = 2027;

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
    VALUES (COALESCE(p_annee, 2027), COALESCE(p_valeur_point, 5.10), COALESCE(p_enveloppe_cible, 60000), COALESCE(p_bareme_json, '{}'::jsonb), now())
    ON CONFLICT (annee) DO UPDATE
    SET valeur_point = EXCLUDED.valeur_point,
        enveloppe_cible = EXCLUDED.enveloppe_cible,
        bareme_json = EXCLUDED.bareme_json,
        updated_at = now()
    RETURNING * INTO v_cfg;

    RETURN to_jsonb(v_cfg);
END;
$$;

-- 3. Stockage scans conventions PDF (25 Mo & lecture Pôle Métier sur %/conventions/%)
UPDATE storage.buckets
SET file_size_limit = 26214400
WHERE id = 'justificatifs-subventions';

ALTER TABLE public.conventions
    ADD COLUMN IF NOT EXISTS scan_storage_path TEXT;

DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'justificatifs-subventions'::text
    AND (
        public.ccmvr_is_admin()
        OR public.ccmvr_is_elu()
        OR public.ccmvr_user_role() = ANY (ARRAY['pole_accueil'::text, 'pole_batiments'::text])
        OR (
            public.ccmvr_user_role() = 'pole_metier'::text
            AND (
                EXISTS (
                    SELECT 1
                    FROM public.dossiers_subventions d
                    JOIN public.poles p ON p.id = d.pole_id
                    WHERE (
                        d.id::text = split_part(objects.name, '/'::text, 1)
                        OR d.id::text = split_part(objects.name, '/'::text, 2)
                    )
                    AND p.code::text = public.ccmvr_user_pole_code()
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.justificatifs_dossiers j
                    JOIN public.dossiers_subventions d ON d.id = j.dossier_id
                    JOIN public.poles p ON p.id = d.pole_id
                    WHERE j.storage_path = objects.name
                      AND p.code::text = public.ccmvr_user_pole_code()
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.justificatifs_dossiers j
                    JOIN public.dossiers_subventions d ON d.structure_id = j.structure_id
                    JOIN public.poles p ON p.id = d.pole_id
                    WHERE j.dossier_id IS NULL
                      AND j.storage_path = objects.name
                      AND d.statut_workflow::text <> 'BROUILLON'::text
                      AND p.code::text = public.ccmvr_user_pole_code()
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.conventions c
                    JOIN public.poles p ON p.id = c.pole_id
                    WHERE c.scan_storage_path = objects.name
                      AND p.code::text = public.ccmvr_user_pole_code()
                )
                OR (
                    split_part(objects.name, '/'::text, 2) = 'conventions'::text
                    AND EXISTS (
                        SELECT 1
                        FROM public.conventions c
                        JOIN public.poles p ON p.id = c.pole_id
                        WHERE c.structure_id::text = split_part(objects.name, '/'::text, 1)
                          AND p.code::text = public.ccmvr_user_pole_code()
                    )
                )
                OR (
                    public.ccmvr_user_pole_code() = 'SPORT'::text
                    AND EXISTS (
                        SELECT 1
                        FROM public.sport_documents_2027 sd
                        WHERE sd.storage_path = objects.name
                    )
                )
            )
        )
        OR (
            public.ccmvr_user_role() = 'association'::text
            AND (
                split_part(objects.name, '/'::text, 1) = (public.ccmvr_user_structure_id())::text
                OR (
                    split_part(objects.name, '/'::text, 1) ~* '^[0-9a-f-]{36}$'::text
                    AND public.ccmvr_asso_owns_dossier((split_part(objects.name, '/'::text, 1))::uuid, false)
                )
            )
        )
    )
);

-- 4. Demandes d'avance (25 % de la subvention N-1 payée en mars)
CREATE TABLE IF NOT EXISTS public.avances_campagnes_config (
    annee INTEGER PRIMARY KEY,
    actif BOOLEAN NOT NULL DEFAULT false,
    date_ouverture DATE NOT NULL,
    date_cloture DATE NOT NULL,
    taux_avance NUMERIC(5,2) NOT NULL DEFAULT 25.00,
    mois_paiement_prevu TEXT NOT NULL DEFAULT 'Mars',
    message_associations TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.avances_campagnes_config (
    annee, actif, date_ouverture, date_cloture, taux_avance, mois_paiement_prevu, message_associations
)
VALUES (
    2027,
    false,
    DATE '2027-01-01',
    DATE '2027-01-31',
    25.00,
    'Mars',
    'Vous pouvez solliciter une avance de trésorerie de 25 % sur la base de votre subvention N-1 conventionnée, versée en mars.'
)
ON CONFLICT (annee) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.demandes_avances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    annee INTEGER NOT NULL,
    structure_id UUID NOT NULL REFERENCES public.structures(id) ON DELETE CASCADE,
    convention_id UUID NOT NULL REFERENCES public.conventions(id) ON DELETE CASCADE,
    dossier_id UUID REFERENCES public.dossiers_subventions(id) ON DELETE SET NULL,
    pole_id UUID REFERENCES public.poles(id) ON DELETE SET NULL,
    montant_subvention_n1 NUMERIC(12,2) NOT NULL DEFAULT 0,
    taux_avance NUMERIC(5,2) NOT NULL DEFAULT 25.00,
    montant_avance NUMERIC(12,2) NOT NULL DEFAULT 0,
    statut TEXT NOT NULL DEFAULT 'DEMANDEE' CHECK (statut IN ('DEMANDEE', 'VALIDEE', 'PAYEE', 'REFUSEE')),
    demandeur_user_id UUID,
    demandeur_nom TEXT,
    demandeur_email TEXT,
    date_demande TIMESTAMPTZ NOT NULL DEFAULT now(),
    date_paiement DATE,
    notes_cdg TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (annee, convention_id)
);

CREATE INDEX IF NOT EXISTS idx_demandes_avances_annee ON public.demandes_avances(annee);
CREATE INDEX IF NOT EXISTS idx_demandes_avances_structure ON public.demandes_avances(structure_id);
CREATE INDEX IF NOT EXISTS idx_demandes_avances_convention ON public.demandes_avances(convention_id);
CREATE INDEX IF NOT EXISTS idx_demandes_avances_pole ON public.demandes_avances(pole_id);

ALTER TABLE public.avances_campagnes_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandes_avances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Avances_config_select_auth" ON public.avances_campagnes_config;
CREATE POLICY "Avances_config_select_auth"
ON public.avances_campagnes_config
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS "Avances_config_admin_write" ON public.avances_campagnes_config;
CREATE POLICY "Avances_config_admin_write"
ON public.avances_campagnes_config
FOR ALL
TO authenticated
USING (public.ccmvr_is_admin())
WITH CHECK (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "Demandes_avances_select_scoped" ON public.demandes_avances;
CREATE POLICY "Demandes_avances_select_scoped"
ON public.demandes_avances
FOR SELECT
TO authenticated
USING (
    public.ccmvr_is_admin()
    OR public.ccmvr_is_elu()
    OR (
        public.ccmvr_user_role() = 'association'::text
        AND structure_id = public.ccmvr_user_structure_id()
    )
    OR (
        public.ccmvr_user_role() = 'pole_metier'::text
        AND EXISTS (
            SELECT 1 FROM public.poles p
            WHERE p.id = demandes_avances.pole_id
              AND p.code::text = public.ccmvr_user_pole_code()
        )
    )
);

DROP POLICY IF EXISTS "Demandes_avances_admin_write" ON public.demandes_avances;
CREATE POLICY "Demandes_avances_admin_write"
ON public.demandes_avances
FOR ALL
TO authenticated
USING (public.ccmvr_is_admin())
WITH CHECK (public.ccmvr_is_admin());

CREATE OR REPLACE FUNCTION public.ccmvr_asso_demander_avance(
    p_convention_id UUID,
    p_annee INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := public.ccmvr_user_role();
    v_struct_id UUID := public.ccmvr_user_structure_id();
    v_conv public.conventions%ROWTYPE;
    v_dossier public.dossiers_subventions%ROWTYPE;
    v_cfg public.avances_campagnes_config%ROWTYPE;
    v_annee INTEGER;
    v_base_n1 NUMERIC(12,2);
    v_montant_avance NUMERIC(12,2);
    v_existing public.demandes_avances%ROWTYPE;
    v_inserted public.demandes_avances%ROWTYPE;
    v_user_nom TEXT;
    v_user_email TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentification requise.';
    END IF;

    SELECT * INTO v_conv FROM public.conventions WHERE id = p_convention_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Convention introuvable.';
    END IF;

    IF v_role = 'association' THEN
        IF v_struct_id IS NULL OR v_conv.structure_id <> v_struct_id THEN
            RAISE EXCEPTION 'Accès refusé à cette convention.';
        END IF;
        IF NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
            RAISE EXCEPTION 'Votre compte secondaire est en lecture seule.';
        END IF;
    ELSIF NOT public.ccmvr_is_admin() THEN
        RAISE EXCEPTION 'Action réservée à l''association titulaire ou au Contrôle de Gestion.';
    END IF;

    IF NOT (
        v_conv.statut_signature = 'VALIDE'
        OR (v_conv.date_signature_ccmvr IS NOT NULL AND v_conv.date_signature_asso IS NOT NULL)
    ) THEN
        RAISE EXCEPTION 'Seules les conventions signées par les deux parties (2/2) sont éligibles à une demande d''avance.';
    END IF;

    IF upper(coalesce(v_conv.type_convention, '')) = 'AVENANT' THEN
        RAISE EXCEPTION 'Les avenants ne sont pas éligibles séparément à une demande d''avance.';
    END IF;

    IF upper(coalesce(v_conv.type_convention, '')) ~ '(MINIBUS|LOCAUX|PERSONNEL|MATERIEL|NATURE)' THEN
        RAISE EXCEPTION 'Seules les conventions financières sont éligibles à une demande d''avance.';
    END IF;

    v_annee := COALESCE(p_annee, EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER);
    SELECT * INTO v_cfg FROM public.avances_campagnes_config WHERE annee = v_annee;
    IF NOT FOUND OR NOT v_cfg.actif OR CURRENT_DATE < v_cfg.date_ouverture OR CURRENT_DATE > v_cfg.date_cloture THEN
        RAISE EXCEPTION 'La période de demande d''avance pour % n''est pas ouverte actuellement.', v_annee;
    END IF;

    SELECT * INTO v_existing
    FROM public.demandes_avances
    WHERE annee = v_annee AND convention_id = v_conv.id;
    IF FOUND THEN
        RETURN to_jsonb(v_existing);
    END IF;

    IF v_conv.dossier_id IS NOT NULL THEN
        SELECT * INTO v_dossier FROM public.dossiers_subventions WHERE id = v_conv.dossier_id;
    END IF;

    v_base_n1 := COALESCE(
        v_dossier.montant_vote,
        v_dossier.montant_propose_pole,
        v_dossier.montant_demande,
        v_conv.montant_nouveau,
        NULLIF(v_conv.custom_meta->>'montant', '')::NUMERIC,
        0
    );

    IF COALESCE(v_base_n1, 0) <= 0 THEN
        RAISE EXCEPTION 'Aucun montant de subvention N-1 financier éligible trouvé sur cette convention.';
    END IF;

    v_montant_avance := ROUND((v_base_n1 * v_cfg.taux_avance) / 100.0, 2);

    SELECT nom_complet, email INTO v_user_nom, v_user_email
    FROM public.profiles
    WHERE id = v_uid;

    INSERT INTO public.demandes_avances (
        annee,
        structure_id,
        convention_id,
        dossier_id,
        pole_id,
        montant_subvention_n1,
        taux_avance,
        montant_avance,
        statut,
        demandeur_user_id,
        demandeur_nom,
        demandeur_email
    )
    VALUES (
        v_annee,
        v_conv.structure_id,
        v_conv.id,
        v_conv.dossier_id,
        COALESCE(v_conv.pole_id, v_dossier.pole_id),
        v_base_n1,
        v_cfg.taux_avance,
        v_montant_avance,
        'DEMANDEE',
        v_uid,
        COALESCE(v_user_nom, v_user_email, 'Association'),
        v_user_email
    )
    ON CONFLICT (annee, convention_id) DO NOTHING
    RETURNING * INTO v_inserted;

    IF NOT FOUND THEN
        SELECT * INTO v_inserted
        FROM public.demandes_avances
        WHERE annee = v_annee AND convention_id = v_conv.id;
    END IF;

    RETURN to_jsonb(v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION public.ccmvr_asso_demander_avance(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ccmvr_asso_demander_avance(UUID, INTEGER) TO authenticated;
