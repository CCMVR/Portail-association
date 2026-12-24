-- ==============================================================================
-- MIGRATION 17 — v6.6.1 : Index FK & Consolidation RLS Avances
-- ==============================================================================
-- 1. Ajoute l'index manquant sur demandes_avances(dossier_id)
-- 2. Remplace les policies FOR ALL sur avances_campagnes_config et demandes_avances
--    par des policies distinctes INSERT / UPDATE / DELETE afin d'éliminer les
--    doublons permissifs sur SELECT.
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_demandes_avances_dossier_id
ON public.demandes_avances(dossier_id);

-- ------------------------------------------------------------------------------
-- 1. public.avances_campagnes_config
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Avances_config_admin_write" ON public.avances_campagnes_config;
DROP POLICY IF EXISTS "Avances_config_admin_insert" ON public.avances_campagnes_config;
DROP POLICY IF EXISTS "Avances_config_admin_update" ON public.avances_campagnes_config;
DROP POLICY IF EXISTS "Avances_config_admin_delete" ON public.avances_campagnes_config;

CREATE POLICY "Avances_config_admin_insert"
ON public.avances_campagnes_config
FOR INSERT
TO authenticated
WITH CHECK (public.ccmvr_is_admin());

CREATE POLICY "Avances_config_admin_update"
ON public.avances_campagnes_config
FOR UPDATE
TO authenticated
USING (public.ccmvr_is_admin())
WITH CHECK (public.ccmvr_is_admin());

CREATE POLICY "Avances_config_admin_delete"
ON public.avances_campagnes_config
FOR DELETE
TO authenticated
USING (public.ccmvr_is_admin());

-- ------------------------------------------------------------------------------
-- 2. public.demandes_avances
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Demandes_avances_admin_write" ON public.demandes_avances;
DROP POLICY IF EXISTS "Demandes_avances_admin_insert" ON public.demandes_avances;
DROP POLICY IF EXISTS "Demandes_avances_admin_update" ON public.demandes_avances;
DROP POLICY IF EXISTS "Demandes_avances_admin_delete" ON public.demandes_avances;

CREATE POLICY "Demandes_avances_admin_insert"
ON public.demandes_avances
FOR INSERT
TO authenticated
WITH CHECK (public.ccmvr_is_admin());

CREATE POLICY "Demandes_avances_admin_update"
ON public.demandes_avances
FOR UPDATE
TO authenticated
USING (public.ccmvr_is_admin())
WITH CHECK (public.ccmvr_is_admin());

CREATE POLICY "Demandes_avances_admin_delete"
ON public.demandes_avances
FOR DELETE
TO authenticated
USING (public.ccmvr_is_admin());
