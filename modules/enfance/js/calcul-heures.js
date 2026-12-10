// Calculateurs automatiques d'heures d'ouverture annuelles par type de service

export function parseTimeToHours(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const s = String(val).trim().toLowerCase().replace(',', '.');
  if (!s) return null;

  // Format "7h30", "07:30", "18h", "7h05"
  const m = s.match(/^(\d{1,2})\s*[h:]\s*(\d{0,2})$/);
  if (m) {
    const h = parseInt(m[1], 10);
    const min = m[2] ? parseInt(m[2].padStart(2, '0'), 10) : 0;
    if (h >= 0 && h <= 24 && min >= 0 && min < 60) {
      return Math.round((h + min / 60) * 100) / 100;
    }
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

function diffHours(hDebut, hFin) {
  const d = parseTimeToHours(hDebut);
  const f = parseTimeToHours(hFin);
  if (d === null || f === null || f <= d) return 0;
  return f - d;
}

export function calcAdosCreneauxTotal(creneaux) {
  if (!Array.isArray(creneaux)) return 0;
  let total = 0;
  for (const c of creneaux) {
    const nb = Number(c.nb_seances) || 0;
    let dur = Number(c.duree_heures);
    if (!Number.isFinite(dur) || dur <= 0) {
      dur = diffHours(c.h_debut, c.h_fin);
    }
    total += nb * (dur > 0 ? dur : 0);
  }
  return Math.round(total * 100) / 100;
}

export function calcServiceHeuresOuverture(typeService, sousOptions = {}, detailsYear = {}) {
  const h = detailsYear.horaires || {};

  if (typeService === 'ados') {
    const hasCreneaux = Array.isArray(detailsYear.ados_creneaux) && detailsYear.ados_creneaux.length > 0;
    if (!hasCreneaux) return Number(detailsYear.heures_ouverture) || 0;
    return calcAdosCreneauxTotal(detailsYear.ados_creneaux);
  }

  if (typeService === 'periscolaire_mms') {
    const creneaux = sousOptions.creneaux_mms || {};
    const jours = Number(h.jours_semaine ?? 4) || 0;
    const semFerm = Number(h.semaines_fermeture ?? 0) || 0;
    const semOuv = Math.max(0, 36 - semFerm);
    let hSem = 0;
    if (creneaux.matin) hSem += diffHours(h.matin_debut, h.matin_fin);
    if (creneaux.midi) hSem += diffHours(h.midi_debut, h.midi_fin);
    if (creneaux.soir) hSem += diffHours(h.soir_debut, h.soir_fin);
    const hasHoraires = Object.keys(h).length > 0;
    const total = hSem * jours * semOuv;
    if (total > 0) return Math.round(total * 100) / 100;
    return hasHoraires ? 0 : (Number(detailsYear.heures_ouverture) || 0);
  }

  if (typeService === 'periscolaire_mercredi') {
    const merFerm = Number(h.semaines_fermeture ?? 0) || 0;
    const merOuv = Math.max(0, 36 - merFerm);
    const total = diffHours(h.ouverture || h.h_ouverture, h.fermeture || h.h_fermeture) * merOuv;
    if (total > 0) return Math.round(total * 100) / 100;
    return Object.keys(h).length > 0 ? 0 : (Number(detailsYear.heures_ouverture) || 0);
  }

  if (typeService === 'extrascolaire') {
    const jours = Number(h.jours_semaine ?? 5) || 0;
    const semFerm = Number(h.semaines_fermeture ?? 3) || 0; // 16 sem vacances - 3 fermeture = 13 sem
    const semOuv = Math.max(0, 16 - semFerm);
    const total = diffHours(h.ouverture || h.h_ouverture, h.fermeture || h.h_fermeture) * jours * semOuv;
    if (total > 0) return Math.round(total * 100) / 100;
    return Object.keys(h).length > 0 ? 0 : (Number(detailsYear.heures_ouverture) || 0);
  }

  // Crèche, Autre CAF, Classique : base 52 semaines (5 semaines de fermeture par défaut)
  const jours = Number(h.jours_semaine ?? 5) || 0;
  const semFerm = Number(h.semaines_fermeture ?? 5) || 0;
  const semOuv = Math.max(0, 52 - semFerm);
  const total = diffHours(h.ouverture || h.h_ouverture, h.fermeture || h.h_fermeture) * jours * semOuv;
  if (total > 0) return Math.round(total * 100) / 100;
  return Object.keys(h).length > 0 ? 0 : (Number(detailsYear.heures_ouverture) || 0);
}
