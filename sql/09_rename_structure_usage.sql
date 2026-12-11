-- ==============================================================================
-- MIGRATION v6.3.1 : Renommage du nom d'usage interne d'une structure par les instructeurs
-- ==============================================================================
-- Permet aux agents instructeurs (admin, pole_metier, pole_accueil, pole_batiments,
-- service_technique) de modifier uniquement `nom_dusage` sur `public.structures`
-- sans accorder de droit de modification sur les données officielles certifiées
-- (nom_officiel, siret, rna, iban).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.ccmvr_staff_rename_structure_usage(
    p_structure_id UUID,
    p_nom_dusage TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_clean TEXT;
    v_row RECORD;
BEGIN
    v_role := public.ccmvr_user_role();
    IF v_role NOT IN ('admin', 'pole_metier', 'pole_accueil', 'pole_batiments', 'service_technique') THEN
        RAISE EXCEPTION 'Accès refusé : seuls les services instructeurs et le Contrôle de Gestion peuvent renommer une structure.';
    END IF;

    v_clean := btrim(COALESCE(p_nom_dusage, ''));
    IF v_clean = '' THEN
        RAISE EXCEPTION 'Le nom d''usage ne peut pas être vide.';
    END IF;
    IF char_length(v_clean) > 180 THEN
        v_clean := left(v_clean, 180);
    END IF;

    UPDATE public.structures
    SET nom_dusage = v_clean
    WHERE id = p_structure_id
    RETURNING id, nom_dusage, nom_officiel INTO v_row;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Structure introuvable (%).', p_structure_id;
    END IF;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'nom_dusage', v_row.nom_dusage,
        'nom_officiel', v_row.nom_officiel
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ccmvr_staff_rename_structure_usage(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ccmvr_staff_rename_structure_usage(UUID, TEXT) TO authenticated;
