-- ==============================================================================
-- MIGRATION v6.5.0 : RETOURS TERRAIN PRE-LANCEMENT PUBLIC
-- 1. Colonnes details_2025 (services) & autres_70_73_saisi / autres_74_saisi (recettes)
-- 2. Fix numeric field overflow (v_jours_treso) dans demandesub2027_sync_to_portail_dossier
-- 3. Mise à jour demandesub2027_save_dossier_internal (details_2025 + autres saisies)
-- 4. Migration historique details_2026 -> details_2025
-- ==============================================================================

ALTER TABLE public.demandesub2027_services
    ADD COLUMN IF NOT EXISTS details_2025 JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.demandesub2027_recettes
    ADD COLUMN IF NOT EXISTS autres_70_73_saisi NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS autres_74_saisi NUMERIC(12,2);

-- 2. Fix numeric field overflow dans demandesub2027_sync_to_portail_dossier
CREATE OR REPLACE FUNCTION public.demandesub2027_sync_to_portail_dossier(
    p_enfance_dossier_id uuid,
    p_force_statut text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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
  v_jours_treso numeric(14,2) := 0;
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
    coalesce(v_rec.r70_familles,0) + coalesce(v_rec.r70_73_ps_caf,0) + coalesce(v_rec.r70_73_ctg_caf,0) + coalesce(v_rec.r70_73_autres_caf,0) + coalesce(v_rec.r70_75_cotisations,0) + coalesce(v_rec.autres_70_73_saisi,0)
  );
  v_tot_74 := coalesce(
    v_rec.total_74,
    coalesce(v_rec.r74_ccmvr,0) + coalesce(v_rec.r74_ajc,0) + coalesce(v_rec.autres_74_saisi,0)
  );
  v_tot_prod := v_tot_70_73 + v_tot_74 + coalesce(v_rec.r76_financiers,0) + coalesce(v_rec.r77_exceptionnels,0) +
    coalesce(v_rec.r78_reprises,0) + coalesce(v_rec.r79_transferts,0) + coalesce(v_rec.r75_autres,0);

  v_treso := coalesce(v_bil.disponibilites, 0) + coalesce(v_bil.vmp, 0);
  v_base_treso := v_tot_chg - coalesce(v_chg.c68_dotations, 0);
  IF v_base_treso > 0 THEN
    v_treso_mois := LEAST(999.99, GREATEST(-999.99, round((v_treso / (v_base_treso / 12.0))::numeric, 2)));
    v_jours_treso := LEAST(999999.99, GREATEST(-999999.99, round((v_treso / v_base_treso * 365.0)::numeric, 2)));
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
$function$;

REVOKE ALL ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) TO authenticated;

-- 3. Mise à jour demandesub2027_save_dossier_internal (details_2025 + autres_70_73_saisi + autres_74_saisi)
CREATE OR REPLACE FUNCTION public.demandesub2027_save_dossier_internal(
    p_asso_id uuid,
    p_payload jsonb,
    p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_asso public.demandesub2027_associations%ROWTYPE;
  v_dossier public.demandesub2027_dossiers%ROWTYPE;
  v_asso_json jsonb := coalesce(p_payload->'association', '{}'::jsonb);
  v_dos_json jsonb := coalesce(p_payload->'dossier', '{}'::jsonb);
  v_parcours text;
  v_item jsonb;
  v_keys text[] := ARRAY[]::text[];
  v_service_id uuid;
  v_client_key text;
  v_annee integer;
  v_subv_total numeric(12,2);
  v_service_count integer;
  v_caller_email text := NULLIF(lower(coalesce(auth.jwt() ->> 'email', '')), '');
BEGIN
  IF public.ccmvr_user_role() = 'association' AND NOT public.ccmvr_asso_has_perm('edit_dossiers') THEN
    RAISE EXCEPTION 'Votre compte secondaire est en lecture seule et ne peut pas modifier le dossier Enfance-Jeunesse.';
  END IF;

  SELECT * INTO v_asso
  FROM public.demandesub2027_associations
  WHERE id = p_asso_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Association introuvable.';
  END IF;

  SELECT * INTO v_dossier
  FROM public.demandesub2027_dossiers
  WHERE association_id = v_asso.id
    AND annee_campagne = 2027
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun dossier 2027 trouvé pour cette association.';
  END IF;

  IF v_dossier.statut NOT IN ('non_commence', 'brouillon', 'a_corriger') THEN
    RAISE EXCEPTION 'Ce dossier est verrouillé (statut : %) et ne peut plus être modifié.', v_dossier.statut;
  END IF;

  -- Verrou optimiste anti-écrasement (tolérance 2 secondes)
  IF p_expected_updated_at IS NOT NULL
     AND v_dossier.updated_at > (p_expected_updated_at + interval '2 seconds') THEN
    RAISE EXCEPTION 'CONFLICT_UPDATED_AT: Ce dossier a été modifié entre-temps (%). Rechargez pour récupérer la dernière version.',
      coalesce(v_dossier.updated_by_email, 'un autre membre de l''association');
  END IF;

  -- 1) Mise à jour identité association
  IF p_payload ? 'association' THEN
    UPDATE public.demandesub2027_associations
    SET
      siret_siege = CASE
        WHEN v_asso_json ? 'siret_siege' THEN NULLIF(regexp_replace(coalesce(v_asso_json->>'siret_siege', ''), '\D', '', 'g'), '')
        ELSE siret_siege
      END,
      nom = CASE
        WHEN v_asso_json ? 'nom' AND length(trim(coalesce(v_asso_json->>'nom', ''))) > 0 THEN trim(v_asso_json->>'nom')
        ELSE nom
      END,
      commune = CASE
        WHEN v_asso_json ? 'commune' THEN NULLIF(trim(coalesce(v_asso_json->>'commune', '')), '')
        ELSE commune
      END,
      email_contact = CASE
        WHEN v_asso_json ? 'email_contact' THEN NULLIF(lower(trim(coalesce(v_asso_json->>'email_contact', ''))), '')
        ELSE email_contact
      END
    WHERE id = v_asso.id;
  END IF;

  -- 2) Mise à jour des champs du dossier
  v_parcours := coalesce(NULLIF(v_dos_json->>'parcours', ''), v_dossier.parcours);
  IF v_parcours NOT IN ('en_ligne', 'cerfa') THEN
    v_parcours := v_dossier.parcours;
  END IF;

  UPDATE public.demandesub2027_dossiers
  SET
    parcours = v_parcours,
    statut = CASE WHEN statut = 'non_commence' THEN 'brouillon' ELSE statut END,
    declarant_nom = CASE WHEN v_dos_json ? 'declarant_nom' THEN NULLIF(trim(coalesce(v_dos_json->>'declarant_nom', '')), '') ELSE declarant_nom END,
    nb_min_ca_statuts = CASE WHEN v_dos_json ? 'nb_min_ca_statuts' THEN NULLIF(v_dos_json->>'nb_min_ca_statuts', '')::integer ELSE nb_min_ca_statuts END,
    nb_adherents = CASE WHEN v_dos_json ? 'nb_adherents' THEN NULLIF(v_dos_json->>'nb_adherents', '')::integer ELSE nb_adherents END,
    membres_ca = CASE WHEN v_dos_json ? 'membres_ca' THEN coalesce(v_dos_json->'membres_ca', '[]'::jsonb) ELSE membres_ca END,
    membres_bureau = CASE WHEN v_dos_json ? 'membres_bureau' THEN coalesce(v_dos_json->'membres_bureau', '[]'::jsonb) ELSE membres_bureau END,
    subv_ccmvr_histo = CASE WHEN v_dos_json ? 'subv_ccmvr_histo' THEN coalesce(v_dos_json->'subv_ccmvr_histo', '{}'::jsonb) ELSE subv_ccmvr_histo END,
    subvention_demandee_total = CASE WHEN v_dos_json ? 'subvention_demandee_total' THEN coalesce(NULLIF(v_dos_json->>'subvention_demandee_total', '')::numeric(12,2), 0) ELSE subvention_demandee_total END,
    motivation_globale = CASE WHEN v_dos_json ? 'motivation_globale' THEN v_dos_json->>'motivation_globale' ELSE motivation_globale END,
    projet_asso_2026 = CASE WHEN v_dos_json ? 'projet_asso_2026' THEN v_dos_json->>'projet_asso_2026' ELSE projet_asso_2026 END,
    projet_asso_2027 = CASE WHEN v_dos_json ? 'projet_asso_2027' THEN v_dos_json->>'projet_asso_2027' ELSE projet_asso_2027 END,
    rh_globales = CASE WHEN v_dos_json ? 'rh_globales' THEN coalesce(v_dos_json->'rh_globales', '{}'::jsonb) ELSE rh_globales END,
    commentaire_charges = CASE WHEN v_dos_json ? 'commentaire_charges' THEN v_dos_json->>'commentaire_charges' ELSE commentaire_charges END,
    commentaire_recettes = CASE WHEN v_dos_json ? 'commentaire_recettes' THEN v_dos_json->>'commentaire_recettes' ELSE commentaire_recettes END,
    no_cr_n1 = CASE WHEN v_dos_json ? 'no_cr_n1' THEN coalesce((v_dos_json->>'no_cr_n1')::boolean, false) ELSE no_cr_n1 END,
    no_bilan_n1 = CASE WHEN v_dos_json ? 'no_bilan_n1' THEN coalesce((v_dos_json->>'no_bilan_n1')::boolean, false) ELSE no_bilan_n1 END,
    declaration = CASE WHEN v_dos_json ? 'declaration' THEN coalesce(v_dos_json->'declaration', '{}'::jsonb) ELSE declaration END,
    updated_by_email = coalesce(v_caller_email, updated_by_email, 'association')
  WHERE id = v_dossier.id;

  -- 3) Synchronisation des services
  IF p_payload ? 'services' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'services', '[]'::jsonb))
    LOOP
      v_client_key := NULLIF(trim(coalesce(v_item->>'client_key', '')), '');
      IF v_client_key IS NULL THEN
        RAISE EXCEPTION 'Chaque service doit posséder un identifiant client_key.';
      END IF;
      v_keys := array_append(v_keys, v_client_key);

      INSERT INTO public.demandesub2027_services (
        dossier_id, client_key, ordre, type_service, libelle, sous_options,
        subvention_demandee, motivation, details_2025, details_2026, details_2027,
        mode_ventilation, pourcentage_cle
      )
      VALUES (
        v_dossier.id,
        v_client_key,
        coalesce(NULLIF(v_item->>'ordre', '')::integer, 0),
        v_item->>'type_service',
        coalesce(NULLIF(trim(coalesce(v_item->>'libelle', '')), ''), v_item->>'type_service'),
        coalesce(v_item->'sous_options', '{}'::jsonb),
        coalesce(NULLIF(v_item->>'subvention_demandee', '')::numeric(12,2), 0),
        v_item->>'motivation',
        coalesce(v_item->'details_2025', '{}'::jsonb),
        coalesce(v_item->'details_2026', '{}'::jsonb),
        coalesce(v_item->'details_2027', '{}'::jsonb),
        coalesce(NULLIF(v_item->>'mode_ventilation', ''), 'analytique_reel'),
        NULLIF(v_item->>'pourcentage_cle', '')::numeric(5,2)
      )
      ON CONFLICT (dossier_id, client_key) DO UPDATE SET
        ordre = EXCLUDED.ordre,
        type_service = EXCLUDED.type_service,
        libelle = EXCLUDED.libelle,
        sous_options = EXCLUDED.sous_options,
        subvention_demandee = EXCLUDED.subvention_demandee,
        motivation = EXCLUDED.motivation,
        details_2025 = CASE WHEN v_item ? 'details_2025' THEN coalesce(v_item->'details_2025', '{}'::jsonb) ELSE public.demandesub2027_services.details_2025 END,
        details_2026 = EXCLUDED.details_2026,
        details_2027 = EXCLUDED.details_2027,
        mode_ventilation = EXCLUDED.mode_ventilation,
        pourcentage_cle = EXCLUDED.pourcentage_cle;
    END LOOP;

    DELETE FROM public.demandesub2027_services
    WHERE dossier_id = v_dossier.id
      AND NOT (client_key = ANY(v_keys));

    SELECT count(*), coalesce(sum(subvention_demandee), 0)
    INTO v_service_count, v_subv_total
    FROM public.demandesub2027_services
    WHERE dossier_id = v_dossier.id;

    IF v_service_count > 0 THEN
      UPDATE public.demandesub2027_dossiers
      SET subvention_demandee_total = v_subv_total
      WHERE id = v_dossier.id;
    END IF;
  END IF;

  -- 4) Synchronisation des Charges
  IF p_payload ? 'charges' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'charges', '[]'::jsonb))
    LOOP
      v_annee := (v_item->>'annee')::integer;
      v_client_key := NULLIF(trim(coalesce(v_item->>'service_client_key', '')), '');
      v_service_id := NULL;

      IF v_client_key IS NOT NULL THEN
        SELECT id INTO v_service_id
        FROM public.demandesub2027_services
        WHERE dossier_id = v_dossier.id AND client_key = v_client_key;

        IF v_service_id IS NULL THEN
          CONTINUE;
        END IF;
      END IF;

      IF v_service_id IS NULL THEN
        INSERT INTO public.demandesub2027_charges (
          dossier_id, service_id, annee,
          total_60_61_62, c60212_fournitures, c60214_alimentation, c60635_petit_equip,
          c611_prestations, c6132_loyer, c6135_loc_materiel, c6156_maintenance,
          c621_personnel_ext, c622_honoraires, c624_transport, autres_60_61_62_saisi,
          c63_impots, c64_personnel, c65_autres_gestion, c66_financieres,
          c67_exceptionnelles, c68_dotations, autres_charges_service, heures_benevolat
        )
        VALUES (
          v_dossier.id, NULL, v_annee,
          NULLIF(v_item->>'total_60_61_62', '')::numeric(12,2),
          NULLIF(v_item->>'c60212_fournitures', '')::numeric(12,2),
          NULLIF(v_item->>'c60214_alimentation', '')::numeric(12,2),
          NULLIF(v_item->>'c60635_petit_equip', '')::numeric(12,2),
          NULLIF(v_item->>'c611_prestations', '')::numeric(12,2),
          NULLIF(v_item->>'c6132_loyer', '')::numeric(12,2),
          NULLIF(v_item->>'c6135_loc_materiel', '')::numeric(12,2),
          NULLIF(v_item->>'c6156_maintenance', '')::numeric(12,2),
          NULLIF(v_item->>'c621_personnel_ext', '')::numeric(12,2),
          NULLIF(v_item->>'c622_honoraires', '')::numeric(12,2),
          NULLIF(v_item->>'c624_transport', '')::numeric(12,2),
          NULLIF(v_item->>'autres_60_61_62_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'c63_impots', '')::numeric(12,2),
          NULLIF(v_item->>'c64_personnel', '')::numeric(12,2),
          NULLIF(v_item->>'c65_autres_gestion', '')::numeric(12,2),
          NULLIF(v_item->>'c66_financieres', '')::numeric(12,2),
          NULLIF(v_item->>'c67_exceptionnelles', '')::numeric(12,2),
          NULLIF(v_item->>'c68_dotations', '')::numeric(12,2),
          NULLIF(v_item->>'autres_charges_service', '')::numeric(12,2),
          NULLIF(v_item->>'heures_benevolat', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, annee) WHERE service_id IS NULL DO UPDATE SET
          total_60_61_62 = EXCLUDED.total_60_61_62,
          c60212_fournitures = EXCLUDED.c60212_fournitures,
          c60214_alimentation = EXCLUDED.c60214_alimentation,
          c60635_petit_equip = EXCLUDED.c60635_petit_equip,
          c611_prestations = EXCLUDED.c611_prestations,
          c6132_loyer = EXCLUDED.c6132_loyer,
          c6135_loc_materiel = EXCLUDED.c6135_loc_materiel,
          c6156_maintenance = EXCLUDED.c6156_maintenance,
          c621_personnel_ext = EXCLUDED.c621_personnel_ext,
          c622_honoraires = EXCLUDED.c622_honoraires,
          c624_transport = EXCLUDED.c624_transport,
          autres_60_61_62_saisi = EXCLUDED.autres_60_61_62_saisi,
          c63_impots = EXCLUDED.c63_impots,
          c64_personnel = EXCLUDED.c64_personnel,
          c65_autres_gestion = EXCLUDED.c65_autres_gestion,
          c66_financieres = EXCLUDED.c66_financieres,
          c67_exceptionnelles = EXCLUDED.c67_exceptionnelles,
          c68_dotations = EXCLUDED.c68_dotations,
          autres_charges_service = EXCLUDED.autres_charges_service,
          heures_benevolat = EXCLUDED.heures_benevolat;
      ELSE
        INSERT INTO public.demandesub2027_charges (
          dossier_id, service_id, annee,
          total_60_61_62, c60212_fournitures, c60214_alimentation, c60635_petit_equip,
          c611_prestations, c6132_loyer, c6135_loc_materiel, c6156_maintenance,
          c621_personnel_ext, c622_honoraires, c624_transport, autres_60_61_62_saisi,
          c63_impots, c64_personnel, c65_autres_gestion, c66_financieres,
          c67_exceptionnelles, c68_dotations, autres_charges_service, heures_benevolat
        )
        VALUES (
          v_dossier.id, v_service_id, v_annee,
          NULLIF(v_item->>'total_60_61_62', '')::numeric(12,2),
          NULLIF(v_item->>'c60212_fournitures', '')::numeric(12,2),
          NULLIF(v_item->>'c60214_alimentation', '')::numeric(12,2),
          NULLIF(v_item->>'c60635_petit_equip', '')::numeric(12,2),
          NULLIF(v_item->>'c611_prestations', '')::numeric(12,2),
          NULLIF(v_item->>'c6132_loyer', '')::numeric(12,2),
          NULLIF(v_item->>'c6135_loc_materiel', '')::numeric(12,2),
          NULLIF(v_item->>'c6156_maintenance', '')::numeric(12,2),
          NULLIF(v_item->>'c621_personnel_ext', '')::numeric(12,2),
          NULLIF(v_item->>'c622_honoraires', '')::numeric(12,2),
          NULLIF(v_item->>'c624_transport', '')::numeric(12,2),
          NULLIF(v_item->>'autres_60_61_62_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'c63_impots', '')::numeric(12,2),
          NULLIF(v_item->>'c64_personnel', '')::numeric(12,2),
          NULLIF(v_item->>'c65_autres_gestion', '')::numeric(12,2),
          NULLIF(v_item->>'c66_financieres', '')::numeric(12,2),
          NULLIF(v_item->>'c67_exceptionnelles', '')::numeric(12,2),
          NULLIF(v_item->>'c68_dotations', '')::numeric(12,2),
          NULLIF(v_item->>'autres_charges_service', '')::numeric(12,2),
          NULLIF(v_item->>'heures_benevolat', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, service_id, annee) WHERE service_id IS NOT NULL DO UPDATE SET
          total_60_61_62 = EXCLUDED.total_60_61_62,
          c60212_fournitures = EXCLUDED.c60212_fournitures,
          c60214_alimentation = EXCLUDED.c60214_alimentation,
          c60635_petit_equip = EXCLUDED.c60635_petit_equip,
          c611_prestations = EXCLUDED.c611_prestations,
          c6132_loyer = EXCLUDED.c6132_loyer,
          c6135_loc_materiel = EXCLUDED.c6135_loc_materiel,
          c6156_maintenance = EXCLUDED.c6156_maintenance,
          c621_personnel_ext = EXCLUDED.c621_personnel_ext,
          c622_honoraires = EXCLUDED.c622_honoraires,
          c624_transport = EXCLUDED.c624_transport,
          autres_60_61_62_saisi = EXCLUDED.autres_60_61_62_saisi,
          c63_impots = EXCLUDED.c63_impots,
          c64_personnel = EXCLUDED.c64_personnel,
          c65_autres_gestion = EXCLUDED.c65_autres_gestion,
          c66_financieres = EXCLUDED.c66_financieres,
          c67_exceptionnelles = EXCLUDED.c67_exceptionnelles,
          c68_dotations = EXCLUDED.c68_dotations,
          autres_charges_service = EXCLUDED.autres_charges_service,
          heures_benevolat = EXCLUDED.heures_benevolat;
      END IF;
    END LOOP;
  END IF;

  -- 5) Synchronisation des Recettes (avec r70_73_autres_caf + autres_70_73_saisi + autres_74_saisi)
  IF p_payload ? 'recettes' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'recettes', '[]'::jsonb))
    LOOP
      v_annee := (v_item->>'annee')::integer;
      v_client_key := NULLIF(trim(coalesce(v_item->>'service_client_key', '')), '');
      v_service_id := NULL;

      IF v_client_key IS NOT NULL THEN
        SELECT id INTO v_service_id
        FROM public.demandesub2027_services
        WHERE dossier_id = v_dossier.id AND client_key = v_client_key;

        IF v_service_id IS NULL THEN
          CONTINUE;
        END IF;
      END IF;

      IF v_service_id IS NULL THEN
        INSERT INTO public.demandesub2027_recettes (
          dossier_id, service_id, annee,
          total_70_73, r70_familles, r70_73_ps_caf, r70_73_ctg_caf, r70_73_autres_caf, r70_75_cotisations, autres_70_73_saisi,
          total_74, r74_ccmvr, r74_ajc, autres_74_saisi, r76_financiers, r77_exceptionnels,
          r78_reprises, r79_transferts, r75_autres, autres_recettes_service
        )
        VALUES (
          v_dossier.id, NULL, v_annee,
          NULLIF(v_item->>'total_70_73', '')::numeric(12,2),
          NULLIF(v_item->>'r70_familles', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ps_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ctg_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_autres_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_75_cotisations', '')::numeric(12,2),
          NULLIF(v_item->>'autres_70_73_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'total_74', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ccmvr', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ajc', '')::numeric(12,2),
          NULLIF(v_item->>'autres_74_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'r76_financiers', '')::numeric(12,2),
          NULLIF(v_item->>'r77_exceptionnels', '')::numeric(12,2),
          NULLIF(v_item->>'r78_reprises', '')::numeric(12,2),
          NULLIF(v_item->>'r79_transferts', '')::numeric(12,2),
          NULLIF(v_item->>'r75_autres', '')::numeric(12,2),
          NULLIF(v_item->>'autres_recettes_service', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, annee) WHERE service_id IS NULL DO UPDATE SET
          total_70_73 = EXCLUDED.total_70_73,
          r70_familles = EXCLUDED.r70_familles,
          r70_73_ps_caf = EXCLUDED.r70_73_ps_caf,
          r70_73_ctg_caf = EXCLUDED.r70_73_ctg_caf,
          r70_73_autres_caf = EXCLUDED.r70_73_autres_caf,
          r70_75_cotisations = EXCLUDED.r70_75_cotisations,
          autres_70_73_saisi = EXCLUDED.autres_70_73_saisi,
          total_74 = EXCLUDED.total_74,
          r74_ccmvr = EXCLUDED.r74_ccmvr,
          r74_ajc = EXCLUDED.r74_ajc,
          autres_74_saisi = EXCLUDED.autres_74_saisi,
          r76_financiers = EXCLUDED.r76_financiers,
          r77_exceptionnels = EXCLUDED.r77_exceptionnels,
          r78_reprises = EXCLUDED.r78_reprises,
          r79_transferts = EXCLUDED.r79_transferts,
          r75_autres = EXCLUDED.r75_autres,
          autres_recettes_service = EXCLUDED.autres_recettes_service;
      ELSE
        INSERT INTO public.demandesub2027_recettes (
          dossier_id, service_id, annee,
          total_70_73, r70_familles, r70_73_ps_caf, r70_73_ctg_caf, r70_73_autres_caf, r70_75_cotisations, autres_70_73_saisi,
          total_74, r74_ccmvr, r74_ajc, autres_74_saisi, r76_financiers, r77_exceptionnels,
          r78_reprises, r79_transferts, r75_autres, autres_recettes_service
        )
        VALUES (
          v_dossier.id, v_service_id, v_annee,
          NULLIF(v_item->>'total_70_73', '')::numeric(12,2),
          NULLIF(v_item->>'r70_familles', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ps_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_ctg_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_73_autres_caf', '')::numeric(12,2),
          NULLIF(v_item->>'r70_75_cotisations', '')::numeric(12,2),
          NULLIF(v_item->>'autres_70_73_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'total_74', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ccmvr', '')::numeric(12,2),
          NULLIF(v_item->>'r74_ajc', '')::numeric(12,2),
          NULLIF(v_item->>'autres_74_saisi', '')::numeric(12,2),
          NULLIF(v_item->>'r76_financiers', '')::numeric(12,2),
          NULLIF(v_item->>'r77_exceptionnels', '')::numeric(12,2),
          NULLIF(v_item->>'r78_reprises', '')::numeric(12,2),
          NULLIF(v_item->>'r79_transferts', '')::numeric(12,2),
          NULLIF(v_item->>'r75_autres', '')::numeric(12,2),
          NULLIF(v_item->>'autres_recettes_service', '')::numeric(12,2)
        )
        ON CONFLICT (dossier_id, service_id, annee) WHERE service_id IS NOT NULL DO UPDATE SET
          total_70_73 = EXCLUDED.total_70_73,
          r70_familles = EXCLUDED.r70_familles,
          r70_73_ps_caf = EXCLUDED.r70_73_ps_caf,
          r70_73_ctg_caf = EXCLUDED.r70_73_ctg_caf,
          r70_73_autres_caf = EXCLUDED.r70_73_autres_caf,
          r70_75_cotisations = EXCLUDED.r70_75_cotisations,
          autres_70_73_saisi = EXCLUDED.autres_70_73_saisi,
          total_74 = EXCLUDED.total_74,
          r74_ccmvr = EXCLUDED.r74_ccmvr,
          r74_ajc = EXCLUDED.r74_ajc,
          autres_74_saisi = EXCLUDED.autres_74_saisi,
          r76_financiers = EXCLUDED.r76_financiers,
          r77_exceptionnels = EXCLUDED.r77_exceptionnels,
          r78_reprises = EXCLUDED.r78_reprises,
          r79_transferts = EXCLUDED.r79_transferts,
          r75_autres = EXCLUDED.r75_autres,
          autres_recettes_service = EXCLUDED.autres_recettes_service;
      END IF;
    END LOOP;
  END IF;

  -- 6) Synchronisation du Bilan comptable
  IF p_payload ? 'bilan' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'bilan', '[]'::jsonb))
    LOOP
      v_annee := (v_item->>'annee')::integer;
      INSERT INTO public.demandesub2027_bilan (
        dossier_id, annee,
        actif_immobilise, actif_circulant_total, creances_clients, disponibilites,
        stock, vmp, charges_constatees_avance, total_actif,
        fonds_propres_total, fonds_associatifs, reserves, report_a_nouveau,
        resultat_exercice, subventions_investissement, fonds_dedies, provisions,
        dettes_total, dettes_plus_1an, dettes_moins_1an,
        dettes_fournisseurs_fisc_soc, produits_constates_avance, total_passif
      )
      VALUES (
        v_dossier.id, v_annee,
        NULLIF(v_item->>'actif_immobilise', '')::numeric(12,2),
        NULLIF(v_item->>'actif_circulant_total', '')::numeric(12,2),
        NULLIF(v_item->>'creances_clients', '')::numeric(12,2),
        NULLIF(v_item->>'disponibilites', '')::numeric(12,2),
        NULLIF(v_item->>'stock', '')::numeric(12,2),
        NULLIF(v_item->>'vmp', '')::numeric(12,2),
        NULLIF(v_item->>'charges_constatees_avance', '')::numeric(12,2),
        NULLIF(v_item->>'total_actif', '')::numeric(12,2),
        NULLIF(v_item->>'fonds_propres_total', '')::numeric(12,2),
        NULLIF(v_item->>'fonds_associatifs', '')::numeric(12,2),
        NULLIF(v_item->>'reserves', '')::numeric(12,2),
        NULLIF(v_item->>'report_a_nouveau', '')::numeric(12,2),
        NULLIF(v_item->>'resultat_exercice', '')::numeric(12,2),
        NULLIF(v_item->>'subventions_investissement', '')::numeric(12,2),
        NULLIF(v_item->>'fonds_dedies', '')::numeric(12,2),
        NULLIF(v_item->>'provisions', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_total', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_plus_1an', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_moins_1an', '')::numeric(12,2),
        NULLIF(v_item->>'dettes_fournisseurs_fisc_soc', '')::numeric(12,2),
        NULLIF(v_item->>'produits_constates_avance', '')::numeric(12,2),
        NULLIF(v_item->>'total_passif', '')::numeric(12,2)
      )
      ON CONFLICT (dossier_id, annee) DO UPDATE SET
        actif_immobilise = EXCLUDED.actif_immobilise,
        actif_circulant_total = EXCLUDED.actif_circulant_total,
        creances_clients = EXCLUDED.creances_clients,
        disponibilites = EXCLUDED.disponibilites,
        stock = EXCLUDED.stock,
        vmp = EXCLUDED.vmp,
        charges_constatees_avance = EXCLUDED.charges_constatees_avance,
        total_actif = EXCLUDED.total_actif,
        fonds_propres_total = EXCLUDED.fonds_propres_total,
        fonds_associatifs = EXCLUDED.fonds_associatifs,
        reserves = EXCLUDED.reserves,
        report_a_nouveau = EXCLUDED.report_a_nouveau,
        resultat_exercice = EXCLUDED.resultat_exercice,
        subventions_investissement = EXCLUDED.subventions_investissement,
        fonds_dedies = EXCLUDED.fonds_dedies,
        provisions = EXCLUDED.provisions,
        dettes_total = EXCLUDED.dettes_total,
        dettes_plus_1an = EXCLUDED.dettes_plus_1an,
        dettes_moins_1an = EXCLUDED.dettes_moins_1an,
        dettes_fournisseurs_fisc_soc = EXCLUDED.dettes_fournisseurs_fisc_soc,
        produits_constates_avance = EXCLUDED.produits_constates_avance,
        total_passif = EXCLUDED.total_passif;
    END LOOP;
  END IF;

  -- 7) Journalisation des corrections sur 2024/2025
  IF p_payload ? 'historique_modifs_nouveaux' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'historique_modifs_nouveaux', '[]'::jsonb))
    LOOP
      INSERT INTO public.demandesub2027_historique_modifs (
        dossier_id, table_cible, annee, champ, service_libelle,
        ancienne_valeur, nouvelle_valeur, motif, auteur
      )
      VALUES (
        v_dossier.id,
        coalesce(v_item->>'table_cible', 'inconnu'),
        coalesce((v_item->>'annee')::integer, 2025),
        coalesce(v_item->>'champ', ''),
        v_item->>'service_libelle',
        v_item->>'ancienne_valeur',
        v_item->>'nouvelle_valeur',
        coalesce(NULLIF(trim(coalesce(v_item->>'motif', '')), ''), 'Correction signalée par l''association'),
        coalesce(v_caller_email, 'association')
      );
    END LOOP;
  END IF;

  RETURN public.demandesub2027_build_dossier_json(v_asso.id);
END;
$function$;

REVOKE ALL ON FUNCTION public.demandesub2027_save_dossier_internal(uuid, jsonb, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demandesub2027_save_dossier_internal(uuid, jsonb, timestamp with time zone) TO authenticated;

-- 4. Migration historique details_2026 -> details_2025
UPDATE public.demandesub2027_services s
SET details_2025 = s.details_2026
WHERE s.client_key <> 'extrascolaire_mxx5l2wl_noad'
  AND (s.details_2025 IS NULL OR s.details_2025 = '{}'::jsonb)
  AND s.details_2026 IS NOT NULL
  AND s.details_2026 <> '{}'::jsonb;

UPDATE public.demandesub2027_services s
SET details_2026 = '{}'::jsonb
FROM public.demandesub2027_dossiers d
WHERE s.dossier_id = d.id
  AND d.statut = 'non_commence'
  AND s.details_2025 IS NOT NULL
  AND s.details_2025 <> '{}'::jsonb;
