export const SUPABASE_URL = 'https://fnudhgwtgqznstnmzdfp.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZudWRoZ3d0Z3F6bnN0bm16ZGZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODY4NjUsImV4cCI6MjA5MjI2Mjg2NX0.0zP0yB9y-nE4iC0W3d1Q2w9j2zN_d4p4S5w2B7lP2oU';
export const STORAGE_BUCKET = 'justificatifs-subventions';

export const STATUT_LABELS = {
  non_commence: 'Non commencé',
  brouillon: 'Brouillon en cours',
  soumis: 'Transmis au Service Sport',
  incomplet: 'À compléter',
  valide: 'Validé',
};

export const DEFAULT_SPORT_BAREME = {
  pts_seniors_26_59: 0,
  pts_seniors_60_plus: 4,
  activer_seniors_60_plus: false,
  pts_adultes_18_25: 7,
  pts_jeunes_7_17: 6,
  pts_enfants_6_moins: 2,
  pts_sport_adapte: 12,
  pts_hors_competition: 3,

  taux_2a_initiateurs: 0.25,
  pts_2b_1_seance: 10,
  pts_2b_2_seances: 20,
  pts_2c_1_seance: 15,
  pts_2c_2_seances: 25,
  pts_2d_heure: 10,
  plafond_2d_heures: 25,
  euro_2e_heure_mois: 2,
  plafond_2e_heures_mois: 80,
  pts_2f_formation: 10,
  plafond_2f_formations: 2,

  pts_3a_standard: 20,
  pts_3a_adapte: 40,
  plafond_3a_activites: 2,
  taux_3b_handicap: 0.20,
  plafond_3b_euro: 1000,

  pts_4a_bronze: 20,
  pts_4a_argent: 30,
  pts_4a_or: 40,
  pts_4b_dep: 5,
  pts_4b_aura: 10,
  pts_4b_nat: 20,

  pts_5_forum: 20,
  pts_5_animation: 20,
  pts_5_alsh: 20,
  min_5_alsh: 2,
  plafond_interventions_alsh: null,
  pts_5_ecole: 20,
  min_5_ecole: 2,
  plafond_interventions_ecole: null,

  pts_6a_stage: 15,
  pts_6b_dep: 25,
  pts_6b_reg: 50,
  pts_6b_nat: 80,

  pts_7_mixite_bureau: 10,
  pts_7_mixite_encadrement: 10,
};

export const SPORT_DOC_TYPES = [
  { id: 'licences', label: 'Récapitulatif & justificatif fédéral des licences (Volet 1)', required: true },
  { id: 'diplomes_plannings', label: 'Diplômes et plannings hebdomadaires/mensuels des entraîneurs (Volet 2)', required: false },
  { id: 'factures_formation_handicap', label: 'Factures formations initiateurs/arbitres & matériel handicap (Volets 2a / 3b)', required: false },
  { id: 'convocations_stages', label: 'Convocations officielles sélections & attestations interventions/compétitions (Volets 4–6)', required: false },
  { id: 'courrier_demande', label: 'Courrier officiel de demande de subvention 2027', required: true },
  { id: 'pv_ag', label: 'Compte-rendu / PV de la dernière Assemblée Générale', required: true },
  { id: 'rapport_activite', label: 'Rapport d’activités 2026 & perspectives 2027', required: true },
  { id: 'bilan_cr', label: 'Bilan et Compte de Résultat du dernier exercice clos', required: true },
  { id: 'budget_prev', label: 'Budget Prévisionnel 2027', required: true },
];
