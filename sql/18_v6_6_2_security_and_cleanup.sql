-- ==============================================================================
-- MIGRATION 18 (v6.6.2) : Sécurisation RPC internes Enfance 2027
-- Révoque l'exécution directe par PUBLIC / anon / authenticated sur les helpers
-- internes SECURITY DEFINER recréés en v6.5.0 (appelés uniquement par les
-- wrappers *_auth / staff ou en service_role).
-- ==============================================================================

REVOKE EXECUTE ON FUNCTION public.demandesub2027_save_dossier_internal(uuid, jsonb, timestamp with time zone) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.demandesub2027_sync_to_portail_dossier(uuid, text) FROM PUBLIC, anon, authenticated;
