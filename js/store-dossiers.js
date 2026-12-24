// ==============================================================================
// EXTENSION STORE CCMVR : STRUCTURES, DOSSIERS & WORKFLOW
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Store = Object.assign(window.CCMVR.Store || {}, {
    // 4. Accesseurs enrichis (Jointures en mémoire rapides)
    getEnrichedDossiers(filterPoleCode = null, filterAnnee = null, includeDrafts = false) {
        const standardPoles = ['SPORT', 'ENFANCE', 'CULTURE', 'TOURISME', 'ECONOMIE'];
        return this.state.dossiers_subventions
            .filter(d => {
                if (!includeDrafts && d.statut_workflow === 'BROUILLON') return false;
                if (filterAnnee && Number(d.annee) !== Number(filterAnnee)) return false;
                if (filterPoleCode) {
                    const p = this.state.poles.find(x => x.id === d.pole_id || x.code === d.pole_id);
                    const code = p ? p.code : (d.pole_code || 'CDG');
                    if (filterPoleCode === 'CDG') {
                        // Dossiers instruits directement par le CDG (soit pole CDG, soit hors des 5 pôles standards)
                        return code === 'CDG' || !standardPoles.includes(code);
                    }
                    if (code !== filterPoleCode) return false;
                }
                return true;
            })
            .map(d => {
                const structure = this.state.structures.find(s => s.id === d.structure_id) || {};
                const p = this.state.poles.find(x => x.id === d.pole_id || x.code === d.pole_id);
                const pole = p || { id: 'pole-cdg', code: 'CDG', libelle: 'Contrôle de Gestion (Direct)' };
                const budget = this.state.budgets_exercices.find(b => b.dossier_id === d.id) || null;
                const storeVals = this.state.valeurs_criteres.filter(v => v.dossier_id === d.id);
                const valeurs = (storeVals && storeVals.length > 0) ? storeVals : (d.criteres_reponses || []);
                const prestations = this.getEnrichedPrestations(d.structure_id, d.annee);
                const totalNature = prestations.reduce((sum, pr) => sum + (parseFloat(pr.montant_total_valorise) || 0), 0);
                const palier = window.CCMVR.FinanceEngine.getPalierForAmount(d.montant_demande, d.nature_demande);
                const isHigh = this.isDossierSoumisCdg(d);
                const cumulAnnuel = this.getCumulAnnuelStructure(d.structure_id, d.annee);
                return {
                    ...d,
                    structure,
                    pole,
                    budget,
                    valeurs,
                    prestations,
                    totalNature,
                    palier,
                    isHigh,
                    cumulAnnuel
                };
            });
    },

    getEnrichedPrestations(structureId = null, annee = null) {
        const base = this.state.prestations_nature_consommees
            .filter(p => {
                if (structureId && p.structure_id !== structureId) return false;
                if (annee && Number(p.annee) !== Number(annee)) return false;
                return true;
            })
            .map(p => {
                const structure = this.state.structures.find(s => s.id === p.structure_id) || {};
                const typeObj = this.state.types_prestations_nature.find(t => t.id === p.type_prestation_id) || {};
                const totalCalc = parseFloat(p.montant_total_valorise) || (parseFloat(p.quantite || 0) * parseFloat(p.tarif_unitaire_applique || 0));
                return {
                    ...p,
                    structure_nom: structure.nom_officiel || structure.nom_dusage || 'Structure',
                    type_code: typeObj.code || '',
                    type_libelle: typeObj.libelle || 'Prestation en nature',
                    pole_gestionnaire: typeObj.pole_gestionnaire || 'BATIMENTS',
                    unite: typeObj.unite_mesure || 'unité',
                    montant_total_valorise: totalCalc
                };
            });

        // Intégration automatique des interventions techniques RÉALISÉES rattachées à une association (Art. L. 2313-1 CGCT)
        const techLines = (this.state.interventions_techniques || [])
            .filter(it => {
                if (it.statut !== 'REALISE' || !it.structure_id) return false;
                if (structureId && it.structure_id !== structureId) return false;
                if (annee && Number(it.annee) !== Number(annee)) return false;
                return true;
            })
            .map(it => {
                const matAmt = parseFloat(it.achat_materiel_montant) || 0;
                const matSuffix = matAmt > 0 ? ` • Achat matériel : ${matAmt.toFixed(2)} €${it.achat_materiel_detail ? ` (${it.achat_materiel_detail})` : ''}` : '';
                const agentsList = Array.isArray(it.agents_presents) && it.agents_presents.length > 0
                    ? it.agents_presents.map(a => a.nom || a).join(', ')
                    : (it.agent_declarant_nom || 'Agent technique');
                return {
                    id: 'tech_' + it.id,
                    is_intervention_technique: true,
                    structure_id: it.structure_id,
                    structure_nom: it.structure_nom || 'Structure',
                    annee: Number(it.annee),
                    date_debut: it.date_intervention,
                    date_fin: it.date_intervention,
                    type_code: 'AGENT_TECHNIQUE',
                    type_libelle: `Intervention Services Techniques (${it.nb_agents || 1} agent${(it.nb_agents || 1) > 1 ? 's' : ''})${matAmt > 0 ? ' + Matériel' : ''}`,
                    pole_gestionnaire: 'TECHNIQUE',
                    quantite: parseFloat(it.heures_agents_total) || parseFloat(it.duree_heures) || 0,
                    unite: 'h-agent',
                    tarif_unitaire_applique: parseFloat(it.tarif_horaire_applique) || 0,
                    montant_total_valorise: parseFloat(it.cout_total) || 0,
                    observations: `[${it.heure_arrivee || '--:--'}–${it.heure_depart || '--:--'} • ${it.commune || ''}] ${it.detail_intervention || ''} (Agents : ${agentsList})${matSuffix}`,
                    statut: 'VALIDE'
                };
            });

        return [...base, ...techLines].sort((a, b) => String(b.date_debut || '').localeCompare(String(a.date_debut || '')));
    },

    isDossierSoumisCdg(dossierOrId) {
        if (!dossierOrId) return false;
        const d = typeof dossierOrId === 'string'
            ? this.state.dossiers_subventions.find(x => x.id === dossierOrId)
            : dossierOrId;
        if (!d) return false;

        const montantDemande = parseFloat(d.montant_demande) || 0;
        if (montantDemande >= 23000) return true;

        const structId = d.structure_id;
        const annee = Number(d.annee) || this.activeMillesime || 2027;

        // Récupération de tous les autres dossiers de cette structure pour le même millésime (hors rejetés et archivés)
        const otherDossiers = this.state.dossiers_subventions.filter(other =>
            other.id !== d.id &&
            other.structure_id === structId &&
            Number(other.annee) === annee &&
            !['REJETE', 'REFUSE', 'ARCHIVE', 'BROUILLON'].includes(other.statut_workflow)
        );

        const cumulAutres = otherDossiers.reduce((sum, other) => {
            const amt = parseFloat(other.montant_vote || other.montant_propose_pole || other.montant_demande) || 0;
            return sum + amt;
        }, 0);

        // Prise en compte des avenants de l'exercice
        const avenants = (this.state.conventions || []).filter(c => {
            const isAv = Boolean(c.is_avenant || c.type_convention === 'AVENANT' || c.parent_convention_id);
            const avAnnee = Number(c.annee || (c.date_debut ? String(c.date_debut).slice(0, 4) : annee));
            return isAv && c.structure_id === structId && avAnnee === annee && c.statut_signature !== 'REJETE';
        });
        const cumulAvenants = avenants.reduce((sum, av) => sum + (parseFloat(av.montant_delta) || 0), 0);

        return (cumulAutres + cumulAvenants + montantDemande) >= 23000;
    },

    // Calcule le montant total annuel cumulé des demandes/subventions d'une structure pour une année donnée (incluant avenants)
    getCumulAnnuelStructure(structureId, annee, delta = 0) {
        const targetAnnee = Number(annee) || this.activeMillesime || 2027;
        const dossiers = this.state.dossiers_subventions.filter(d =>
            d.structure_id === structureId &&
            Number(d.annee) === targetAnnee &&
            !['REJETE', 'REFUSE', 'ARCHIVE', 'BROUILLON'].includes(d.statut_workflow)
        );
        let total = dossiers.reduce((sum, d) => {
            const amt = parseFloat(d.montant_vote || d.montant_propose_pole || d.montant_demande) || 0;
            return sum + amt;
        }, 0);

        // Prise en compte des variations financières des avenants de l'exercice
        const avenants = (this.state.conventions || []).filter(c => {
            const isAv = Boolean(c.is_avenant || c.type_convention === 'AVENANT' || c.parent_convention_id);
            const avAnnee = Number(c.annee || (c.date_debut ? String(c.date_debut).slice(0, 4) : targetAnnee));
            return isAv && c.structure_id === structureId && avAnnee === targetAnnee && c.statut_signature !== 'REJETE';
        });
        for (const av of avenants) {
            total += (parseFloat(av.montant_delta) || 0);
        }
        return total + (parseFloat(delta) || 0);
    },

    getTarifUnitaire(typePrestationId, annee) {
        const found = this.state.tarifs_millesimes.find(
            t => t.type_prestation_id === typePrestationId && Number(t.annee_millesime) === Number(annee)
        );
        if (found) return parseFloat(found.tarif_unitaire_ht) || 0;
        // Repli sur l'année précédente si non encore défini
        const fallback = this.state.tarifs_millesimes.find(t => t.type_prestation_id === typePrestationId);
        return fallback ? (parseFloat(fallback.tarif_unitaire_ht) || 0) : 0;
    },

    // 5. Actions d'écriture Supabase + Mise à jour état local (avec repli local résilient)
    persistCustomStructures() {
        try {
            localStorage.setItem('ccmvr_saved_structures', JSON.stringify(this.state.structures));
        } catch (_) {}
    },

        // Gestion multi-signataires habilités (Président, Trésorier, Secrétaire, etc.)
    getSignatairesHabilites(structureId) {
        const targetId = structureId || this.activeStructureId;
        const s = this.state.structures.find(x => x.id === targetId || x.siret === targetId) || this.getCurrentStructure() || {};
        let list = [];
        const keysToTry = [s.id, s.siret, targetId, this.activeStructureId].filter(Boolean);
        for (const k of keysToTry) {
            try {
                const gov = JSON.parse(localStorage.getItem('ccmvr_governance_' + k) || '{}');
                if (Array.isArray(gov.signataires_habilites) && gov.signataires_habilites.length > 0) {
                    list = gov.signataires_habilites;
                    break;
                }
            } catch (_) {}
        }
        if ((!list || list.length === 0) && Array.isArray(s.signataires_habilites) && s.signataires_habilites.length > 0) {
            list = s.signataires_habilites;
        }
        if (!list || list.length === 0) {
            list = [{
                id: 'sig-def',
                prenom: s.representant_prenom || '',
                nom: s.representant_nom || '',
                fonction: s.representant_fonction || 'Président(e)',
                email: s.gov_email || s.email_contact || '',
                telephone: s.gov_tel || s.telephone || '',
                est_defaut: true
            }];
        }
        return list;
    },

    saveSignatairesHabilites(structureId, list) {
        const targetId = structureId || this.activeStructureId;
        const s = this.state.structures.find(x => x.id === targetId || x.siret === targetId) || this.getCurrentStructure();
        const keys = [targetId, s?.id, s?.siret, this.activeStructureId].filter(Boolean);
        
        keys.forEach(k => {
            let gov = {};
            try {
                gov = JSON.parse(localStorage.getItem('ccmvr_governance_' + k) || '{}');
            } catch (_) {}
            gov.signataires_habilites = list;
            try {
                localStorage.setItem('ccmvr_governance_' + k, JSON.stringify(gov));
            } catch (_) {}
        });

        if (s) {
            s.signataires_habilites = list;
            const def = list.find(x => x.est_defaut) || list[0];
            if (def) {
                s.representant_prenom = def.prenom;
                s.representant_nom = def.nom;
                s.representant_fonction = def.fonction;
                s.signataire_cer_nom = `${def.prenom} ${def.nom}`.trim();
            }
            if (this.supabase && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s.id))) {
                const patch = { signataires_habilites: list };
                if (def) {
                    patch.representant_prenom = def.prenom;
                    patch.representant_nom = def.nom;
                    patch.representant_fonction = def.fonction;
                    patch.signataire_cer_nom = `${def.prenom} ${def.nom}`.trim();
                }
                this.supabase.from('structures').update(patch).eq('id', s.id).then(() => {}).catch(() => {});
            }
        }
    },
    async saveStructure(structPayload) {
        const existingStruct = this.state.structures.find(
            s => (structPayload.id && s.id === structPayload.id)
                || (structPayload.siret && s.siret === String(structPayload.siret).replace(/\s+/g, ''))
        );
        const clean = {
            siret: (structPayload.siret || '').replace(/\s+/g, ''),
            rna: structPayload.rna || null,
            nom_officiel: structPayload.nom_officiel,
            nom_dusage: structPayload.nom_dusage || structPayload.nom_officiel,
            adresse_siege: structPayload.adresse_siege || '',
            code_postal: structPayload.code_postal || '',
            ville: structPayload.ville || '',
            email_contact: structPayload.email_contact || '',
            telephone: structPayload.telephone || '',
            representant_nom: structPayload.representant_nom || '',
            representant_prenom: structPayload.representant_prenom || '',
            representant_fonction: (structPayload.representant_fonction || 'Président(e)').replace(/\s*\([^)]*\)\s*$/, '').trim(),
            iban: (structPayload.iban || '').replace(/\s+/g, ''),
            bic: structPayload.bic || '',
            signataire_cer_nom: structPayload.signataire_cer_nom || `${structPayload.representant_prenom || ''} ${structPayload.representant_nom || ''}`.trim(),
            date_signature_cer: structPayload.date_signature_cer ?? existingStruct?.date_signature_cer ?? null
        };

        const extraGov = {
            gov_type: structPayload.gov_type || 'PRESIDENCE_UNIQUE',
            gov_membres: structPayload.gov_membres || '',
            gov_email: structPayload.gov_email || structPayload.email_contact || '',
            gov_tel: structPayload.gov_tel || structPayload.telephone || '',
            telephone: structPayload.telephone || '',
            email_contact: structPayload.email_contact || ''
        };

        if (this.supabase) {
            try {
                const isUuid = typeof structPayload.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(structPayload.id);
                const upsertPayload = isUuid ? { id: structPayload.id, ...clean } : clean;
                let res;
                if (isUuid && this.currentUser?.role === 'association') {
                    // Ne jamais inclure date_signature_cer ni les champs INSEE certifiés (verrouillés par trigger SQL)
                    const assoUpdatePayload = {
                        nom_dusage: clean.nom_dusage,
                        email_contact: clean.email_contact,
                        telephone: clean.telephone,
                        representant_nom: clean.representant_nom,
                        representant_prenom: clean.representant_prenom,
                        representant_fonction: clean.representant_fonction,
                        iban: clean.iban,
                        bic: clean.bic,
                        signataire_cer_nom: clean.signataire_cer_nom
                    };
                    if (!existingStruct?.rna && clean.rna) {
                        assoUpdatePayload.rna = clean.rna;
                    }
                    res = await this.supabase
                        .from('structures')
                        .update(assoUpdatePayload)
                        .eq('id', structPayload.id)
                        .select()
                        .single();
                } else {
                    res = await this.supabase
                        .from('structures')
                        .upsert(upsertPayload, { onConflict: 'siret' })
                        .select()
                        .single();
                }
                const { data, error } = res;
                if (!error && data) {
                    const mergedData = { ...data, ...extraGov };
                    const idx = this.state.structures.findIndex(s => s.id === structPayload.id || s.id === data.id || s.siret === data.siret);
                    if (idx >= 0) this.state.structures[idx] = Object.assign(this.state.structures[idx], mergedData);
                    else this.state.structures.push(mergedData);
                    this.activeStructureId = data.id;
                    this.persistCustomStructures();
                    return mergedData;
                } else if (error) {
                    console.warn('Erreur Supabase saveStructure :', error);
                    throw new Error(error.message || 'Échec de mise à jour de la fiche structure dans Supabase.');
                }
            } catch (e) {
                throw new Error(e?.message || 'Échec de mise à jour de la fiche structure dans Supabase.');
            }
        }

        // Repli local si hors-ligne
        const existingIdx = this.state.structures.findIndex(s => (structPayload.id && s.id === structPayload.id) || (clean.siret && s.siret === clean.siret));
        const localData = {
            id: structPayload.id || (existingIdx >= 0 ? this.state.structures[existingIdx].id : ('struct-' + Date.now() + '-' + Math.floor(Math.random() * 1000))),
            ...clean,
            ...extraGov
        };
        if (existingIdx >= 0) this.state.structures[existingIdx] = Object.assign(this.state.structures[existingIdx], localData);
        else this.state.structures.push(localData);
        this.activeStructureId = localData.id;
        this.persistCustomStructures();
        return localData;
    },

    async submitGrantApplication({ dossierPayload, budgetPayload, criteresValues }) {
        const fin = window.CCMVR.FinanceEngine;
        const ratios = fin.calculateFinancialRatios({
            ...budgetPayload,
            subvention_ccmvr_demandee: dossierPayload.montant_demande
        });

        const codeHex = dossierPayload.code_hex || fin.generateHexId();
        const natureMeta = {
            nature_demande: dossierPayload.nature_demande || 'MONETAIRE',
            nature_categories: dossierPayload.nature_categories || [],
            nature_details: dossierPayload.nature_details || '',
            description_projet: dossierPayload.description_projet || '',
            motivation_demande: dossierPayload.motivation_demande || '',
            commentaire_association: dossierPayload.commentaire_association || '',
            budget_type_choice: dossierPayload.budget_type_choice || budgetPayload?.budget_type_choice || null,
            categorie_id: dossierPayload.categorie_id || null,
            categorie_nom: dossierPayload.categorie_nom || null,
            criteres_reponses: criteresValues || [],
            statut_nature: (dossierPayload.nature_demande === 'NATURE' || dossierPayload.nature_demande === 'MIXTE') ? 'EN_ATTENTE_VALORISATION' : 'SANS_OBJET',
            montant_valorise_nature: Number(dossierPayload.montant_valorise_nature) || 0
        };

        const requestedStatut = dossierPayload.statut_workflow || 'DEPOSE';
        const isAssoRole = this.currentUser?.role === 'association';
        const deferAssoDeposeTransition = Boolean(this.supabase && isAssoRole && requestedStatut === 'DEPOSE');

        // Colonnes réelles pour la table Supabase dossiers_subventions (metadata JSONB dédiée)
        const supabaseDossierRow = {
            code_hex: codeHex,
            structure_id: dossierPayload.structure_id,
            pole_id: dossierPayload.pole_id,
            annee: Number(dossierPayload.annee) || 2027,
            intitule_projet: dossierPayload.intitule_projet,
            montant_demande: Number(dossierPayload.montant_demande) || 0,
            montant_propose_pole: dossierPayload.montant_propose_pole ?? (dossierPayload.nature_demande === 'NATURE' ? 0 : null),
            statut_workflow: deferAssoDeposeTransition ? 'BROUILLON' : requestedStatut,
            date_depot: new Date().toISOString(),
            nature_demande: dossierPayload.nature_demande || 'MONETAIRE',
            nature_categories: dossierPayload.nature_categories || [],
            nature_details: dossierPayload.nature_details || '',
            description_projet: dossierPayload.description_projet || '',
            motivation_demande: dossierPayload.motivation_demande || '',
            metadata: natureMeta
        };

        let savedDossier = null;
        if (this.supabase) {
            try {
                // S'assurer que la structure existe dans Supabase avant d'insérer le dossier
                const structObj = this.state.structures.find(s => s.id === dossierPayload.structure_id || (s.siret && s.siret === dossierPayload.siret));
                const isStructUuid = Boolean(structObj?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(structObj.id)));
                const canPersistStruct = this.currentUser?.role !== 'association' || this.hasAssoPermission('edit_profil');
                if (structObj && (!isStructUuid || (canPersistStruct && !structObj._persistedFromSupabase))) {
                    const ensuredStruct = await this.saveStructure(structObj);
                    if (ensuredStruct && ensuredStruct.id) {
                        supabaseDossierRow.structure_id = ensuredStruct.id;
                    }
                }
                const targetDossierId = dossierPayload.id || this._genUuid();
                if (dossierPayload.id) {
                    if (isAssoRole) {
                        const { error: rpcErr } = await this.supabase.rpc('ccmvr_asso_update_dossier', {
                            p_dossier_id: targetDossierId,
                            p_patch: {
                                intitule_projet: supabaseDossierRow.intitule_projet,
                                montant_demande: supabaseDossierRow.montant_demande,
                                statut_workflow: supabaseDossierRow.statut_workflow,
                                metadata: natureMeta,
                                commentaire_association: dossierPayload.commentaire_association || null,
                                description_projet: dossierPayload.description_projet || null,
                                motivation_demande: dossierPayload.motivation_demande || null,
                                nature_demande: dossierPayload.nature_demande || null,
                                nature_categories: dossierPayload.nature_categories || null,
                                nature_details: dossierPayload.nature_details || null
                            }
                        });
                        if (rpcErr) throw rpcErr;
                    } else {
                        let { error: dErr } = await this.supabase
                            .from('dossiers_subventions')
                            .update(supabaseDossierRow)
                            .eq('id', targetDossierId);
                        if (dErr && /metadata/i.test(dErr.message || '')) {
                            const legacyRow = { ...supabaseDossierRow, notes_internes_pole: JSON.stringify(natureMeta) };
                            delete legacyRow.metadata;
                            ({ error: dErr } = await this.supabase.from('dossiers_subventions').update(legacyRow).eq('id', targetDossierId));
                        }
                        if (dErr) throw dErr;
                    }
                    const viewName = isAssoRole ? 'v_dossiers_association' : 'dossiers_subventions';
                    const { data } = await this.supabase.from(viewName).select('*').eq('id', targetDossierId).maybeSingle();
                    savedDossier = data || { id: targetDossierId, ...supabaseDossierRow };
                } else {
                    let { error: dErr } = await this.supabase
                        .from('dossiers_subventions')
                        .insert({ id: targetDossierId, ...supabaseDossierRow });
                    if (dErr && /metadata/i.test(dErr.message || '')) {
                        const legacyRow = { ...supabaseDossierRow, notes_internes_pole: JSON.stringify(natureMeta) };
                        delete legacyRow.metadata;
                        ({ error: dErr } = await this.supabase.from('dossiers_subventions').insert({ id: targetDossierId, ...legacyRow }));
                    }
                    if (dErr) throw dErr;
                    const viewName = isAssoRole ? 'v_dossiers_association' : 'dossiers_subventions';
                    const { data } = await this.supabase.from(viewName).select('*').eq('id', targetDossierId).maybeSingle();
                    savedDossier = data || { id: targetDossierId, ...supabaseDossierRow };
                }
            } catch (err) {
                console.error('Erreur Supabase insert/update dossier_subvention :', err);
                throw new Error(err?.message || 'Échec de l\'enregistrement du dossier dans la base de données.');
            }
        }
        if (!savedDossier) {
            savedDossier = {
                id: dossierPayload.id || ('dos-' + Date.now() + '-' + Math.floor(Math.random() * 1000)),
                ...supabaseDossierRow
            };
        }

        try {
            await this.bindDraftJustificatifsToDossier(savedDossier.id, savedDossier.structure_id || supabaseDossierRow.structure_id);
        } catch (errBind) {
            console.warn('[Justificatifs] Liaison des brouillons différée:', errBind);
        }

        const fullMemoryDossier = {
            ...savedDossier,
            ...natureMeta,
            categorie_id: dossierPayload.categorie_id || null,
            categorie_nom: dossierPayload.categorie_nom || null,
            description_projet: dossierPayload.description_projet || dossierPayload.motivation_demande || '',
            motivation_demande: dossierPayload.motivation_demande || dossierPayload.description_projet || ''
        };

        const existingIdx = dossierPayload.id ? this.state.dossiers_subventions.findIndex(d => d.id === dossierPayload.id) : -1;
        if (existingIdx >= 0) {
            this.state.dossiers_subventions[existingIdx] = { ...this.state.dossiers_subventions[existingIdx], ...fullMemoryDossier };
        } else {
            this.state.dossiers_subventions.unshift(fullMemoryDossier);
        }
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));

        // Sauvegarde du budget et des ratios calculés
        const budgetRow = {
            dossier_id: savedDossier.id,
            annee: savedDossier.annee,
            type_formulaire: savedDossier.montant_demande >= 23000 ? 'ANALYTIQUE' : 'SIMPLIFIE',
            total_charges: ratios.total_charges,
            total_produits: ratios.total_produits,
            charges_personnel: Number(budgetPayload.charges_personnel) || 0,
            achats_charges_externes: Number(budgetPayload.achats_charges_externes) || 0,
            subventions_publiques_total: Number(budgetPayload.subventions_publiques_total) || Number(dossierPayload.montant_demande) || 0,
            subvention_ccmvr_demandee: Number(dossierPayload.montant_demande) || 0,
            cotisations: Number(budgetPayload.cotisations) || 0,
            tresorerie_banque: Number(budgetPayload.tresorerie_banque) || 0,
            fonds_propres_reserves: Number(budgetPayload.fonds_propres_reserves) || 0,
            actif_circulant: Number(budgetPayload.actif_circulant) || Number(budgetPayload.tresorerie_banque) || 0,
            dettes_court_terme: Number(budgetPayload.dettes_court_terme) || 0,
            frng_calcule: ratios.frng_calcule,
            tresorerie_mois_charges: ratios.tresorerie_mois_charges,
            taux_dependance_publique: ratios.taux_dependance_publique,
            taux_dependance_ccmvr: ratios.taux_dependance_ccmvr,
            caf_calculee: ratios.caf_calculee,
            alerte_tresorerie_surplus: ratios.alerte_tresorerie_surplus,
            alerte_continuite_fragile: ratios.alerte_continuite_fragile
        };

        let savedBudget = null;
        if (this.supabase) {
            try {
                const { data, error: bErr } = await this.supabase
                    .from('budgets_exercices')
                    .upsert(budgetRow, { onConflict: 'dossier_id' })
                    .select()
                    .single();
                if (!bErr && data) {
                    savedBudget = data;
                } else if (bErr) {
                    console.warn('Erreur Supabase upsert budget_exercice :', bErr);
                }
            } catch (_) {}
        }
        const fullMemoryBudget = { ...budgetPayload, ...(savedBudget || { id: 'bud-' + Date.now(), ...budgetRow }) };
        const existingBudgetIdx = this.state.budgets_exercices.findIndex(b => b.dossier_id === savedDossier.id);
        if (existingBudgetIdx >= 0) {
            this.state.budgets_exercices[existingBudgetIdx] = { ...this.state.budgets_exercices[existingBudgetIdx], ...fullMemoryBudget };
        } else {
            this.state.budgets_exercices.push(fullMemoryBudget);
        }
        fullMemoryDossier.budget = fullMemoryBudget;
        localStorage.setItem('ccmvr_custom_budgets', JSON.stringify(this.state.budgets_exercices));

        // Sauvegarde des réponses aux critères dynamiques du pôle
        if (criteresValues && criteresValues.length > 0) {
            const memoryRows = [];
            const supabaseRows = [];
            for (const cv of criteresValues) {
                const critCode = cv.critere_code || cv.code || cv.code_variable || cv.critere_id;
                const matchedCrit = (this.state.criteres_metiers || []).find(cm => cm.id === cv.critere_id || cm.code_variable === critCode);
                const critUuid = matchedCrit ? matchedCrit.id : null;

                const memRow = {
                    id: 'vc-' + Date.now() + '-' + Math.random().toString(36).substr(2, 6),
                    dossier_id: savedDossier.id,
                    critere_id: critUuid || cv.critere_id || critCode,
                    critere_code: critCode,
                    code_variable: critCode,
                    valeur_texte: cv.valeur_texte ?? null,
                    valeur_numerique: cv.valeur_numerique ?? null,
                    valeur_booleenne: cv.valeur_booleenne ?? null
                };
                memoryRows.push(memRow);

                if (critUuid && critUuid.length === 36 && !critUuid.startsWith('cm-')) {
                    supabaseRows.push({
                        dossier_id: savedDossier.id,
                        critere_id: critUuid,
                        valeur_texte: cv.valeur_texte ?? null,
                        valeur_numerique: cv.valeur_numerique ?? null,
                        valeur_booleenne: cv.valeur_booleenne ?? null
                    });
                }
            }

            if (this.supabase && supabaseRows.length > 0) {
                try {
                    if (dossierPayload.id) {
                        await this.supabase.from('valeurs_criteres').delete().eq('dossier_id', savedDossier.id);
                    }
                    const { error: vcErr } = await this.supabase
                        .from('valeurs_criteres')
                        .insert(supabaseRows);
                    if (vcErr) console.warn('Erreur insertion valeurs_criteres:', vcErr);
                } catch (eVc) {
                    console.warn('Exception insertion valeurs_criteres:', eVc);
                }
            }
            this.state.valeurs_criteres = (this.state.valeurs_criteres || []).filter(v => v.dossier_id !== savedDossier.id);
            this.state.valeurs_criteres.push(...memoryRows);
            localStorage.setItem('ccmvr_custom_valeurs_criteres', JSON.stringify(this.state.valeurs_criteres));
        }

        // Transition différée BROUILLON -> DEPOSE une fois les tables enfants (justificatifs, budgets, critères) enregistrées
        if (deferAssoDeposeTransition) {
            const nowIso = new Date().toISOString();
            const { error: depErr } = await this.supabase.rpc('ccmvr_asso_update_dossier', {
                p_dossier_id: savedDossier.id,
                p_patch: {
                    statut_workflow: 'DEPOSE',
                    date_depot: nowIso
                }
            });
            if (depErr) {
                throw new Error(depErr.message || 'Échec de transmission définitive du dossier.');
            }
            savedDossier.statut_workflow = 'DEPOSE';
            savedDossier.date_depot = nowIso;
            fullMemoryDossier.statut_workflow = 'DEPOSE';
            fullMemoryDossier.date_depot = nowIso;
            const memIdx = this.state.dossiers_subventions.findIndex(d => d.id === savedDossier.id);
            if (memIdx >= 0) {
                this.state.dossiers_subventions[memIdx].statut_workflow = 'DEPOSE';
                this.state.dossiers_subventions[memIdx].date_depot = nowIso;
                localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));
            }
        }

        return fullMemoryDossier;
    },

    async updateDossierInstruction(dossierId, patch) {
        let updated = null;
        if (this.supabase) {
            const isAssoRole = this.currentUser?.role === 'association' && !this.isSuperAdmin;
            if (isAssoRole) {
                const rpcPatch = {};
                const allowedAssoCols = [
                    'statut_workflow', 'intitule_projet', 'montant_demande',
                    'nature_demande', 'nature_categories', 'nature_details',
                    'description_projet', 'motivation_demande', 'commentaire_association',
                    'document_complementaire_path', 'document_complementaire_nom',
                    'metadata', 'date_depot'
                ];
                for (const k of Object.keys(patch)) {
                    if (allowedAssoCols.includes(k) && patch[k] !== undefined) rpcPatch[k] = patch[k];
                }
                const { error: rpcErr } = await this.supabase.rpc('ccmvr_asso_update_dossier', {
                    p_dossier_id: dossierId,
                    p_patch: rpcPatch
                });
                if (rpcErr) {
                    throw new Error(rpcErr.message || 'Échec de mise à jour du dossier association.');
                }
                const { data: viewRow } = await this.supabase
                    .from('v_dossiers_association')
                    .select('*')
                    .eq('id', dossierId)
                    .maybeSingle();
                updated = viewRow || { id: dossierId, ...rpcPatch };
            } else {
                // Filtrer pour n'envoyer à Supabase que les colonnes réellement existantes dans PostgreSQL
                const cleanPatch = {};
                const allowedSupabaseCols = [
                    'statut_workflow', 'montant_propose_pole', 'montant_vote',
                    'notes_internes_pole', 'notes_internes_cdg', 'intitule_projet', 'montant_demande',
                    'motif_incomplet', 'date_avis_pole', 'date_retour_cdg', 'date_visa_cdg', 'date_commission', 'date_vote_conseil',
                    'nature_demande', 'nature_categories', 'nature_details',
                    'description_projet', 'motivation_demande', 'historique_etapes', 'commentaire_association',
                    'document_complementaire_path', 'document_complementaire_nom', 'metadata'
                ];
                for (const k of Object.keys(patch)) {
                    if (allowedSupabaseCols.includes(k) && patch[k] !== undefined) cleanPatch[k] = patch[k];
                }
                cleanPatch.updated_at = new Date().toISOString();

                const { data, error } = await this.supabase
                    .from('dossiers_subventions')
                    .update(cleanPatch)
                    .eq('id', dossierId)
                    .select()
                    .single();
                if (!error && data) {
                    updated = data;
                } else if (error) {
                    console.warn('[Supabase] update dossier tentative étendue échouée, repli sur colonnes de base:', error);
                    const baseCols = ['statut_workflow', 'montant_propose_pole', 'montant_vote', 'notes_internes_pole', 'notes_internes_cdg', 'intitule_projet', 'montant_demande', 'motif_incomplet', 'date_visa_cdg', 'date_vote_conseil'];
                    const minimalPatch = {};
                    for (const k of baseCols) {
                        if (cleanPatch[k] !== undefined) minimalPatch[k] = cleanPatch[k];
                    }
                    minimalPatch.updated_at = cleanPatch.updated_at;
                    const { data: fbData, error: fbErr } = await this.supabase
                        .from('dossiers_subventions')
                        .update(minimalPatch)
                        .eq('id', dossierId)
                        .select()
                        .single();
                    if (!fbErr && fbData) {
                        updated = fbData;
                    } else {
                        throw new Error(fbErr?.message || error.message || 'Échec de mise à jour du dossier dans Supabase.');
                    }
                }
            }
        }
        const idx = this.state.dossiers_subventions.findIndex(d => d.id === dossierId);
        if (idx >= 0) {
            const current = this.state.dossiers_subventions[idx];
            let history = current.historique_etapes || [];
            if (patch.nouvelle_etape_historique) {
                history = [...history, patch.nouvelle_etape_historique];
            }
            updated = { ...current, ...(updated || {}), ...patch, historique_etapes: history, updated_at: new Date().toISOString() };
            this.state.dossiers_subventions[idx] = updated;
        } else if (updated) {
            if (patch.nouvelle_etape_historique) {
                updated.historique_etapes = [patch.nouvelle_etape_historique];
            }
            this.state.dossiers_subventions.unshift(updated);
        }

        // Sauvegarde immédiate et systématique dans le stockage local persistant
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));

        const targetDossier = updated || (idx >= 0 ? this.state.dossiers_subventions[idx] : null);

        // Si le dossier passe en VOTE_CONSEIL, on crée ou met à jour automatiquement la convention dans le registre
        if (patch.statut_workflow === 'VOTE_CONSEIL' && targetDossier) {
            await this.ensureConventionForVotedDossier(targetDossier);
        }

        // Déclenchement automatique des e-mails transactionnels officiels (Brevo / Supabase)
        if (patch.statut_workflow && targetDossier) {
            this.handleWorkflowNotifications(targetDossier, patch.statut_workflow, patch).catch(e => {
                console.warn('[NotificationService] Échec notification workflow :', e);
            });
        }

        return updated;
    },

    async handleWorkflowNotifications(dossier, newStatus, patch = {}) {
        if (!window.CCMVR || !window.CCMVR.NotificationService) return;
        const structure = this.state.structures.find(s => s.id === dossier.structure_id) || dossier.structure || {};
        const montant = parseFloat(dossier.montant_vote || dossier.montant_propose_pole || dossier.montant_demande) || 0;
        const notes = patch.notes_internes_pole || patch.notes_internes_cdg || patch.nouvelle_etape_historique?.commentaire || '';

        // Notifications ciblées (anti-spam) : seules les décisions finales votées sont envoyées par e-mail ;
        // les étapes intermédiaires internes sont suivies via les pastilles d'action du portail.
        try {
            if (newStatus === 'VOTE_CONSEIL') {
                const convention = this.state.conventions.find(c => c.dossier_id === dossier.id);
                await window.CCMVR.NotificationService.notifyDossierVotedCouncil({
                    dossier,
                    structure,
                    convention,
                    montant,
                    delibRef: notes
                });
            }
        } catch (err) {
            console.warn('[Store] Erreur envoi notification workflow :', err);
        }
    },

    async archiveOrDeleteDossier(dossierId, motif = '') {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId);
        if (!d) throw new Error('Dossier introuvable');
        if (d.statut_workflow === 'VALIDE_COMMISSION' || d.statut_workflow === 'VOTE_CONSEIL') {
            throw new Error('Interdiction juridique : un dossier validé en commission ou voté au Conseil communautaire ne peut pas être supprimé pour préserver la traçabilité des actes publics.');
        }

        const historyEntry = {
            date: new Date().toISOString(),
            acteur: this.currentUser?.nom || this.currentUser?.email || 'Contrôleur de Gestion',
            role: this.currentUser?.role || 'admin',
            etape: 'ARCHIVE_ANNULATION',
            montant: 0,
            commentaire: motif || 'Dossier annulé et archivé par le Contrôle de Gestion'
        };

        return await this.updateDossierInstruction(dossierId, {
            statut_workflow: 'ARCHIVE',
            notes_internes_cdg: motif || 'Annulé et archivé par le CDG',
            nouvelle_etape_historique: historyEntry
        });
    },

    async deleteStructureAndRelatedData(structId) {
        throw new Error('Conformément aux règles de conservation CCMVR, les données d\'une association (SIRET/SIREN, dossiers, conventions) sont conservées même si ses comptes sont révoqués. Pour une purge définitive, intervenez directement dans Supabase.');
    },

    // Suppression intégrale d'un dossier (et de tous ses actes/conventions) par le CDG (pour purge des tests)
    async deleteDossierAndRelatedData(dossierId) {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId || (x.code_hex && x.code_hex === dossierId));
        const resolvedId = d ? d.id : dossierId;
        const codeHex = d ? d.code_hex : (typeof dossierId === 'string' && dossierId.length <= 10 ? dossierId : null);
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

        // 1. Suppression dans Supabase
        if (this.supabase) {
            if (this.currentUser?.role === 'association') {
                if (!isUuid(resolvedId)) throw new Error('Identifiant de brouillon invalide.');
                const { error: rpcErr } = await this.supabase.rpc('ccmvr_asso_delete_draft_dossier', { p_dossier_id: resolvedId });
                if (rpcErr) throw new Error(rpcErr.message || 'Impossible de supprimer ce brouillon.');
            } else {
                try {
                    // Repérer les conventions mères liées à ce dossier
                    const convsToPurge = this.state.conventions.filter(c =>
                        c.dossier_id === resolvedId || (c.code_hex && c.code_hex === codeHex)
                    );

                    // 1.1 Supprimer les avenants enfants rattachés par code_hex (ex: #HEX-AV%)
                    if (codeHex) {
                        await this.supabase.from('conventions').delete().like('code_hex', `${codeHex}-AV%`);
                    }
                    for (const c of convsToPurge) {
                        if (c.code_hex && c.code_hex !== codeHex) {
                            await this.supabase.from('conventions').delete().like('code_hex', `${c.code_hex}-AV%`);
                        }
                    }

                    // 1.2 Supprimer les conventions par dossier_id ET par code_hex
                    if (isUuid(resolvedId)) {
                        await this.supabase.from('conventions').delete().eq('dossier_id', resolvedId);
                    }
                    if (codeHex) {
                        await this.supabase.from('conventions').delete().eq('code_hex', codeHex);
                    }

                    // 1.3 Supprimer justificatifs, budgets, prestations et valeurs critères
                    if (isUuid(resolvedId)) {
                        await this.supabase.from('justificatifs_dossiers').delete().eq('dossier_id', resolvedId);
                        await this.supabase.from('prestations_nature_consommees').delete().eq('dossier_id', resolvedId);
                        await this.supabase.from('budgets_exercices').delete().eq('dossier_id', resolvedId);
                        await this.supabase.from('valeurs_criteres').delete().eq('dossier_id', resolvedId);
                        const { error: dErr } = await this.supabase.from('dossiers_subventions').delete().eq('id', resolvedId);
                        if (dErr) throw new Error(dErr.message || 'Échec de suppression du dossier.');
                    }
                    if (codeHex) {
                        await this.supabase.from('dossiers_subventions').delete().eq('code_hex', codeHex);
                    }
                } catch (err) {
                    console.warn('Supabase delete dossier exception :', err);
                    throw err;
                }
            }
        }
        this.state.justificatifs_dossiers = (this.state.justificatifs_dossiers || []).filter(j => j.dossier_id !== resolvedId);

        // 2. Nettoyage mémoire et localStorage des conventions, avenants et documents associés
        const convIdsToDelete = new Set();
        this.state.conventions.forEach(c => {
            if (c.dossier_id === resolvedId || (c.code_hex && c.code_hex === codeHex)) {
                convIdsToDelete.add(c.id);
            }
        });
        this.state.conventions.forEach(c => {
            if (c.parent_convention_id && convIdsToDelete.has(c.parent_convention_id)) {
                convIdsToDelete.add(c.id);
            }
        });

        convIdsToDelete.forEach(cid => {
            localStorage.removeItem(`ccmvr_scan_conv_${cid}`);
            localStorage.removeItem(`ccmvr_custom_meta_conv_${cid}`);
            localStorage.removeItem(`ccmvr_scan_data_${cid}`);
        });

        this.state.conventions = this.state.conventions.filter(c => !convIdsToDelete.has(c.id));
        this.state.budgets_exercices = this.state.budgets_exercices.filter(b => b.dossier_id !== resolvedId);
        this.state.valeurs_criteres = this.state.valeurs_criteres.filter(v => v.dossier_id !== resolvedId);
        this.state.prestations_nature_consommees = (this.state.prestations_nature_consommees || []).filter(p => p.dossier_id !== resolvedId);
        this.state.dossiers_subventions = this.state.dossiers_subventions.filter(x => x.id !== resolvedId && (codeHex ? x.code_hex !== codeHex : true));

        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));
        localStorage.setItem('ccmvr_custom_budgets', JSON.stringify(this.state.budgets_exercices));
        localStorage.setItem('ccmvr_custom_valeurs_criteres', JSON.stringify(this.state.valeurs_criteres));
        localStorage.setItem('ccmvr_prestations_nature_consommees', JSON.stringify(this.state.prestations_nature_consommees));

        return true;
    },

    async renameStructureUsage(structId, nomDusage) {
        const cleanName = (nomDusage || '').trim();
        if (!structId) throw new Error('Identifiant de structure manquant.');
        if (!cleanName) throw new Error('Le nom d\'usage ne peut pas être vide.');

        let finalName = cleanName.slice(0, 180);
        if (this.supabase) {
            const { data, error } = await this.supabase.rpc('ccmvr_staff_rename_structure_usage', {
                p_structure_id: structId,
                p_nom_dusage: finalName
            });
            if (error) {
                throw new Error(error.message || 'Impossible de renommer la structure.');
            }
            if (data?.nom_dusage) finalName = data.nom_dusage;
        }

        const idx = this.state.structures.findIndex(x => x.id === structId);
        if (idx >= 0) {
            this.state.structures[idx] = { ...this.state.structures[idx], nom_dusage: finalName };
            this.persistCustomStructures();
        }
        return finalName;
    },
});
