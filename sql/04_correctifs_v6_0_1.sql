-- ==============================================================================
-- MIGRATION CORRECTIVE IDEMPOTENTE v6.0.1 — SÉCURITÉ RLS, RPC, WORKFLOW & AVENANTS
-- Portail CCMVR — À exécuter dans Supabase SQL Editor après les scripts de base
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. VERROUILLAGE DES PROFILS (BLOQUE AUTO-BASCULE `elu` -> `association` & IDOR)
-- ------------------------------------------------------------------------------
UPDATE public.profiles
SET role = 'elu',
    pole_code = NULL,
    structure_id = NULL,
    nom_complet = COALESCE(nom_complet, 'Élus & Commission CCMVR'),
    updated_at = NOW()
WHERE lower(email) = 'elus@ccmvr.fr';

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
                AND (public.ccmvr_user_structure_id() IS NULL OR structure_id = public.ccmvr_user_structure_id())
            )
        )
    );

-- Durcissement anti-réaffectation de structure dans ccmvr_register_association_structure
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
-- 2. RÉVOCATION DES FONCTIONS INTERNES SECURITY DEFINER & GARDE `elu`
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.demandesub2027_gen_code_acces() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_resolve_auth_association(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_build_dossier_json(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_save_dossier_internal(uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_submit_dossier_internal(uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;

-- Garde elu sur les RPC d'écriture héritées par token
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
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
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
    v_siren, v_siret, v_nom, NULLIF(trim(coalesce(p_commune, '')), ''), v_email, true, false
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

CREATE OR REPLACE FUNCTION public.demandesub2027_save_dossier(
  p_token text,
  p_payload jsonb,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien ou jeton d''accès invalide.';
  END IF;

  RETURN public.demandesub2027_save_dossier_internal(v_asso.id, p_payload, p_expected_updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_submit_dossier(
  p_token text,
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
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lien ou jeton d''accès invalide.';
  END IF;

  RETURN public.demandesub2027_submit_dossier_internal(v_asso.id, p_payload, p_expected_updated_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.demandesub2027_register_document(
  p_token text,
  p_doc_type text,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_size_bytes bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
  v_doc public.demandesub2027_documents%ROWTYPE;
BEGIN
  IF public.ccmvr_is_elu() THEN
    RAISE EXCEPTION 'Compte Élu strictement en lecture seule.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE access_token = coalesce(p_token, '');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jeton d''accès invalide.';
  END IF;

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id AND annee_campagne = 2027;

  IF NOT FOUND OR v_dossier.statut NOT IN ('non_commence', 'brouillon', 'a_corriger') THEN
    RAISE EXCEPTION 'Dossier verrouillé : impossible d''ajouter un document.';
  END IF;

  IF p_doc_type NOT IN ('rib', 'cerfa', 'autre') THEN
    RAISE EXCEPTION 'Type de document invalide.';
  END IF;

  IF coalesce(p_storage_path, '') NOT LIKE (p_token || '/%') THEN
    RAISE EXCEPTION 'Chemin de stockage non autorisé.';
  END IF;

  IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > 3145728 THEN
    RAISE EXCEPTION 'Taille de fichier invalide (maximum 3 Mo).';
  END IF;

  INSERT INTO public.demandesub2027_documents (
    dossier_id, doc_type, storage_path, file_name, mime_type, size_bytes
  )
  VALUES (
    v_dossier.id, p_doc_type, p_storage_path, p_file_name, p_mime_type, p_size_bytes
  )
  RETURNING * INTO v_doc;

  RETURN jsonb_build_object(
    'id', v_doc.id,
    'doc_type', v_doc.doc_type,
    'file_name', v_doc.file_name,
    'mime_type', v_doc.mime_type,
    'size_bytes', v_doc.size_bytes,
    'uploaded_at', v_doc.uploaded_at
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. PRÉSERVATION VISA CDG & NOTES LORS DU REPORT ENFANCE + VALIDATION CER SQL
-- ------------------------------------------------------------------------------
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
  v_tot_chg numeric(12,2) := 0;
  v_tot_prod numeric(12,2) := 0;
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

  v_tot_chg := coalesce(
    v_chg.total_60_61_62,
    coalesce(v_chg.c60212_fournitures,0) + coalesce(v_chg.c60214_alimentation,0) + coalesce(v_chg.c60635_petit_equip,0) +
    coalesce(v_chg.c611_prestations,0) + coalesce(v_chg.c6132_loyer,0) + coalesce(v_chg.c6135_loc_materiel,0) +
    coalesce(v_chg.c6156_maintenance,0) + coalesce(v_chg.c621_personnel_ext,0) + coalesce(v_chg.c622_honoraires,0) +
    coalesce(v_chg.c624_transport,0) + coalesce(v_chg.autres_60_61_62_saisi,0)
  ) + coalesce(v_chg.c63_impots,0) + coalesce(v_chg.c64_personnel,0) + coalesce(v_chg.c65_autres_gestion,0) +
    coalesce(v_chg.c66_financieres,0) + coalesce(v_chg.c67_exceptionnelles,0) + coalesce(v_chg.c68_dotations,0);

  v_tot_prod := coalesce(
    v_rec.total_70_73,
    coalesce(v_rec.r70_familles,0) + coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + coalesce(v_rec.r70_75_cotisations,0)
  ) + coalesce(
    v_rec.total_74,
    coalesce(v_rec.r74_ccmvr,0) + coalesce(v_rec.r74_ajc,0)
  ) + coalesce(v_rec.r76_financiers,0) + coalesce(v_rec.r77_exceptionnels,0) +
    coalesce(v_rec.r78_reprises,0) + coalesce(v_rec.r79_transferts,0) + coalesce(v_rec.r75_autres,0);

  v_treso := coalesce(v_bil.disponibilites, 0) + coalesce(v_bil.vmp, 0);
  IF v_tot_chg > 0 THEN
    v_treso_mois := round((v_treso / (v_tot_chg / 12.0)), 2);
  END IF;
  IF v_tot_prod > 0 THEN
    v_dep_pub := LEAST(100, round(((coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + coalesce(v_rec.total_74, coalesce(v_rec.r74_ccmvr,0) + coalesce(v_rec.r74_ajc,0))) / v_tot_prod) * 100, 2));
    v_dep_ccmvr := LEAST(100, round((coalesce(v_dos.subvention_demandee_total, 0) / v_tot_prod) * 100, 2));
  END IF;
  v_caf := (v_tot_prod - v_tot_chg) + coalesce(v_chg.c68_dotations, 0);
  v_frng := coalesce(v_bil.fonds_propres_total, 0) + coalesce(v_bil.dettes_plus_1an, 0) - coalesce(v_bil.actif_immobilise, 0);

  INSERT INTO public.budgets_exercices (
    dossier_id, annee, type_formulaire, total_charges, total_produits, charges_personnel,
    subventions_publiques_total, subvention_ccmvr_demandee, cotisations, tresorerie_banque,
    fonds_propres_reserves, actif_circulant, dettes_court_terme, frng_calcule,
    tresorerie_mois_charges, taux_dependance_publique, taux_dependance_ccmvr, caf_calculee,
    alerte_tresorerie_surplus, alerte_continuite_fragile
  )
  VALUES (
    v_portail_id, 2027, CASE WHEN coalesce(v_dos.subvention_demandee_total, 0) >= 23000 THEN 'ANALYTIQUE' ELSE 'SIMPLIFIE' END,
    v_tot_chg, v_tot_prod, coalesce(v_chg.c64_personnel, 0),
    coalesce(v_rec.total_74, coalesce(v_rec.r74_ccmvr,0) + coalesce(v_rec.r74_ajc,0)),
    coalesce(v_dos.subvention_demandee_total, 0), coalesce(v_rec.r70_75_cotisations, 0), v_treso,
    coalesce(v_bil.fonds_propres_total, 0), coalesce(v_bil.actif_circulant_total, v_treso), coalesce(v_bil.dettes_moins_1an, 0),
    v_frng, v_treso_mois, v_dep_pub, v_dep_ccmvr, v_caf,
    (v_treso_mois > 6), (v_frng < 0 OR v_caf < 0)
  )
  ON CONFLICT (dossier_id) DO UPDATE SET
    type_formulaire = EXCLUDED.type_formulaire,
    total_charges = EXCLUDED.total_charges,
    total_produits = EXCLUDED.total_produits,
    charges_personnel = EXCLUDED.charges_personnel,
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
       OR coalesce(v_dossier.declaration->>'q4', '') NOT IN ('oui', 'non') THEN
      RAISE EXCEPTION 'Les engagements légaux obligatoires (obligations sociales/fiscales, Contrat d''Engagement Républicain et exactitude des informations) doivent être validés par « Oui ».';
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

-- Re-révoquer après REPLACE au cas où
REVOKE ALL ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demandesub2027_submit_dossier_internal(uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 4. STORAGE ENFANCE AUTONOME (?t=<token>) & LECTURE ÉLUS + CONFIDENTIEL ASSO
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS demandesub2027_storage_anon_insert ON storage.objects;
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

DROP POLICY IF EXISTS "Valeurs_select_elu" ON public.valeurs_criteres;
CREATE POLICY "Valeurs_select_elu" ON public.valeurs_criteres
    FOR SELECT TO authenticated
    USING (
        public.ccmvr_is_elu()
        AND EXISTS (
            SELECT 1 FROM public.dossiers_subventions d
            WHERE d.id = dossier_id AND d.statut_workflow <> 'BROUILLON'
        )
    );

DROP POLICY IF EXISTS "Justificatifs_select_auth" ON storage.objects;
CREATE POLICY "Justificatifs_select_auth" ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'justificatifs-subventions'
        AND (
            public.ccmvr_is_staff()
            OR public.ccmvr_is_elu()
            OR EXISTS (
                SELECT 1 FROM public.dossiers_subventions d
                WHERE d.id::text = split_part(name, '/', 1)
                  AND d.structure_id = public.ccmvr_user_structure_id()
            )
        )
    );

-- ------------------------------------------------------------------------------
-- 5. RLS MINIBUS ASSOCIATION & PERSISTANCE DES AVENANTS (SEUIL 23 000 €)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Prestations_insert_asso_minibus" ON public.prestations_nature_consommees;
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

DROP POLICY IF EXISTS "Prestations_update_asso_edl" ON public.prestations_nature_consommees;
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

ALTER TABLE public.conventions
    ADD COLUMN IF NOT EXISTS parent_convention_id UUID REFERENCES public.conventions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS montant_delta NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS montant_nouveau NUMERIC(12,2);
