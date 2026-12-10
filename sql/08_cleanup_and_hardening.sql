-- ==============================================================================
-- MIGRATION v6.2.1 — NETTOYAGE BASE SUPABASE, SÉCURITÉ STORAGE, LOCK ANON & RLS
-- Projet : Portail Unifié CCMVR (fnudhgwtgqznstnmzdfp)
-- Exécution : idempotente (ré-exécutable sans erreur)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. STORAGE (CRITIQUE) : Suppression des anciennes politiques publiques & bucket GED
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public Justificatifs Access" ON storage.objects;
DROP POLICY IF EXISTS "projet_ged_storage_select" ON storage.objects;
DROP POLICY IF EXISTS "projet_ged_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "projet_ged_storage_update" ON storage.objects;
DROP POLICY IF EXISTS "projet_ged_storage_delete" ON storage.objects;

-- Bucket projet-ged-documents désactivé/privatisé en SQL (Supabase interdit DELETE FROM storage.buckets via SQL)
UPDATE storage.buckets
SET public = false,
    file_size_limit = 1,
    allowed_mime_types = ARRAY['application/x-disabled-legacy']::text[]
WHERE id = 'projet-ged-documents';

-- Couper l'accès anon sur le bucket Enfance 2027 (100 % authentifié Portail)
DROP POLICY IF EXISTS "demandesub2027_storage_auth_insert" ON storage.objects;
CREATE POLICY "demandesub2027_storage_auth_insert" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'demandesub2027_docs'::text
    AND (NOT public.ccmvr_is_elu())
    AND (
        public.ccmvr_can_write_enfance_2027()
        OR (
            public.ccmvr_user_role() = 'association'::text
            AND public.ccmvr_asso_has_perm('edit_dossiers'::text)
            AND (storage.foldername(name))[1] = 'auth'::text
            AND (storage.foldername(name))[2] = (public.ccmvr_user_structure_id())::text
            AND EXISTS (
                SELECT 1
                FROM public.demandesub2027_associations a
                JOIN public.demandesub2027_dossiers d
                  ON d.association_id = a.id AND d.annee_campagne = 2027
                WHERE a.structure_id = public.ccmvr_user_structure_id()
                  AND d.statut = ANY (ARRAY['non_commence'::text, 'brouillon'::text, 'a_corriger'::text])
            )
        )
    )
);

-- ------------------------------------------------------------------------------
-- 2. SUPPRESSION DES 20 TABLES OBSOLÈTES / PROTOTYPES ÉTRANGERS AU PORTAIL
-- ------------------------------------------------------------------------------
-- Lot A : Anciennes tables V1 en anglais (test d'avril 2026)
DROP TABLE IF EXISTS
    public.application_metrics,
    public.metric_axe_links,
    public.form_metrics_config,
    public.form_axes,
    public.financial_records,
    public.messages,
    public.grant_applications,
    public.associations
CASCADE;

-- Lot B : Prototype Instances / Séances / Votes / GED (novembre 2026, abandonné)
DROP TABLE IF EXISTS
    public.projet_votes,
    public.projet_seance_presences,
    public.projet_pieces_jointes,
    public.projet_notifications_log,
    public.projet_dossier_historique,
    public.projet_commentaires,
    public.projet_dossiers,
    public.projet_seances,
    public.projet_profile_instances,
    public.projet_instances,
    public.projet_profiles,
    public.projet_config_app
CASCADE;

DROP FUNCTION IF EXISTS public.projet_set_updated_at() CASCADE;

-- ------------------------------------------------------------------------------
-- 3. LOCK ANON, SEARCH_PATH & DURCISSEMENT DES FONCTIONS SECURITY DEFINER
-- ------------------------------------------------------------------------------
REVOKE ALL ON TABLE public.association_preauthorizations FROM anon;
REVOKE ALL ON TABLE public.justificatifs_dossiers FROM anon;

ALTER FUNCTION public.handle_new_user() SET search_path = public;
ALTER FUNCTION public.demandesub2027_set_updated_at() SET search_path = public;

DO $$
DECLARE
    fn RECORD;
    kept_for_authenticated CONSTANT text[] := ARRAY[
        'ccmvr_is_admin',
        'ccmvr_is_staff',
        'ccmvr_is_elu',
        'ccmvr_user_role',
        'ccmvr_user_pole_code',
        'ccmvr_user_structure_id',
        'ccmvr_can_read_enfance_2027',
        'ccmvr_can_write_enfance_2027',
        'ccmvr_asso_has_perm',
        'ccmvr_asso_owns_dossier',
        'ccmvr_elu_can_read_dossier',
        'ccmvr_is_active_asso_principal',
        'ccmvr_asso_update_dossier',
        'ccmvr_asso_delete_draft_dossier',
        'demandesub2027_is_admin',
        'demandesub2027_get_my_dossier_auth',
        'demandesub2027_save_my_dossier_auth',
        'demandesub2027_submit_my_dossier_auth',
        'demandesub2027_register_my_document_auth',
        'demandesub2027_register_new_asso',
        'demandesub2027_apply_proposition_to_portail',
        'demandesub2027_set_statut_staff',
        'demandesub2027_delete_association_admin'
    ];
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS sig, p.proname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prokind = 'f'
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn.sig);
        IF fn.proname = ANY (kept_for_authenticated) THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.sig);
        ELSE
            EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', fn.sig);
        END IF;
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 4. OPTIMISATION RLS : INITPLAN (select auth.uid()) & SUPPRESSION DOUBLONS SELECT/UPDATE
-- ------------------------------------------------------------------------------

-- 4.1 conventions : Conventions_select_elu déjà couvert par Conventions_select_scoped
DROP POLICY IF EXISTS "Conventions_select_elu" ON public.conventions;

-- 4.2 interventions_techniques : fusion SELECT + (select auth.uid())
DROP POLICY IF EXISTS "Interventions_select_elu" ON public.interventions_techniques;
DROP POLICY IF EXISTS "Interventions_select_scoped" ON public.interventions_techniques;
CREATE POLICY "Interventions_select_scoped" ON public.interventions_techniques
FOR SELECT TO authenticated
USING (
    public.ccmvr_is_staff()
    OR public.ccmvr_user_role() = 'agent_technique'::text
    OR (public.ccmvr_is_elu() AND (statut)::text = 'REALISE'::text)
    OR (
        public.ccmvr_user_role() = 'association'::text
        AND (statut)::text = 'REALISE'::text
        AND structure_id = public.ccmvr_user_structure_id()
    )
);

DROP POLICY IF EXISTS "Interventions_update_internal" ON public.interventions_techniques;
CREATE POLICY "Interventions_update_internal" ON public.interventions_techniques
FOR UPDATE TO authenticated
USING (
    public.ccmvr_is_staff()
    OR (
        public.ccmvr_user_role() = 'agent_technique'::text
        AND agent_declarant_id IN (
            SELECT a.id FROM public.agents_techniques a WHERE a.auth_user_id = (select auth.uid())
        )
    )
)
WITH CHECK (
    public.ccmvr_is_staff()
    OR (
        public.ccmvr_user_role() = 'agent_technique'::text
        AND agent_declarant_id IN (
            SELECT a.id FROM public.agents_techniques a WHERE a.auth_user_id = (select auth.uid())
        )
    )
);

-- 4.3 profiles : scinder Profiles_admin_all en INSERT/DELETE + unifier SELECT/UPDATE avec (select auth.uid())
DROP POLICY IF EXISTS "Profiles_admin_all" ON public.profiles;
DROP POLICY IF EXISTS "Profiles_admin_insert" ON public.profiles;
DROP POLICY IF EXISTS "Profiles_admin_delete" ON public.profiles;
CREATE POLICY "Profiles_admin_insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "Profiles_admin_delete" ON public.profiles FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "Profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "Profiles_select_own_or_admin" ON public.profiles
FOR SELECT TO authenticated
USING (
    id = (select auth.uid())
    OR public.ccmvr_is_admin()
    OR (
        role = 'association'::text
        AND structure_id IS NOT NULL
        AND public.ccmvr_is_active_asso_principal(structure_id)
    )
);

DROP POLICY IF EXISTS "Profiles_update_self_asso" ON public.profiles;
CREATE POLICY "Profiles_update_self_asso" ON public.profiles
FOR UPDATE TO authenticated
USING (
    public.ccmvr_is_admin()
    OR (id = (select auth.uid()) AND public.ccmvr_user_role() = 'association'::text)
)
WITH CHECK (
    public.ccmvr_is_admin()
    OR (
        id = (select auth.uid())
        AND role = 'association'::text
        AND pole_code IS NULL
        AND NOT (structure_id IS DISTINCT FROM public.ccmvr_user_structure_id())
    )
);

-- 4.4 prestations_nature_consommees : une seule policy par commande (SELECT, INSERT, UPDATE, DELETE)
DROP POLICY IF EXISTS "Prestations_select_elu" ON public.prestations_nature_consommees;
DROP POLICY IF EXISTS "Prestations_select_scoped" ON public.prestations_nature_consommees;
CREATE POLICY "Prestations_select_scoped" ON public.prestations_nature_consommees
FOR SELECT TO authenticated
USING (
    public.ccmvr_is_staff()
    OR public.ccmvr_is_elu()
    OR structure_id = public.ccmvr_user_structure_id()
);

DROP POLICY IF EXISTS "Prestations_write_regie_admin" ON public.prestations_nature_consommees;
DROP POLICY IF EXISTS "Prestations_insert_asso_minibus" ON public.prestations_nature_consommees;
DROP POLICY IF EXISTS "Prestations_insert_scoped" ON public.prestations_nature_consommees;
CREATE POLICY "Prestations_insert_scoped" ON public.prestations_nature_consommees
FOR INSERT TO authenticated
WITH CHECK (
    (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'pole_accueil'::text, 'pole_batiments'::text, 'service_technique'::text, 'pole_metier'::text]))
    OR (
        public.ccmvr_user_role() = 'association'::text
        AND structure_id = public.ccmvr_user_structure_id()
        AND (statut)::text = 'DEMANDE_RESERVATION'::text
        AND quantite >= (0)::numeric
        AND EXISTS (
            SELECT 1 FROM public.types_prestations_nature t
            WHERE t.id = prestations_nature_consommees.type_prestation_id
              AND (t.code)::text = 'MINIBUS_KM'::text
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
              AND (c.statut_signature)::text = 'VALIDE'::text
              AND (
                  upper(COALESCE(c.type_convention, ''::character varying)::text) ~~ '%MINIBUS%'::text
                  OR upper(COALESCE(c.nom_fichier_docx, ''::text)) ~~ '%MINIBUS%'::text
              )
        )
    )
);

DROP POLICY IF EXISTS "Prestations_update_asso_edl" ON public.prestations_nature_consommees;
DROP POLICY IF EXISTS "Prestations_update_scoped" ON public.prestations_nature_consommees;
CREATE POLICY "Prestations_update_scoped" ON public.prestations_nature_consommees
FOR UPDATE TO authenticated
USING (
    (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'pole_accueil'::text, 'pole_batiments'::text, 'service_technique'::text, 'pole_metier'::text]))
    OR (
        public.ccmvr_user_role() = 'association'::text
        AND structure_id = public.ccmvr_user_structure_id()
        AND (statut)::text = ANY ((ARRAY['DEMANDE_RESERVATION'::character varying, 'RESERVE'::character varying, 'CONFIRME'::character varying])::text[])
    )
)
WITH CHECK (
    (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'pole_accueil'::text, 'pole_batiments'::text, 'service_technique'::text, 'pole_metier'::text]))
    OR (
        public.ccmvr_user_role() = 'association'::text
        AND structure_id = public.ccmvr_user_structure_id()
        AND (statut)::text = ANY ((ARRAY['DEMANDE_RESERVATION'::character varying, 'RESERVE'::character varying, 'CONFIRME'::character varying, 'VALIDE'::character varying])::text[])
    )
);

DROP POLICY IF EXISTS "Prestations_delete_regie_admin" ON public.prestations_nature_consommees;
CREATE POLICY "Prestations_delete_regie_admin" ON public.prestations_nature_consommees
FOR DELETE TO authenticated
USING (
    public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'pole_accueil'::text, 'pole_batiments'::text, 'service_technique'::text, 'pole_metier'::text])
);

-- 4.5 Scission FOR ALL -> INSERT/UPDATE/DELETE sur les tables référentiels & instruction
-- agents_techniques
DROP POLICY IF EXISTS "Agents_tech_write_managers" ON public.agents_techniques;
DROP POLICY IF EXISTS "Agents_tech_insert_managers" ON public.agents_techniques;
DROP POLICY IF EXISTS "Agents_tech_update_managers" ON public.agents_techniques;
DROP POLICY IF EXISTS "Agents_tech_delete_managers" ON public.agents_techniques;
CREATE POLICY "Agents_tech_insert_managers" ON public.agents_techniques FOR INSERT TO authenticated WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text]));
CREATE POLICY "Agents_tech_update_managers" ON public.agents_techniques FOR UPDATE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text])) WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text]));
CREATE POLICY "Agents_tech_delete_managers" ON public.agents_techniques FOR DELETE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text]));

-- association_preauthorizations
DROP POLICY IF EXISTS "AssoPreauth_write_admin_or_principal" ON public.association_preauthorizations;
DROP POLICY IF EXISTS "AssoPreauth_insert_admin_or_principal" ON public.association_preauthorizations;
DROP POLICY IF EXISTS "AssoPreauth_update_admin_or_principal" ON public.association_preauthorizations;
DROP POLICY IF EXISTS "AssoPreauth_delete_admin_or_principal" ON public.association_preauthorizations;
CREATE POLICY "AssoPreauth_insert_admin_or_principal" ON public.association_preauthorizations FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin() OR public.ccmvr_is_active_asso_principal(structure_id));
CREATE POLICY "AssoPreauth_update_admin_or_principal" ON public.association_preauthorizations FOR UPDATE TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_is_active_asso_principal(structure_id)) WITH CHECK (public.ccmvr_is_admin() OR public.ccmvr_is_active_asso_principal(structure_id));
CREATE POLICY "AssoPreauth_delete_admin_or_principal" ON public.association_preauthorizations FOR DELETE TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_is_active_asso_principal(structure_id));

-- budgets_exercices
DROP POLICY IF EXISTS "Budgets_write_scoped" ON public.budgets_exercices;
DROP POLICY IF EXISTS "Budgets_insert_scoped" ON public.budgets_exercices;
DROP POLICY IF EXISTS "Budgets_update_scoped" ON public.budgets_exercices;
DROP POLICY IF EXISTS "Budgets_delete_scoped" ON public.budgets_exercices;
CREATE POLICY "Budgets_insert_scoped" ON public.budgets_exercices FOR INSERT TO authenticated WITH CHECK (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = budgets_exercices.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
);
CREATE POLICY "Budgets_update_scoped" ON public.budgets_exercices FOR UPDATE TO authenticated USING (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = budgets_exercices.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
) WITH CHECK (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = budgets_exercices.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
);
CREATE POLICY "Budgets_delete_scoped" ON public.budgets_exercices FOR DELETE TO authenticated USING (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = budgets_exercices.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
);

-- valeurs_criteres
DROP POLICY IF EXISTS "Valeurs_write_scoped" ON public.valeurs_criteres;
DROP POLICY IF EXISTS "Valeurs_insert_scoped" ON public.valeurs_criteres;
DROP POLICY IF EXISTS "Valeurs_update_scoped" ON public.valeurs_criteres;
DROP POLICY IF EXISTS "Valeurs_delete_scoped" ON public.valeurs_criteres;
CREATE POLICY "Valeurs_insert_scoped" ON public.valeurs_criteres FOR INSERT TO authenticated WITH CHECK (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = valeurs_criteres.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
);
CREATE POLICY "Valeurs_update_scoped" ON public.valeurs_criteres FOR UPDATE TO authenticated USING (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = valeurs_criteres.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
) WITH CHECK (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = valeurs_criteres.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
);
CREATE POLICY "Valeurs_delete_scoped" ON public.valeurs_criteres FOR DELETE TO authenticated USING (
    public.ccmvr_is_admin() OR public.ccmvr_asso_owns_dossier(dossier_id, true)
    OR EXISTS (SELECT 1 FROM public.dossiers_subventions d JOIN public.poles p ON p.id = d.pole_id WHERE d.id = valeurs_criteres.dossier_id AND public.ccmvr_user_role() = 'pole_metier'::text AND (p.code)::text = public.ccmvr_user_pole_code() AND (d.statut_workflow)::text <> 'BROUILLON'::text)
);

-- conventions_socles
DROP POLICY IF EXISTS "Socles_write_admin" ON public.conventions_socles;
DROP POLICY IF EXISTS "Socles_insert_admin" ON public.conventions_socles;
DROP POLICY IF EXISTS "Socles_update_admin" ON public.conventions_socles;
DROP POLICY IF EXISTS "Socles_delete_admin" ON public.conventions_socles;
CREATE POLICY "Socles_insert_admin" ON public.conventions_socles FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "Socles_update_admin" ON public.conventions_socles FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "Socles_delete_admin" ON public.conventions_socles FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

-- criteres_metiers
DROP POLICY IF EXISTS "Criteres_write_admin_or_pole" ON public.criteres_metiers;
DROP POLICY IF EXISTS "Criteres_insert_admin_or_pole" ON public.criteres_metiers;
DROP POLICY IF EXISTS "Criteres_update_admin_or_pole" ON public.criteres_metiers;
DROP POLICY IF EXISTS "Criteres_delete_admin_or_pole" ON public.criteres_metiers;
CREATE POLICY "Criteres_insert_admin_or_pole" ON public.criteres_metiers FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin() OR (public.ccmvr_user_role() = 'pole_metier'::text AND EXISTS (SELECT 1 FROM public.poles p WHERE p.id = criteres_metiers.pole_id AND (p.code)::text = public.ccmvr_user_pole_code())));
CREATE POLICY "Criteres_update_admin_or_pole" ON public.criteres_metiers FOR UPDATE TO authenticated USING (public.ccmvr_is_admin() OR (public.ccmvr_user_role() = 'pole_metier'::text AND EXISTS (SELECT 1 FROM public.poles p WHERE p.id = criteres_metiers.pole_id AND (p.code)::text = public.ccmvr_user_pole_code()))) WITH CHECK (public.ccmvr_is_admin() OR (public.ccmvr_user_role() = 'pole_metier'::text AND EXISTS (SELECT 1 FROM public.poles p WHERE p.id = criteres_metiers.pole_id AND (p.code)::text = public.ccmvr_user_pole_code())));
CREATE POLICY "Criteres_delete_admin_or_pole" ON public.criteres_metiers FOR DELETE TO authenticated USING (public.ccmvr_is_admin() OR (public.ccmvr_user_role() = 'pole_metier'::text AND EXISTS (SELECT 1 FROM public.poles p WHERE p.id = criteres_metiers.pole_id AND (p.code)::text = public.ccmvr_user_pole_code())));

-- equipements_sites
DROP POLICY IF EXISTS "Equipements_write_internal" ON public.equipements_sites;
DROP POLICY IF EXISTS "Equipements_insert_internal" ON public.equipements_sites;
DROP POLICY IF EXISTS "Equipements_update_internal" ON public.equipements_sites;
DROP POLICY IF EXISTS "Equipements_delete_internal" ON public.equipements_sites;
CREATE POLICY "Equipements_insert_internal" ON public.equipements_sites FOR INSERT TO authenticated WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_metier'::text]));
CREATE POLICY "Equipements_update_internal" ON public.equipements_sites FOR UPDATE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_metier'::text])) WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_metier'::text]));
CREATE POLICY "Equipements_delete_internal" ON public.equipements_sites FOR DELETE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_metier'::text]));

-- poles
DROP POLICY IF EXISTS "Poles_admin_write" ON public.poles;
DROP POLICY IF EXISTS "Poles_admin_insert" ON public.poles;
DROP POLICY IF EXISTS "Poles_admin_update" ON public.poles;
DROP POLICY IF EXISTS "Poles_admin_delete" ON public.poles;
CREATE POLICY "Poles_admin_insert" ON public.poles FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "Poles_admin_update" ON public.poles FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "Poles_admin_delete" ON public.poles FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

-- tarifs_millesimes
DROP POLICY IF EXISTS "Tarifs_write_tech_admin" ON public.tarifs_millesimes;
DROP POLICY IF EXISTS "Tarifs_insert_tech_admin" ON public.tarifs_millesimes;
DROP POLICY IF EXISTS "Tarifs_update_tech_admin" ON public.tarifs_millesimes;
DROP POLICY IF EXISTS "Tarifs_delete_tech_admin" ON public.tarifs_millesimes;
CREATE POLICY "Tarifs_insert_tech_admin" ON public.tarifs_millesimes FOR INSERT TO authenticated WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text]));
CREATE POLICY "Tarifs_update_tech_admin" ON public.tarifs_millesimes FOR UPDATE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text])) WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text]));
CREATE POLICY "Tarifs_delete_tech_admin" ON public.tarifs_millesimes FOR DELETE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text]));

-- types_prestations_nature
DROP POLICY IF EXISTS "Types_nature_write_tech_admin" ON public.types_prestations_nature;
DROP POLICY IF EXISTS "Types_nature_insert_tech_admin" ON public.types_prestations_nature;
DROP POLICY IF EXISTS "Types_nature_update_tech_admin" ON public.types_prestations_nature;
DROP POLICY IF EXISTS "Types_nature_delete_tech_admin" ON public.types_prestations_nature;
CREATE POLICY "Types_nature_insert_tech_admin" ON public.types_prestations_nature FOR INSERT TO authenticated WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text]));
CREATE POLICY "Types_nature_update_tech_admin" ON public.types_prestations_nature FOR UPDATE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text])) WITH CHECK (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text]));
CREATE POLICY "Types_nature_delete_tech_admin" ON public.types_prestations_nature FOR DELETE TO authenticated USING (public.ccmvr_user_role() = ANY (ARRAY['admin'::text, 'service_technique'::text, 'pole_batiments'::text, 'pole_accueil'::text]));

-- 4.6 Déduplication des 8 tables demandesub2027_*
-- demandesub2027_associations
DROP POLICY IF EXISTS "demandesub2027_admin_all_asso" ON public.demandesub2027_associations;
DROP POLICY IF EXISTS "demandesub2027_staff_select_asso" ON public.demandesub2027_associations;
DROP POLICY IF EXISTS "demandesub2027_enfance_update_asso" ON public.demandesub2027_associations;
CREATE POLICY "demandesub2027_staff_select_asso" ON public.demandesub2027_associations FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_write_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_asso" ON public.demandesub2027_associations FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_enfance_update_asso" ON public.demandesub2027_associations FOR UPDATE TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_write_enfance_2027()) WITH CHECK (public.ccmvr_is_admin() OR public.ccmvr_can_write_enfance_2027());
CREATE POLICY "demandesub2027_admin_delete_asso" ON public.demandesub2027_associations FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

-- demandesub2027_dossiers
DROP POLICY IF EXISTS "demandesub2027_admin_all_dossiers" ON public.demandesub2027_dossiers;
DROP POLICY IF EXISTS "demandesub2027_staff_select_dossiers" ON public.demandesub2027_dossiers;
DROP POLICY IF EXISTS "demandesub2027_enfance_update_dossiers" ON public.demandesub2027_dossiers;
CREATE POLICY "demandesub2027_staff_select_dossiers" ON public.demandesub2027_dossiers FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_write_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_dossiers" ON public.demandesub2027_dossiers FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_enfance_update_dossiers" ON public.demandesub2027_dossiers FOR UPDATE TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_write_enfance_2027()) WITH CHECK (public.ccmvr_is_admin() OR public.ccmvr_can_write_enfance_2027());
CREATE POLICY "demandesub2027_admin_delete_dossiers" ON public.demandesub2027_dossiers FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

-- 6 tables Enfance en lecture staff + écriture admin
DROP POLICY IF EXISTS "demandesub2027_admin_all_bilan" ON public.demandesub2027_bilan;
DROP POLICY IF EXISTS "demandesub2027_staff_select_bilan" ON public.demandesub2027_bilan;
CREATE POLICY "demandesub2027_staff_select_bilan" ON public.demandesub2027_bilan FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_read_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_bilan" ON public.demandesub2027_bilan FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_update_bilan" ON public.demandesub2027_bilan FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_delete_bilan" ON public.demandesub2027_bilan FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "demandesub2027_admin_all_charges" ON public.demandesub2027_charges;
DROP POLICY IF EXISTS "demandesub2027_staff_select_charges" ON public.demandesub2027_charges;
CREATE POLICY "demandesub2027_staff_select_charges" ON public.demandesub2027_charges FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_read_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_charges" ON public.demandesub2027_charges FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_update_charges" ON public.demandesub2027_charges FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_delete_charges" ON public.demandesub2027_charges FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "demandesub2027_admin_all_docs" ON public.demandesub2027_documents;
DROP POLICY IF EXISTS "demandesub2027_staff_select_docs" ON public.demandesub2027_documents;
CREATE POLICY "demandesub2027_staff_select_docs" ON public.demandesub2027_documents FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_read_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_docs" ON public.demandesub2027_documents FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_update_docs" ON public.demandesub2027_documents FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_delete_docs" ON public.demandesub2027_documents FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "demandesub2027_admin_all_histo" ON public.demandesub2027_historique_modifs;
DROP POLICY IF EXISTS "demandesub2027_staff_select_histo" ON public.demandesub2027_historique_modifs;
CREATE POLICY "demandesub2027_staff_select_histo" ON public.demandesub2027_historique_modifs FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_read_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_histo" ON public.demandesub2027_historique_modifs FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_update_histo" ON public.demandesub2027_historique_modifs FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_delete_histo" ON public.demandesub2027_historique_modifs FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "demandesub2027_admin_all_recettes" ON public.demandesub2027_recettes;
DROP POLICY IF EXISTS "demandesub2027_staff_select_recettes" ON public.demandesub2027_recettes;
CREATE POLICY "demandesub2027_staff_select_recettes" ON public.demandesub2027_recettes FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_read_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_recettes" ON public.demandesub2027_recettes FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_update_recettes" ON public.demandesub2027_recettes FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_delete_recettes" ON public.demandesub2027_recettes FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

DROP POLICY IF EXISTS "demandesub2027_admin_all_services" ON public.demandesub2027_services;
DROP POLICY IF EXISTS "demandesub2027_staff_select_services" ON public.demandesub2027_services;
CREATE POLICY "demandesub2027_staff_select_services" ON public.demandesub2027_services FOR SELECT TO authenticated USING (public.ccmvr_is_admin() OR public.ccmvr_can_read_enfance_2027());
CREATE POLICY "demandesub2027_admin_insert_services" ON public.demandesub2027_services FOR INSERT TO authenticated WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_update_services" ON public.demandesub2027_services FOR UPDATE TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());
CREATE POLICY "demandesub2027_admin_delete_services" ON public.demandesub2027_services FOR DELETE TO authenticated USING (public.ccmvr_is_admin());

-- ------------------------------------------------------------------------------
-- 5. INDEX SUR TOUTES LES CLÉS ÉTRANGÈRES DU PORTAIL & MODULE ENFANCE 2027
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_agents_techniques_auth_user_id ON public.agents_techniques(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_asso_preauth_created_by ON public.association_preauthorizations(created_by);
CREATE INDEX IF NOT EXISTS idx_ccmvr_otps_convention_id ON public.ccmvr_otps(convention_id);
CREATE INDEX IF NOT EXISTS idx_ccmvr_otps_user_id ON public.ccmvr_otps(user_id);
CREATE INDEX IF NOT EXISTS idx_conventions_dossier_id ON public.conventions(dossier_id);
CREATE INDEX IF NOT EXISTS idx_conventions_parent_convention_id ON public.conventions(parent_convention_id);
CREATE INDEX IF NOT EXISTS idx_conventions_pole_id ON public.conventions(pole_id);
CREATE INDEX IF NOT EXISTS idx_conventions_structure_id ON public.conventions(structure_id);
CREATE INDEX IF NOT EXISTS idx_demandesub2027_charges_service_id ON public.demandesub2027_charges(service_id);
CREATE INDEX IF NOT EXISTS idx_demandesub2027_recettes_service_id ON public.demandesub2027_recettes(service_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_subventions_pole_id ON public.dossiers_subventions(pole_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_subventions_structure_id ON public.dossiers_subventions(structure_id);
CREATE INDEX IF NOT EXISTS idx_equipements_sites_structure_id ON public.equipements_sites(structure_id);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_agent_declarant_id ON public.interventions_techniques(agent_declarant_id);
CREATE INDEX IF NOT EXISTS idx_interventions_tech_equipement_id ON public.interventions_techniques(equipement_id);
CREATE INDEX IF NOT EXISTS idx_justificatifs_dossiers_uploaded_by ON public.justificatifs_dossiers(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_prestations_nature_dossier_id ON public.prestations_nature_consommees(dossier_id);
CREATE INDEX IF NOT EXISTS idx_prestations_nature_structure_id ON public.prestations_nature_consommees(structure_id);
CREATE INDEX IF NOT EXISTS idx_prestations_nature_type_id ON public.prestations_nature_consommees(type_prestation_id);
CREATE INDEX IF NOT EXISTS idx_profiles_association_id ON public.profiles(association_id);
CREATE INDEX IF NOT EXISTS idx_profiles_pole_code ON public.profiles(pole_code);
CREATE INDEX IF NOT EXISTS idx_profiles_validated_by ON public.profiles(validated_by);
CREATE INDEX IF NOT EXISTS idx_valeurs_criteres_critere_id ON public.valeurs_criteres(critere_id);

-- ------------------------------------------------------------------------------
-- 6. TRIGGERS GUARD : EXEMPTION SERVICE_ROLE (EDGE FUNCTIONS) & SQL ADMIN (POSTGRES)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ccmvr_guard_profiles_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    IF coalesce(auth.role(), '') = 'service_role'
       OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
        RETURN NEW;
    END IF;

    IF NOT public.ccmvr_is_admin() THEN
        IF NEW.role IS DISTINCT FROM OLD.role
           OR NEW.pole_code IS DISTINCT FROM OLD.pole_code
           OR NEW.structure_id IS DISTINCT FROM OLD.structure_id
           OR NEW.permissions IS DISTINCT FROM OLD.permissions
           OR NEW.account_tier IS DISTINCT FROM OLD.account_tier
           OR NEW.access_status IS DISTINCT FROM OLD.access_status
           OR NEW.asso_permissions IS DISTINCT FROM OLD.asso_permissions
           OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
           OR NEW.validated_at IS DISTINCT FROM OLD.validated_at
           OR NEW.validated_by IS DISTINCT FROM OLD.validated_by THEN
            RAISE EXCEPTION 'Modification non autorisée des privilèges ou du rattachement du profil.';
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ccmvr_guard_conventions_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_role TEXT;
    v_jwt_role TEXT;
BEGIN
    v_jwt_role := coalesce(auth.role(), '');
    IF v_jwt_role = 'service_role'
       OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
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
$function$;

CREATE OR REPLACE FUNCTION public.ccmvr_guard_dossier_association_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

REVOKE EXECUTE ON FUNCTION public.ccmvr_guard_profiles_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ccmvr_guard_dossier_association_write() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ccmvr_guard_conventions_write() FROM PUBLIC, anon, authenticated;
