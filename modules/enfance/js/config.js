// Configuration publique du Module Enfance-Jeunesse & Solidarités 2027 — Portail Unifié CCMVR
// IMPORTANT : ne jamais placer de clé secrète (service_role / sb_secret_...) dans ce fichier public.

export const SUPABASE_URL = 'https://fnudhgwtgqznstnmzdfp.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZudWRoZ3d0Z3F6bnN0bm16ZGZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODY4NjUsImV4cCI6MjA5MjI2Mjg2NX0.KfZ0U0sM62bEoCLZVgETorMuHrlODXVjIyXg_ro1nAY';

export const ADMIN_EMAIL = 'controle@ccmvr.fr';
export const PORTAL_EMBEDDED_ROLES = ['admin', 'pole_metier', 'elu', 'association'];
export const SUPPORT_EMAIL = 'mjacquiot@marchesduvelayrochebaron.fr';
export const STORAGE_BUCKET = 'demandesub2027_docs';
export const MAX_FILE_BYTES = 3 * 1024 * 1024; // 3 Mo
export const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

export const CAMPAGNE_ANNEE = 2027;
export const BENEVOLAT_TAUX_HORAIRE = 20;

export const STATUT_LABELS = {
  non_commence: 'Non commencé',
  brouillon: 'Brouillon en cours',
  soumis: 'Transmis (soumis)',
  a_corriger: 'À corriger',
  valide: 'Validé CCMVR',
};

export const SERVICE_TYPES = [
  {
    type: 'creche',
    titre: 'Crèche / Micro-crèche (Accueil 0–6 ans)',
    description: 'Établissement d’accueil du jeune enfant (EAJE) : Crèche PSU ou Micro-crèche PAJE.',
    defaultLibelle: 'Crèche / Micro-crèche',
    hasMultipleOption: true,
  },
  {
    type: 'periscolaire_mms',
    titre: 'Accueil de loisirs Périscolaire — Matin / Midi / Soir',
    description: 'Temps périscolaires les jours d’école (préciser Matin, Midi et/ou Soir).',
    defaultLibelle: 'Périscolaire Matin / Midi / Soir',
    hasMultipleOption: true,
  },
  {
    type: 'periscolaire_mercredi',
    titre: 'Accueil de loisirs Périscolaire du Mercredi',
    description: 'Accueil ALSH les mercredis en période scolaire.',
    defaultLibelle: 'Périscolaire du Mercredi',
    hasMultipleOption: true,
  },
  {
    type: 'extrascolaire',
    titre: 'Accueil de loisirs Extrascolaire (3–10 ans / primaire)',
    description: 'Accueil ALSH durant les vacances scolaires (hors ados).',
    defaultLibelle: 'Extrascolaire (Vacances 3-10 ans)',
    hasMultipleOption: true,
  },
  {
    type: 'ados',
    titre: 'Accueil de loisirs Ados (à partir du collège)',
    description: 'Espace jeunes / Club ados : vacances, mercredis, demi-journées, soirées…',
    defaultLibelle: 'Accueil Ados (Collège+)',
    hasMultipleOption: true,
  },
  {
    type: 'autre_caf',
    titre: 'Autre accueil conventionné CAF sans fonctionnement à l’heure',
    description: 'RPE, Ludothèque, PAEJ, CLAS, LAEP… (convention CAF sans tarification horaire aux familles).',
    defaultLibelle: 'Autre accueil conventionné CAF',
    hasMultipleOption: true,
  },
  {
    type: 'classique',
    titre: 'Demande classique / exceptionnelle / Solidarités (non conventionné CAF)',
    description: 'Association ou action non conventionnée CAF (prévention, insertion, solidarités, projet…).',
    defaultLibelle: 'Action / Subvention classique',
    hasMultipleOption: true,
  },
];

export const CHARGES_60_62_LINES = [
  { key: 'c60212_fournitures', code: '60212', label: "Fournitures d'atelier ou d'activité" },
  { key: 'c60214_alimentation', code: '60214', label: 'Alimentation, boissons' },
  { key: 'c60635_petit_equip', code: '60635', label: 'Petit équipement' },
  { key: 'c611_prestations', code: '611', label: 'Prestation extérieure pour activité' },
  { key: 'c6132_loyer', code: '6135', label: 'Loyer et charges locatives' },
  { key: 'c6135_loc_materiel', code: '6135', label: 'Location de matériel' },
  { key: 'c6156_maintenance', code: '6156', label: 'Maintenance informatique' },
  { key: 'c621_personnel_ext', code: '621', label: 'Personnel extérieur à la structure (facturé et hors activité)' },
  { key: 'c622_honoraires', code: '622', label: 'Honoraires (hors activité)' },
  { key: 'c624_transport', code: '624', label: 'Transport de biens et de personnes (en collectif pour activités)' },
];

export const CHARGES_CLASSES_GLOBAL = [
  { key: 'c63_impots', code: '63', label: 'Impôts et taxes — TOTAL (TOUS SERVICES)' },
  { key: 'c64_personnel', code: '64', label: 'Charges de personnel — TOTAL (TOUS SERVICES)' },
  { key: 'c65_autres_gestion', code: '65', label: 'Autres charges de gestion courante — TOTAL (TOUS SERVICES)' },
  { key: 'c66_financieres', code: '66', label: 'Charges financières — TOTAL (TOUS SERVICES)' },
  { key: 'c67_exceptionnelles', code: '67', label: 'Charges exceptionnelles — TOTAL (TOUS SERVICES)' },
  { key: 'c68_dotations', code: '68', label: 'Dotations aux amortissements et aux provisions — TOTAL (TOUS SERVICES)' },
];

export const BILAN_HELP_TEXTS = {
  fonds_associatifs: {
    titre: 'Fonds associatifs (sans droit de reprise)',
    texte: `C'est la « dotation » initiale de l'association. Il s'agit des apports (en argent ou en nature) faits par les fondateurs ou les membres au moment de la création ou au cours de la vie de l'association, pour lesquels ils renoncent définitivement à toute restitution.\n\nExemple : Trois membres fondateurs apportent chacun 500 € « sans droit de reprise » pour acheter le premier matériel : 1 500 € sont inscrits en Fonds associatifs.`,
  },
  reserves: {
    titre: 'Réserves',
    texte: `Les réserves sont des excédents des années précédentes que l'assemblée générale a décidé d'affecter durablement pour sécuriser l'association ou financer des projets futurs (épargne de précaution).`,
  },
  report_a_nouveau: {
    titre: 'Report à nouveau',
    texte: `Part des résultats (excédents ou déficits) des exercices précédents qui n'a pas été affectée en réserves. C'est un résultat en attente d'affectation (positif, il augmente les fonds propres ; négatif, il les diminue).`,
  },
  resultat_exercice: {
    titre: "Résultat de l'exercice",
    texte: `Performance financière de l'année écoulée : Produits (classe 7) − Charges (classe 6).\n• Excédent (bénéfice) si Produits > Charges\n• Déficit (perte) si Charges > Produits.`,
  },
  fonds_dedies: {
    titre: 'Fonds dédiés',
    texte: `Subventions ou dons reçus et « fléchés » sur un projet précis imposé par un financeur, qui n'ont pas encore pu être entièrement consommés au 31 décembre et sont reportés sur l'exercice suivant.`,
  },
  provisions: {
    titre: 'Provisions (compte 15)',
    texte: `Passifs destinés à anticiper un risque ou une charge future probable mais dont le montant ou l'échéance ne sont pas encore fixés avec certitude (ex. litige prud'homal, grosses réparations prévues sur un bâtiment).`,
  },
};

export const DECLARATION_ITEMS = [
  {
    key: 'q1',
    texte: "que l'association est à jour de ses obligations administratives, comptables, sociales et fiscales (déclarations et paiements correspondants)",
  },
  {
    key: 'q2',
    texte: "que l'association souscrit au contrat d'engagement républicain annexé au décret pris pour l'application de l'article 10-1 de la loi n° 2000-321 du 12 avril 2000 relative aux droits des citoyens dans leurs relations avec les administrations",
  },
  {
    key: 'q3',
    texte: "exactes et sincères les informations du présent formulaire, notamment relatives aux demandes de subventions déposées auprès d'autres financeurs publics",
  },
  {
    key: 'q4',
    texte: "que l'association respecte les principes et valeurs de la Charte des engagements réciproques conclue le 14 février 2014 entre l'État, les associations d'élus territoriaux et le Mouvement associatif, ainsi que les déclinaisons de cette charte",
  },
  {
    key: 'q5',
    texte: 'demander une subvention de {MONTANT} €',
  },
  {
    key: 'q6',
    texte: "avoir téléversé l'intégralité des informations demandées dans https://lecompteasso.associations.gouv.fr/ (informations administratives / documents)",
  },
  {
    key: 'q7',
    texte: "que cette subvention, si elle est accordée, sera versée au compte bancaire de l'association (joindre un RIB obligatoirement à la demande)",
  },
];
