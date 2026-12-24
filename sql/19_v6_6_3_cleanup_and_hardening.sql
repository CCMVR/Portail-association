-- ==============================================================================
-- Migration v6.6.3 : Nettoyage reliquats Enfance 2027 & durcissement final
-- Projet Supabase : fnudhgwtgqznstnmzdfp (Portail CCMVR)
-- ==============================================================================

-- 1. Révocation de la dernière RPC autonome Enfance 2027 (inscription directe sans Auth)
REVOKE ALL ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demandesub2027_register_new_asso(text, text, text, text, text, text)
    TO service_role;

-- 2. Suppression de l'index obsolète sur les jetons autonomes Enfance 2027
DROP INDEX IF EXISTS public.demandesub2027_idx_asso_token;

-- 3. Note d'architecture sur les 6 vues SECURITY DEFINER :
-- Les vues public.v_structures_directory, public.v_structures_elu, public.v_dossiers_elu,
-- public.v_demandesub2027_associations_elu, public.v_demandesub2027_dossiers_elu et
-- public.v_dossiers_association restent intentionnellement en SECURITY DEFINER.
-- Elles servent de barrières de masquage de colonnes sensibles (iban, bic, notes_internes_*,
-- access_token, code_acces) pour les rôles association, elu et agent_technique qui n'ont
-- volontairement aucun SELECT direct sur les tables sous-jacentes.
