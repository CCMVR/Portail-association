# Règles Workspace — Portail CCMVR (v6.4.2)

Ce fichier est chargé automatiquement par l'agent IA sur tout ce dépôt.

## 1. Vérification Anti-Régression Obligatoire (Avant tout Patch / Push)
* Avant tout `git commit`, `git push` ou clôture d'une modification, exécuter systématiquement :
  1. `python scripts/verify_unification.py --browser` (audit statique + 23 tests unitaires/smoke dans V8 headless).
  2. `python -m py_compile scripts/verify_unification.py scripts/run_browser_checks.py scripts/import_2026_legacy.py scripts/import_unifie_enfance_2027.py scripts/import_sport_2026.py desktop/sync_engine.py desktop/ccmvr_desktop.py`
* Ne jamais pousser ni déclarer une tâche terminée si une erreur statique, un échec de test V8 ou une erreur runtime JS apparaît.
* Un hook Git `pre-push` (`.githooks/pre-push`) bloque également tout push non conforme.

## 2. Protection Absolue des Archives
* Ne **jamais** modifier, renommer, déplacer ou supprimer de fichier dans `ANNEXES/` ou `Archives/` (lecture seule stricte).

## 3. Cartographie & Cohérence Technique
* Toujours consulter `ARCHITECTURE_TECHNIQUE_ET_ETAT_DU_PROJET.md` (Section 2 — Prompt Map et contraintes PostgreSQL) avant d'éditer le code.
* Si un script `js/*.js` ou une migration `sql/*.sql` est ajouté ou renommé :
  * Synchroniser `index.html`, `sw.js` (et incrémenter `CACHE_NAME` / `CDN_CACHE_NAME` dans `sw.js`),
  * Mettre à jour `README.md`, `ARCHITECTURE_TECHNIQUE_ET_ETAT_DU_PROJET.md` et `cahier_des_charges.md`.
* Conserver la conformité juridique : seuils **23 000 €** CPO et **153 000 €** CAC (`Art. L. 612-4 C. com.`), références `L. 2313-1 & L. 5211-36 CGCT`, mention SES honnête (`Art. 1367 C. civ.`) sans allégation trompeuse.

## 4. Sécurité, Secrets & Déploiements Automatiques (Supabase MCP + GitHub)
* Ne jamais commiter ni exposer `scripts/.env`, `publipostage_*.csv`, `DOSSIER_PASSATION*.docx` ou toute clé `service_role`.
* **Autonomie totale Supabase & GitHub (sans manipulation manuelle utilisateur) :**
  * Avec le serveur **Supabase MCP** connecté sur le projet `fnudhgwtgqznstnmzdfp`, appliquer directement toute nouvelle migration SQL via `apply_migration` (et la versionner dans `sql/`), déployer directement les Edge Functions via `deploy_edge_function` et vérifier la santé/sécurité via `get_issues` / `execute_sql`.
  * Ne jamais demander à l'utilisateur de copier-coller du SQL ou du code d'Edge Function sauf si le MCP Supabase est indisponible. *(Seuls les `DROP TABLE` / purges destructives sur des données existantes demandent un accord explicite au préalable).*
  * Après exécution réussie de `python scripts/verify_unification.py --browser` et `py_compile`, exécuter directement `git commit` et `git push` (protégé par `.githooks/pre-push`).
