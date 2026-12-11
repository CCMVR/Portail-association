-- ==============================================================================
-- MIGRATION v6.4.2 : CONSOLIDATION RLS MODULE SPORT 2027
-- Supprime les 6 warnings multiple_permissive_policies et autorise les Élus à lire les pièces
-- ==============================================================================

-- 1. public.sport_campagnes_config
DROP POLICY IF EXISTS "SportConfig_select_auth" ON public.sport_campagnes_config;
DROP POLICY IF EXISTS "SportConfig_write_staff" ON public.sport_campagnes_config;
DROP POLICY IF EXISTS "SportConfig_insert_staff" ON public.sport_campagnes_config;
DROP POLICY IF EXISTS "SportConfig_update_staff" ON public.sport_campagnes_config;
DROP POLICY IF EXISTS "SportConfig_delete_staff" ON public.sport_campagnes_config;

CREATE POLICY "SportConfig_select_auth" ON public.sport_campagnes_config
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "SportConfig_insert_staff" ON public.sport_campagnes_config
    FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    );

CREATE POLICY "SportConfig_update_staff" ON public.sport_campagnes_config
    FOR UPDATE TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    )
    WITH CHECK (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    );

CREATE POLICY "SportConfig_delete_staff" ON public.sport_campagnes_config
    FOR DELETE TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    );

-- 2. public.sport_dossiers_2027
DROP POLICY IF EXISTS "SportDossiers_staff_all" ON public.sport_dossiers_2027;
DROP POLICY IF EXISTS "SportDossiers_asso_select" ON public.sport_dossiers_2027;
DROP POLICY IF EXISTS "SportDossiers_elu_select" ON public.sport_dossiers_2027;
DROP POLICY IF EXISTS "SportDossiers_select_auth" ON public.sport_dossiers_2027;
DROP POLICY IF EXISTS "SportDossiers_insert_staff" ON public.sport_dossiers_2027;
DROP POLICY IF EXISTS "SportDossiers_update_staff" ON public.sport_dossiers_2027;
DROP POLICY IF EXISTS "SportDossiers_delete_staff" ON public.sport_dossiers_2027;

CREATE POLICY "SportDossiers_select_auth" ON public.sport_dossiers_2027
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
        OR public.ccmvr_is_elu()
        OR (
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
        )
    );

CREATE POLICY "SportDossiers_insert_staff" ON public.sport_dossiers_2027
    FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    );

CREATE POLICY "SportDossiers_update_staff" ON public.sport_dossiers_2027
    FOR UPDATE TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    )
    WITH CHECK (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    );

CREATE POLICY "SportDossiers_delete_staff" ON public.sport_dossiers_2027
    FOR DELETE TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
    );

-- 3. public.sport_documents_2027
DROP POLICY IF EXISTS "SportDocs_staff_all" ON public.sport_documents_2027;
DROP POLICY IF EXISTS "SportDocs_asso_all" ON public.sport_documents_2027;
DROP POLICY IF EXISTS "SportDocs_select_auth" ON public.sport_documents_2027;
DROP POLICY IF EXISTS "SportDocs_insert_auth" ON public.sport_documents_2027;
DROP POLICY IF EXISTS "SportDocs_update_auth" ON public.sport_documents_2027;
DROP POLICY IF EXISTS "SportDocs_delete_auth" ON public.sport_documents_2027;

CREATE POLICY "SportDocs_select_auth" ON public.sport_documents_2027
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_user_role() = 'admin'
        OR (public.ccmvr_user_role() = 'pole_metier' AND public.ccmvr_user_pole_code() = 'SPORT')
        OR public.ccmvr_is_elu()
        OR (
            public.ccmvr_user_role() = 'association'
            AND EXISTS (
                SELECT 1 FROM public.sport_dossiers_2027 d
                WHERE d.id = sport_documents_2027.dossier_id
                  AND d.structure_id = public.ccmvr_user_structure_id()
            )
        )
    );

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
            )
        )
    );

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
            )
        )
    );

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
            )
        )
    );
