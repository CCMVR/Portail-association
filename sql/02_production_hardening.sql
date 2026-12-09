-- ==============================================================================
-- DURCISSEMENT PRODUCTION SUPABASE (LANCEMENT PUBLIC CCMVR)
-- 1. Nettoyage complet des données de test (conservation Jessica ANDRE + référentiels)
-- 2. Mise à jour des colonnes profiles & suppression code_acces en clair
-- 3. Fonctions helper RLS SECURITY DEFINER + Vue confidentielle Association
-- 4. Politiques RLS strictes (aucun accès anon, cloisonnement Pôle & Association)
-- 5. Bucket Storage privé avec droits contrôlés (relais + purge Desktop CDG/Pôle)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 1. MISE À JOUR STRUCTURELLE DE PROFILES & AGENTS_TECHNIQUES
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS pole_code VARCHAR(30) REFERENCES public.poles(code),
    ADD COLUMN IF NOT EXISTS nom_complet VARCHAR(150),
    ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();

ALTER TABLE public.agents_techniques
    ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Suppression définitive de la colonne mot de passe en clair (gérée via Supabase Auth + manage-tech-agent)
ALTER TABLE public.agents_techniques
    DROP COLUMN IF EXISTS code_acces;

-- ------------------------------------------------------------------------------
-- 2. ASSAINISSEMENT DES PROFILS INTERNES CCMVR
-- ------------------------------------------------------------------------------
UPDATE public.profiles SET role = 'admin', pole_code = 'CDG', nom_complet = COALESCE(nom_complet, 'Contrôle de Gestion CCMVR')
WHERE lower(email) IN ('controle@ccmvr.fr', 'admin@ccmvr.fr');

UPDATE public.profiles SET role = 'pole_metier', pole_code = 'SPORT', nom_complet = COALESCE(nom_complet, 'Pôle Sport & Équipements')
WHERE lower(email) = 'sport@ccmvr.fr';

UPDATE public.profiles SET role = 'pole_metier', pole_code = 'ENFANCE', nom_complet = COALESCE(nom_complet, 'Pôle Enfance Jeunesse Solidarité')
WHERE lower(email) = 'enfance@ccmvr.fr';

UPDATE public.profiles SET role = 'pole_metier', pole_code = 'CULTURE', nom_complet = COALESCE(nom_complet, 'Pôle Culture & Enseignement Artistique')
WHERE lower(email) = 'culture@ccmvr.fr';

UPDATE public.profiles SET role = 'pole_metier', pole_code = 'TOURISME', nom_complet = COALESCE(nom_complet, 'Pôle Tourisme & Patrimoine')
WHERE lower(email) = 'tourisme@ccmvr.fr';

UPDATE public.profiles SET role = 'pole_metier', pole_code = 'ECONOMIE', nom_complet = COALESCE(nom_complet, 'Pôle Développement Économique')
WHERE lower(email) = 'economie@ccmvr.fr';

UPDATE public.profiles SET role = 'pole_accueil', pole_code = 'ACCUEIL', nom_complet = COALESCE(nom_complet, 'Service Accueil & Flotte Minibus')
WHERE lower(email) = 'accueil@ccmvr.fr';

UPDATE public.profiles SET role = 'pole_batiments', pole_code = 'BATIMENTS', nom_complet = COALESCE(nom_complet, 'Pôle Patrimoine, Bâtiments & Logistique')
WHERE lower(email) = 'batiments@ccmvr.fr';

UPDATE public.profiles SET role = 'service_technique', pole_code = 'TECHNIQUE', nom_complet = COALESCE(nom_complet, 'Chef des Services Techniques')
WHERE lower(email) = 'technique@ccmvr.fr';

-- ------------------------------------------------------------------------------
-- 3. NETTOYAGE STRICT DES DONNÉES DE TEST (CONSERVE JESSICA ANDRE & RÉFÉRENTIELS)
-- ------------------------------------------------------------------------------
DELETE FROM public.interventions_techniques
WHERE agent_declarant_nom ILIKE '%TEST%' OR structure_nom IN ('Jdbsbd', 'Jdbdb');

DELETE FROM public.agents_techniques
WHERE lower(identifiant) = 't.test' OR (prenom = 'TEST' AND nom = 'TEST');

DELETE FROM public.structures
WHERE siret = '50800372000028' OR nom_officiel ILIKE '%KONSL''DIZ%';

DELETE FROM public.dossiers_subventions
WHERE intitule_projet = 'hghgfhf';

DELETE FROM public.profiles
WHERE lower(email) = 'maximejacquiot@lecontrole.fr';

-- ------------------------------------------------------------------------------
-- 4. FONCTIONS HELPER RLS (SECURITY DEFINER)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ccmvr_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.ccmvr_user_pole_code()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT pole_code FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.ccmvr_user_structure_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT structure_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.ccmvr_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE((SELECT role = 'admin' FROM public.profiles WHERE id = auth.uid() LIMIT 1), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.ccmvr_is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (SELECT role IN ('admin', 'pole_metier', 'pole_accueil', 'pole_batiments', 'service_technique', 'pole_dsi')
         FROM public.profiles WHERE id = auth.uid() LIMIT 1),
        FALSE
    );
$$;

-- Inscription / rattachement sécurisé d'une structure associative lors du signup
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
            siret,
            rna,
            nom_officiel,
            nom_dusage,
            adresse_siege,
            code_postal,
            ville,
            email_contact,
            telephone,
            representant_prenom,
            representant_nom,
            representant_fonction,
            iban,
            bic,
            signataire_cer_nom,
            date_signature_cer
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
        id,
        email,
        nom_complet,
        role,
        pole_code,
        structure_id,
        updated_at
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
-- 5. VUE CONFIDENTIELLE POUR LES ASSOCIATIONS + TRIGGER ANTI-FALSIFICATION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_dossiers_association AS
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
    -- Masquage des notes internes instructeurs/CdG : on ne renvoie que les champs publics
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
    d.updated_at
FROM public.dossiers_subventions d
WHERE d.structure_id = public.ccmvr_user_structure_id();

GRANT SELECT ON public.v_dossiers_association TO authenticated;
REVOKE ALL ON public.v_dossiers_association FROM anon;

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
            IF NEW.statut_workflow NOT IN ('BROUILLON', 'DEPOSE') THEN
                NEW.statut_workflow := 'DEPOSE';
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            NEW.montant_propose_pole := OLD.montant_propose_pole;
            NEW.montant_vote := OLD.montant_vote;
            NEW.notes_internes_cdg := OLD.notes_internes_cdg;
            NEW.date_visa_cdg := OLD.date_visa_cdg;
            NEW.date_vote_conseil := OLD.date_vote_conseil;
            NEW.pole_id := OLD.pole_id;
            IF OLD.statut_workflow NOT IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS') THEN
                RAISE EXCEPTION 'Modification interdite : dossier déjà en cours d''instruction.';
            END IF;
            IF NEW.statut_workflow NOT IN ('BROUILLON', 'DEPOSE', 'RETOUR_INCOMPLET_SOUMIS') THEN
                NEW.statut_workflow := 'RETOUR_INCOMPLET_SOUMIS';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_dossier_association_write ON public.dossiers_subventions;
CREATE TRIGGER trg_guard_dossier_association_write
    BEFORE INSERT OR UPDATE ON public.dossiers_subventions
    FOR EACH ROW EXECUTE FUNCTION public.ccmvr_guard_dossier_association_write();

-- ------------------------------------------------------------------------------
-- 6. SUPPRESSION DES ANCIENNES POLITIQUES PERMISSIVES & RÉVOCATION ANON
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename NOT LIKE 'demandesub2027_%'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. POLITIQUES RLS STRICTES PAR TABLE (TO authenticated UNIQUEMENT)
-- ------------------------------------------------------------------------------

-- 7.1 poles
ALTER TABLE public.poles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Poles_select_auth" ON public.poles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Poles_admin_write" ON public.poles FOR ALL TO authenticated USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

-- 7.2 profiles (aucune auto-élévation de rôle possible)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Profiles_select_own_or_admin" ON public.profiles FOR SELECT TO authenticated
    USING (id = auth.uid() OR public.ccmvr_is_admin());
CREATE POLICY "Profiles_insert_self_asso" ON public.profiles FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid() AND role = 'association' AND pole_code IS NULL);
CREATE POLICY "Profiles_update_self_asso" ON public.profiles FOR UPDATE TO authenticated
    USING (id = auth.uid() AND (public.ccmvr_is_admin() OR public.ccmvr_user_role() = 'association'))
    WITH CHECK (
        id = auth.uid()
        AND (
            public.ccmvr_is_admin()
            OR (
                role = 'association'
                AND pole_code IS NULL
                AND (public.ccmvr_user_structure_id() IS NULL OR structure_id = public.ccmvr_user_structure_id())
            )
        )
    );
CREATE POLICY "Profiles_admin_all" ON public.profiles FOR ALL TO authenticated
    USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

-- 7.3 structures
ALTER TABLE public.structures ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Structures_select_staff_or_own" ON public.structures FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_staff()
        OR public.ccmvr_user_role() = 'agent_technique'
        OR id = public.ccmvr_user_structure_id()
    );
CREATE POLICY "Structures_insert_auth_asso" ON public.structures FOR INSERT TO authenticated
    WITH CHECK (public.ccmvr_is_admin() OR public.ccmvr_user_role() IN ('pole_metier', 'association') OR public.ccmvr_user_role() IS NULL);
CREATE POLICY "Structures_update_own_or_admin" ON public.structures FOR UPDATE TO authenticated
    USING (public.ccmvr_is_admin() OR id = public.ccmvr_user_structure_id())
    WITH CHECK (public.ccmvr_is_admin() OR id = public.ccmvr_user_structure_id());
CREATE POLICY "Structures_delete_admin" ON public.structures FOR DELETE TO authenticated
    USING (public.ccmvr_is_admin());

-- 7.4 criteres_metiers
ALTER TABLE public.criteres_metiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Criteres_select_auth" ON public.criteres_metiers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Criteres_write_admin_or_pole" ON public.criteres_metiers FOR ALL TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
    );

-- 7.5 dossiers_subventions (cloisonnement strict par Pôle ; associations lisent via v_dossiers_association)
ALTER TABLE public.dossiers_subventions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Dossiers_select_admin_or_own_pole" ON public.dossiers_subventions FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier'
            AND statut_workflow <> 'BROUILLON'
            AND EXISTS (SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()))
    );
CREATE POLICY "Dossiers_insert_asso_or_staff" ON public.dossiers_subventions FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (public.ccmvr_user_role() = 'association' AND structure_id = public.ccmvr_user_structure_id())
    );
CREATE POLICY "Dossiers_update_admin_pole_or_asso_draft" ON public.dossiers_subventions FOR UPDATE TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier'
            AND statut_workflow <> 'BROUILLON'
            AND EXISTS (SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()))
        OR (public.ccmvr_user_role() = 'association'
            AND structure_id = public.ccmvr_user_structure_id()
            AND statut_workflow IN ('BROUILLON', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS'))
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (public.ccmvr_user_role() = 'association' AND structure_id = public.ccmvr_user_structure_id())
    );
CREATE POLICY "Dossiers_delete_admin" ON public.dossiers_subventions FOR DELETE TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'association' AND structure_id = public.ccmvr_user_structure_id() AND statut_workflow = 'BROUILLON')
    );

-- 7.6 valeurs_criteres
ALTER TABLE public.valeurs_criteres ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Valeurs_select_scoped" ON public.valeurs_criteres FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            LEFT JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id AND (
                d.structure_id = public.ccmvr_user_structure_id()
                OR (public.ccmvr_user_role() = 'pole_metier' AND p.code = public.ccmvr_user_pole_code() AND d.statut_workflow <> 'BROUILLON')
            )
        )
    );
CREATE POLICY "Valeurs_write_scoped" ON public.valeurs_criteres FOR ALL TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            LEFT JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id AND (
                d.structure_id = public.ccmvr_user_structure_id()
                OR (public.ccmvr_user_role() = 'pole_metier' AND p.code = public.ccmvr_user_pole_code())
            )
        )
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            LEFT JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id AND (
                d.structure_id = public.ccmvr_user_structure_id()
                OR (public.ccmvr_user_role() = 'pole_metier' AND p.code = public.ccmvr_user_pole_code())
            )
        )
    );

-- 7.7 budgets_exercices
ALTER TABLE public.budgets_exercices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Budgets_select_scoped" ON public.budgets_exercices FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            LEFT JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id AND (
                d.structure_id = public.ccmvr_user_structure_id()
                OR (public.ccmvr_user_role() = 'pole_metier' AND p.code = public.ccmvr_user_pole_code() AND d.statut_workflow <> 'BROUILLON')
            )
        )
    );
CREATE POLICY "Budgets_write_scoped" ON public.budgets_exercices FOR ALL TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            LEFT JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id AND (
                d.structure_id = public.ccmvr_user_structure_id()
                OR (public.ccmvr_user_role() = 'pole_metier' AND p.code = public.ccmvr_user_pole_code())
            )
        )
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            LEFT JOIN public.poles p ON p.id = d.pole_id
            WHERE d.id = dossier_id AND (
                d.structure_id = public.ccmvr_user_structure_id()
                OR (public.ccmvr_user_role() = 'pole_metier' AND p.code = public.ccmvr_user_pole_code())
            )
        )
    );

-- 7.8 types_prestations_nature & tarifs_millesimes
ALTER TABLE public.types_prestations_nature ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Types_nature_select_auth" ON public.types_prestations_nature FOR SELECT TO authenticated USING (true);
CREATE POLICY "Types_nature_write_tech_admin" ON public.types_prestations_nature FOR ALL TO authenticated
    USING (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_accueil'))
    WITH CHECK (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_accueil'));

ALTER TABLE public.tarifs_millesimes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Tarifs_select_auth" ON public.tarifs_millesimes FOR SELECT TO authenticated USING (true);
CREATE POLICY "Tarifs_write_tech_admin" ON public.tarifs_millesimes FOR ALL TO authenticated
    USING (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_accueil'))
    WITH CHECK (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_accueil'));

-- 7.9 prestations_nature_consommees
ALTER TABLE public.prestations_nature_consommees ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Prestations_select_scoped" ON public.prestations_nature_consommees FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_staff()
        OR structure_id = public.ccmvr_user_structure_id()
    );
CREATE POLICY "Prestations_write_regie_admin" ON public.prestations_nature_consommees FOR ALL TO authenticated
    USING (public.ccmvr_user_role() IN ('admin', 'pole_accueil', 'pole_batiments', 'service_technique', 'pole_metier'))
    WITH CHECK (public.ccmvr_user_role() IN ('admin', 'pole_accueil', 'pole_batiments', 'service_technique', 'pole_metier'));
CREATE POLICY "Prestations_insert_asso_minibus" ON public.prestations_nature_consommees FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_user_role() = 'association'
        AND structure_id = public.ccmvr_user_structure_id()
        AND statut = 'DEMANDE_RESERVATION'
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
CREATE POLICY "Prestations_update_asso_edl" ON public.prestations_nature_consommees FOR UPDATE TO authenticated
    USING (
        public.ccmvr_user_role() = 'association'
        AND structure_id = public.ccmvr_user_structure_id()
        AND statut IN ('DEMANDE_RESERVATION', 'RESERVE', 'CONFIRME')
    )
    WITH CHECK (
        public.ccmvr_user_role() = 'association'
        AND structure_id = public.ccmvr_user_structure_id()
        AND statut IN ('DEMANDE_RESERVATION', 'RESERVE', 'CONFIRME', 'VALIDE')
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

DROP TRIGGER IF EXISTS trg_guard_prestation_asso_update ON public.prestations_nature_consommees;
CREATE TRIGGER trg_guard_prestation_asso_update
    BEFORE UPDATE ON public.prestations_nature_consommees
    FOR EACH ROW EXECUTE FUNCTION public.ccmvr_guard_prestation_asso_update();

-- Colonnes structurantes pour persistance des avenants (seuil 23 000 € multi-postes)
ALTER TABLE public.conventions
    ADD COLUMN IF NOT EXISTS parent_convention_id UUID REFERENCES public.conventions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS montant_delta NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS montant_nouveau NUMERIC(12,2);

-- 7.10 conventions (cloisonnement par Pôle ; associations ne voient que les conventions transmises/signées de leur structure)
ALTER TABLE public.conventions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Conventions_select_scoped" ON public.conventions FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR (public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
            AND type_convention IN ('MINIBUS', 'CONV_MINIBUS', 'LOCAUX', 'CONV_LOCAUX', 'PERSONNEL', 'CONV_PERSONNEL', 'MATERIEL'))
        OR (public.ccmvr_user_role() = 'association' AND structure_id = public.ccmvr_user_structure_id())
    );
CREATE POLICY "Conventions_write_staff" ON public.conventions FOR INSERT TO authenticated
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
    );
CREATE POLICY "Conventions_update_scoped" ON public.conventions FOR UPDATE TO authenticated
    USING (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
        OR (public.ccmvr_user_role() = 'association' AND structure_id = public.ccmvr_user_structure_id())
    )
    WITH CHECK (
        public.ccmvr_is_admin()
        OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
            SELECT 1 FROM public.poles p WHERE p.id = pole_id AND p.code = public.ccmvr_user_pole_code()
        ))
        OR public.ccmvr_user_role() IN ('pole_accueil', 'pole_batiments', 'service_technique')
        OR (public.ccmvr_user_role() = 'association' AND structure_id = public.ccmvr_user_structure_id())
    );
CREATE POLICY "Conventions_delete_admin" ON public.conventions FOR DELETE TO authenticated
    USING (public.ccmvr_is_admin());

-- 7.11 conventions_socles
ALTER TABLE public.conventions_socles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Socles_select_auth" ON public.conventions_socles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Socles_write_admin" ON public.conventions_socles FOR ALL TO authenticated
    USING (public.ccmvr_is_admin()) WITH CHECK (public.ccmvr_is_admin());

-- 7.12 agents_techniques (AUCUN accès association ni anon)
ALTER TABLE public.agents_techniques ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Agents_tech_select_internal" ON public.agents_techniques FOR SELECT TO authenticated
    USING (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'agent_technique');
CREATE POLICY "Agents_tech_write_managers" ON public.agents_techniques FOR ALL TO authenticated
    USING (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments'))
    WITH CHECK (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments'));

-- 7.13 equipements_sites
ALTER TABLE public.equipements_sites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Equipements_select_internal" ON public.equipements_sites FOR SELECT TO authenticated
    USING (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'agent_technique');
CREATE POLICY "Equipements_write_internal" ON public.equipements_sites FOR ALL TO authenticated
    USING (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_metier'))
    WITH CHECK (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_metier'));

-- 7.14 interventions_techniques
ALTER TABLE public.interventions_techniques ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Interventions_select_scoped" ON public.interventions_techniques FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_staff()
        OR public.ccmvr_user_role() = 'agent_technique'
        OR (public.ccmvr_user_role() = 'association' AND statut = 'REALISE' AND structure_id = public.ccmvr_user_structure_id())
    );
CREATE POLICY "Interventions_insert_internal" ON public.interventions_techniques FOR INSERT TO authenticated
    WITH CHECK (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'agent_technique');
CREATE POLICY "Interventions_update_internal" ON public.interventions_techniques FOR UPDATE TO authenticated
    USING (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'agent_technique')
    WITH CHECK (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'agent_technique');
CREATE POLICY "Interventions_delete_managers" ON public.interventions_techniques FOR DELETE TO authenticated
    USING (public.ccmvr_user_role() IN ('admin', 'service_technique', 'pole_batiments', 'pole_metier'));

-- ------------------------------------------------------------------------------
-- 8. BUCKET STORAGE PRIVÉ (RELAIS ÉPHÉMÈRE VERS SERVEUR LOCAL)
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('justificatifs-subventions', 'justificatifs-subventions', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth" ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_staff()
            OR public.ccmvr_user_role() = 'elu'
            OR EXISTS (
                SELECT 1 FROM public.dossiers_subventions d
                WHERE d.id::text = split_part(name, '/', 1)
                  AND d.structure_id = public.ccmvr_user_structure_id()
            )
        )
    );

DROP POLICY IF EXISTS "Justificatifs_insert_auth" ON storage.objects;
CREATE POLICY "Justificatifs_insert_auth" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'justificatifs-subventions'
        AND (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'association')
    );

DROP POLICY IF EXISTS "Justificatifs_update_auth" ON storage.objects;
CREATE POLICY "Justificatifs_update_auth" ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (public.ccmvr_is_staff() OR public.ccmvr_user_role() = 'association')
    );

DROP POLICY IF EXISTS "Justificatifs_delete_sync_relais" ON storage.objects;
CREATE POLICY "Justificatifs_delete_sync_relais" ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_admin()
            OR (public.ccmvr_user_role() = 'pole_metier' AND EXISTS (
                SELECT 1 FROM public.dossiers_subventions d
                JOIN public.poles p ON p.id = d.pole_id
                WHERE d.id::text = split_part(name, '/', 1)
                  AND p.code = public.ccmvr_user_pole_code()
            ))
        )
    );
