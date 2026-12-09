import { computeChargesSummary, computeRecettesSummary, computeBilanSummary, parseNum } from './calcul-compta.js';
import { DECLARATION_ITEMS } from './config.js';

export function validateDossier(stateOrData) {
  const blocking = []; // { tab, message }
  const warnings = []; // { tab, message }

  const d = stateOrData?.data || stateOrData || {};
  const asso = d.association || {};
  const dos = d.dossier || {};
  const services = d.services || [];
  const charges = d.charges || [];
  const recettes = d.recettes || [];
  const bilans = d.bilan || [];
  const docs = d.documents || [];

  // 1. Fiche identité
  if (!asso.nom || asso.nom.trim().length < 2) {
    blocking.push({ tab: 'identite', message: "Le nom de l'association est obligatoire." });
  }
  if (!/^[0-9]{9}$/.test(String(asso.siren || ''))) {
    blocking.push({ tab: 'identite', message: 'Le numéro SIREN (9 chiffres) est invalide.' });
  }
  if (!asso.email_contact || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(asso.email_contact)) {
    blocking.push({ tab: 'identite', message: 'Une adresse email de contact valide est obligatoire.' });
  }
  if (!dos.declarant_nom || dos.declarant_nom.trim().length < 2) {
    blocking.push({ tab: 'identite', message: 'Le Nom et Prénom du déclarant sont obligatoires.' });
  }
  if ((Number(dos.subvention_demandee_total) || 0) <= 0) {
    blocking.push({ tab: 'identite', message: 'La subvention demandée en 2027 doit être supérieure à 0 €.' });
  }
  if (!Array.isArray(dos.membres_ca) || dos.membres_ca.length === 0) {
    warnings.push({ tab: 'identite', message: "La liste des membres du Conseil d'Administration n'est pas renseignée." });
  }
  if (!Array.isArray(dos.membres_bureau) || dos.membres_bureau.length === 0) {
    warnings.push({ tab: 'identite', message: "La liste des membres du Bureau n'est pas renseignée." });
  }

  // Si parcours CERFA simplifié
  if (dos.parcours === 'cerfa') {
    const hasCerfa = docs.some((d) => d.doc_type === 'cerfa');
    if (!hasCerfa) {
      blocking.push({ tab: 'declaration', message: 'Parcours CERFA : veuillez déposer votre formulaire CERFA 12156*06 (PDF).' });
    }
    const hasRib = docs.some((d) => d.doc_type === 'rib') || Boolean(dos.declaration?.rib_par_mail);
    if (!hasRib) {
      blocking.push({ tab: 'declaration', message: 'Veuillez déposer votre RIB (ou cocher l’envoi par mail).' });
    }
    return { blocking, warnings, isValid: blocking.length === 0 };
  }

  // 2. Services
  if (services.length === 0) {
    blocking.push({ tab: 'services', message: 'Veuillez sélectionner au moins un service concerné par la demande.' });
  }

  // 3. Détails
  if (!dos.motivation_globale || dos.motivation_globale.trim().length < 10) {
    blocking.push({ tab: 'details', message: "Veuillez motiver l'objet et l'utilisation globale de la subvention dans l'onglet Détails." });
  }

  for (const s of services) {
    if ((Number(s.subvention_demandee) || 0) <= 0) {
      blocking.push({ tab: 'details', message: `Service « ${s.libelle} » : saisissez le montant de subvention demandé en 2027.` });
    }
    const d26 = s.details_2026 || {};
    const d27 = s.details_2027 || {};
    if (s.type_service === 'periscolaire_mms') {
      const slots = s.sous_options?.creneaux_mms || {};
      if (!slots.matin && !slots.midi && !slots.soir) {
        blocking.push({ tab: 'services', message: `Service « ${s.libelle} » : cochez au moins un créneau (Matin, Midi ou Soir) dans l'onglet Services.` });
      }
    }
    if (['creche', 'periscolaire_mms', 'periscolaire_mercredi', 'extrascolaire', 'ados'].includes(s.type_service)) {
      if (parseNum(d27.jauge_places) === null && parseNum(d26.jauge_places) === null) {
        const capLabel = s.type_service === 'creche'
          ? 'le nombre de places en crèche'
          : "le nombre maximum d'enfants accueillis en même temps";
        blocking.push({ tab: 'details', message: `Service « ${s.libelle} » : ${capLabel} est requis.` });
      }
      if (s.type_service === 'creche') {
        if (parseNum(d27.heures_facturees) === null && parseNum(d26.heures_facturees) === null) {
          blocking.push({ tab: 'details', message: `Service « ${s.libelle} » : indiquez les heures facturées (2026 ou prévisionnel 2027).` });
        }
      } else {
        const hasReal = parseNum(d27.heures_realisees) !== null || parseNum(d26.heures_realisees) !== null;
        if (!hasReal) {
          blocking.push({ tab: 'details', message: `Service « ${s.libelle} » : indiquez les heures-enfants / jeunes réalisées.` });
        }
      }
    } else if (s.type_service === 'autre_caf') {
      const rec27 = recettes.find((r) => r.service_client_key === s.client_key && Number(r.annee) === 2027) || {};
      const rec26 = recettes.find((r) => r.service_client_key === s.client_key && Number(r.annee) === 2026) || {};
      const hasCafInfo = [
        rec27.r70_73_ps_caf, rec27.r70_73_ctg_caf, rec27.r70_73_autres_caf,
        rec26.r70_73_ps_caf, rec26.r70_73_ctg_caf, rec26.r70_73_autres_caf,
        d27.ps_caf, d27.ctg_caf, d26.ps_caf, d26.ctg_caf,
      ].some((v) => parseNum(v) !== null);
      if (!hasCafInfo) {
        warnings.push({ tab: 'recettes', message: `Service « ${s.libelle} » : pensez à renseigner la PS CAF, le Bonus CTG et/ou les autres recettes CAF dans l'onglet Recettes.` });
      }
    }
  }

  // 4 & 5. Charges & Recettes Globaux
  const findGlob = (arr, y) => arr.find((r) => !r.service_client_key && Number(r.annee) === y) || {};
  const chg27 = computeChargesSummary(findGlob(charges, 2027), false);
  const chg26 = computeChargesSummary(findGlob(charges, 2026), false);
  const rec27 = computeRecettesSummary(findGlob(recettes, 2027), findGlob(charges, 2027).heures_benevolat, false);
  const rec26 = computeRecettesSummary(findGlob(recettes, 2026), findGlob(charges, 2026).heures_benevolat, false);

  if (chg27.sousTotal1 === null || chg27.sousTotal1 <= 0) {
    blocking.push({ tab: 'charges', message: 'Onglet Charges : le Budget Prévisionnel 2027 global (tous services) doit être renseigné.' });
  }
  if (!dos.no_cr_n1 && (chg26.sousTotal1 === null || chg26.sousTotal1 <= 0)) {
    blocking.push({ tab: 'charges', message: "Onglet Charges : le Compte de Résultat 2026 global est requis (ou cochez « Pas de CR N-1 »)." });
  }
  if (rec27.sousTotal1 === null || rec27.sousTotal1 <= 0) {
    blocking.push({ tab: 'recettes', message: 'Onglet Recettes : le Budget Prévisionnel 2027 global (tous services) doit être renseigné.' });
  }
  if (!dos.no_cr_n1 && (rec26.sousTotal1 === null || rec26.sousTotal1 <= 0)) {
    blocking.push({ tab: 'recettes', message: "Onglet Recettes : le Compte de Résultat 2026 global est requis (ou cochez « Pas de CR N-1 »)." });
  }

  // Ventilation analytique obligatoire par service (Charges & Recettes)
  const findSrvRow = (arr, sk, y) => arr.find((r) => r.service_client_key === sk && Number(r.annee) === y) || {};
  for (const s of services) {
    const chgSrv27Row = findSrvRow(charges, s.client_key, 2027);
    const chgSrv26Row = findSrvRow(charges, s.client_key, 2026);
    const sc27 = computeChargesSummary(chgSrv27Row, true);
    const sc26 = computeChargesSummary(chgSrv26Row, true);
    const sr27 = computeRecettesSummary(findSrvRow(recettes, s.client_key, 2027), chgSrv27Row.heures_benevolat, true);
    const sr26 = computeRecettesSummary(findSrvRow(recettes, s.client_key, 2026), chgSrv26Row.heures_benevolat, true);

    if (sc27.sousTotal1 === null || sc27.sousTotal1 <= 0) {
      blocking.push({
        tab: 'charges',
        message: `Onglet Charges — Service « ${s.libelle} » : la ventilation analytique du Budget Prévisionnel 2027 est obligatoire (saisie directe ou via l'assistant %).`,
      });
    }
    if (!dos.no_cr_n1 && sc26.sousTotal1 === null) {
      blocking.push({
        tab: 'charges',
        message: `Onglet Charges — Service « ${s.libelle} » : la ventilation analytique du CR 2026 est obligatoire (saisissez 0 € si le service n'existait pas en 2026).`,
      });
    }
    if (sr27.sousTotal1 === null || sr27.sousTotal1 <= 0) {
      blocking.push({
        tab: 'recettes',
        message: `Onglet Recettes — Service « ${s.libelle} » : la ventilation analytique du Budget Prévisionnel 2027 est obligatoire.`,
      });
    }
    if (!dos.no_cr_n1 && sr26.sousTotal1 === null) {
      blocking.push({
        tab: 'recettes',
        message: `Onglet Recettes — Service « ${s.libelle} » : la ventilation analytique du CR 2026 est obligatoire (saisissez 0 € si le service n'existait pas en 2026).`,
      });
    }
  }

  // Alertes cohérence multi-services & négatifs
  for (const y of [2027, 2026]) {
    const cg = computeChargesSummary(findGlob(charges, y), false);
    const rg = computeRecettesSummary(findGlob(recettes, y), null, false);
    if (cg.autres60_62 !== null && cg.autres60_62 < -1) {
      warnings.push({ tab: 'charges', message: `Charges ${y} : le détail 60-62 dépasse le Total 60-61-62 saisi (« Autres » négatif).` });
    }
    if (rg.autres70_73 !== null && rg.autres70_73 < -1) {
      warnings.push({ tab: 'recettes', message: `Recettes ${y} : le détail 70-73 dépasse le Total 70-73 saisi.` });
    }
    if (rg.autres74 !== null && rg.autres74 < -1) {
      warnings.push({ tab: 'recettes', message: `Recettes ${y} : le détail 74 dépasse le Total 74 saisi.` });
    }

    if (services.length > 0 && cg.sousTotal1) {
      const sumSrvChg = services.reduce((acc, s) => {
        const row = charges.find((r) => r.service_client_key === s.client_key && Number(r.annee) === y) || {};
        return acc + (computeChargesSummary(row, true).sousTotal1 || 0);
      }, 0);
      if (sumSrvChg > cg.sousTotal1 + 10) {
        warnings.push({ tab: 'charges', message: `Charges ${y} : la somme des services (${sumSrvChg.toFixed(0)} €) dépasse le total global association (${cg.sousTotal1.toFixed(0)} €).` });
      }
    }
    if (services.length > 0 && rg.sousTotal1) {
      const sumSrvRec = services.reduce((acc, s) => {
        const row = recettes.find((r) => r.service_client_key === s.client_key && Number(r.annee) === y) || {};
        return acc + (computeRecettesSummary(row, null, true).sousTotal1 || 0);
      }, 0);
      if (sumSrvRec > rg.sousTotal1 + 10) {
        warnings.push({ tab: 'recettes', message: `Recettes ${y} : la somme des services (${sumSrvRec.toFixed(0)} €) dépasse le total global association (${rg.sousTotal1.toFixed(0)} €).` });
      }
    }
  }

  // Variation > 20%
  if (chg26.sousTotal1 && chg27.sousTotal1 && Math.abs(chg27.sousTotal1 - chg26.sousTotal1) / chg26.sousTotal1 > 0.2) {
    warnings.push({ tab: 'charges', message: 'Variation supérieure à 20 % entre le CR 2026 et le BP 2027 : pensez à préciser le motif en commentaire.' });
  }

  // 6. Bilan comptable 2026
  const bil26 = bilans.find((b) => Number(b.annee) === 2026) || {};
  const bSum26 = computeBilanSummary(bil26);
  if (!dos.no_bilan_n1) {
    if (!bSum26.conforme) {
      blocking.push({
        tab: 'bilan',
        message: 'Onglet Bilan 2026 : le Total Actif et le Total Passif doivent être renseignés et équilibrés à ±10 € (ou cochez « Dispensée / pas de bilan N-1 »).',
      });
    }
  }

  // 7. Déclaration & RIB
  const decl = dos.declaration || {};
  const mandatoryOuiKeys = new Set(['q1', 'q2', 'q3', 'q5', 'q7']);
  for (const item of DECLARATION_ITEMS) {
    const val = decl[item.key];
    if (!val || (val !== 'oui' && val !== 'non')) {
      blocking.push({ tab: 'declaration', message: 'Onglet Déclaration : toutes les lignes d’engagement doivent être cochées (Oui / Non).' });
      break;
    }
    if (mandatoryOuiKeys.has(item.key) && val !== 'oui') {
      blocking.push({
        tab: 'declaration',
        message: 'Onglet Déclaration : les engagements réglementaires obligatoires (obligations sociales/fiscales, Contrat d’Engagement Républicain et exactitude des informations) doivent être validés par « Oui ».',
      });
      break;
    }
  }
  if (!decl.fait_le || !decl.fait_a) {
    blocking.push({ tab: 'declaration', message: 'Onglet Déclaration : indiquez la date (« Fait le ») et le lieu (« À »).' });
  }
  const hasRib = docs.some((d) => d.doc_type === 'rib') || Boolean(decl.rib_par_mail);
  if (!hasRib) {
    blocking.push({ tab: 'declaration', message: 'Onglet Déclaration : joignez le RIB de l’association (ou cochez l’envoi par mail).' });
  }

  return {
    blocking,
    warnings,
    isValid: blocking.length === 0,
  };
}
