// ==============================================================================
// EXTENSION STORE CCMVR : CONVENTIONS, AVENANTS, SIGNATURES SES & SOCLES
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Store = Object.assign(window.CCMVR.Store || {}, {
    normalizeConventionTypeCode(rawType) {
        if (!rawType) return 'COM_OBJECTIFS';
        const t = String(rawType).toUpperCase();
        if (t === 'AVENANT') return 'AVENANT';
        if (t === 'CPO_PLURIANNUELLE' || t === 'SUBVENTION_ANNUELLE' || t === 'COM_OBJECTIFS') return 'COM_OBJECTIFS';
        if (t === 'AOT_LOCAUX' || t === 'CONV_LOCAUX') return 'CONV_LOCAUX';
        if (t === 'CONV_MINIBUS' || t === 'CONV_PERSONNEL' || t === 'HORS_CADRE') return t;
        return 'COM_OBJECTIFS';
    },

    getConventionCustomMeta(convOrId) {
        if (!convOrId) return {};
        if (typeof convOrId === 'object' && convOrId.custom_meta && typeof convOrId.custom_meta === 'object' && Object.keys(convOrId.custom_meta).length > 0) {
            return convOrId.custom_meta;
        }
        const dict = this.state.conventions_custom_meta || {};
        if (typeof convOrId === 'string') {
            return dict[convOrId] || {};
        }
        return dict[convOrId.id] || dict[convOrId.code_hex] || {};
    },

    async saveConventionCustomMeta(convId, codeHex, metaObj) {
        if (!this.state.conventions_custom_meta) this.state.conventions_custom_meta = {};
        if (convId) this.state.conventions_custom_meta[convId] = metaObj;
        if (codeHex) this.state.conventions_custom_meta[codeHex] = metaObj;
        localStorage.setItem('ccmvr_conventions_custom_meta', JSON.stringify(this.state.conventions_custom_meta));
        if (this.supabase && convId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(convId))) {
            try {
                const { error } = await this.supabase
                    .from('conventions')
                    .update({ custom_meta: metaObj })
                    .eq('id', convId);
                if (error) console.warn('[Supabase] saveConventionCustomMeta:', error.message);
            } catch (err) {
                console.warn('[Supabase] saveConventionCustomMeta exception:', err);
            }
        }
        return metaObj;
    },

    getEnrichedConventions() {
        const typesMap = window.CCMVR.CONFIG.TYPES_CONVENTIONS || {};
        return this.state.conventions.map(c => {
            const structure = this.state.structures.find(s => s.id === c.structure_id) || {};
            const pole = this.state.poles.find(p => p.id === c.pole_id) || {};
            const dossier = this.state.dossiers_subventions.find(d => d.id === c.dossier_id) || null;
            const progress = window.CCMVR.FinanceEngine.calculateContractProgress(c.date_debut, c.date_fin);
            const customMeta = this.getConventionCustomMeta(c);
            const normType = this.normalizeConventionTypeCode(customMeta.type_code || c.type_convention);
            const typeInfo = typesMap[normType] || typesMap.COM_OBJECTIFS || {
                code: normType,
                label: c.type_convention,
                shortLabel: c.type_convention,
                badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
                socleCommunVerrouille: normType !== 'HORS_CADRE',
                visaCdgHorsCadre: normType === 'HORS_CADRE'
            };
            const isHorsCadre = normType === 'HORS_CADRE';
            const visaCdgHorsCadrePending = isHorsCadre && !c.visa_cdg_valide && (c.statut_signature === 'ATTENTE_VISA_CDG' || (!customMeta.visa_cdg_valide && c.statut_signature !== 'VALIDE'));
            const intitule = customMeta.intitule || customMeta.objet_specifique || c.nom_fichier_docx || dossier?.intitule_projet || typeInfo.label;
            const scanSignePres = c.scan_storage_path || c.scan_signe_nom || localStorage.getItem(`ccmvr_scan_conv_${c.id}`);

            const isSignePresidente = Boolean(
                c.isSignePresidente ||
                c.statut_signature === 'SIGNE_CCMVR' ||
                scanSignePres ||
                (c.statut_signature === 'VALIDE' && (c.date_signature_ccmvr || scanSignePres)) ||
                (c.audit_signature_ccmvr && c.date_signature_ccmvr)
            );
            const isSigneAsso = Boolean(
                c.statut_signature === 'SIGNE_ASSO' ||
                (c.statut_signature === 'VALIDE' && (c.date_signature_asso || c.audit_signature_asso)) ||
                (c.audit_signature_asso && c.date_signature_asso)
            );
            const isTransmisAsso = Boolean(
                c.transmis_asso ||
                customMeta.transmis_asso ||
                c.statut_signature === 'TRANSMIS_ASSO' ||
                c.statut_signature === 'SIGNE_ASSO' ||
                c.statut_signature === 'VALIDE'
            );

            const isAvenant = Boolean(c.is_avenant || c.parent_convention_id || normType === 'AVENANT');
            const parentConvention = isAvenant && c.parent_convention_id
                ? this.state.conventions.find(p => p.id === c.parent_convention_id)
                : null;
            const soumisVisaCdg = Boolean(c.soumis_visa_cdg || customMeta.soumis_visa_cdg);
            const isViseCdg = Boolean(c.visa_cdg_valide || c.statut_visa_cdg === 'VISE_CDG' || customMeta.statut_visa_cdg === 'VISE_CDG');
            const visaCdgAvenantPending = isAvenant && soumisVisaCdg && !isViseCdg && c.statut_signature !== 'VALIDE';

            return {
                ...c,
                structure,
                pole,
                dossier,
                progress,
                normType,
                typeInfo,
                customMeta,
                isHorsCadre,
                visaCdgHorsCadrePending,
                intitule,
                isTransmisAsso,
                isSignePresidente,
                isSigneAsso,
                isAvenant,
                parentConvention,
                soumisVisaCdg,
                isViseCdg,
                visaCdgAvenantPending,
                numeroAvenant: c.numero_avenant || 1
            };
        });
    },

    // Calcule si un dossier dépasse le seuil légal de 23 000 € (soit par son montant, soit par cumul annuel sur l'exercice)
    getAvenantsForConvention(parentConvId) {
        if (!parentConvId) return [];
        return (this.state.conventions || []).filter(c =>
            c.parent_convention_id === parentConvId ||
            (c.is_avenant && (c.parent_convention_id === parentConvId || (c.code_hex && c.code_hex.startsWith(parentConvId))))
        );
    },

    async createAvenant(payload) {
        const parentConv = this.state.conventions.find(c => c.id === payload.parent_convention_id) ||
                           this.getEnrichedConventions().find(c => c.id === payload.parent_convention_id);
        if (!parentConv) throw new Error("Convention d'origine introuvable pour rattacher l'avenant.");

        const existingAvenants = this.getAvenantsForConvention(parentConv.id);
        if (existingAvenants.length >= 3) {
            throw new Error("Limite contractuelle atteinte (Art. 11 du Socle Commun) : 3 avenants maximum par convention.");
        }
        const numeroAvenant = existingAvenants.length + 1;
        const annee = Number(payload.annee) || Number(parentConv.annee) || this.activeMillesime || 2027;
        const codeHex = `${parentConv.code_hex}-AV${numeroAvenant}`;

        const montantInitial = parseFloat(payload.montant_initial !== undefined ? payload.montant_initial : (parentConv.montant || parentConv.montant_vote || 0)) || 0;
        const montantDelta = parseFloat(payload.montant_delta) || 0;
        const montantNouveau = parseFloat(payload.montant_nouveau !== undefined ? payload.montant_nouveau : (montantInitial + montantDelta)) || 0;

        // Contrôle du seuil légal de 23 000 € (cumul annuel de la structure)
        const cumulStructure = this.getCumulAnnuelStructure(parentConv.structure_id, annee, montantDelta);
        const isOver23k = cumulStructure >= 23000;
        const isAdmin = this.currentUser?.role === 'admin';

        const avenantRow = {
            id: 'conv-av-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
            parent_convention_id: parentConv.id,
            is_avenant: true,
            numero_avenant: numeroAvenant,
            code_hex: codeHex,
            structure_id: parentConv.structure_id,
            pole_id: parentConv.pole_id,
            dossier_id: parentConv.dossier_id,
            type_convention: 'AVENANT',
            annee: annee,
            date_debut: parentConv.date_debut,
            date_fin: payload.date_fin || parentConv.date_fin,
            montant_initial: montantInitial,
            montant_delta: montantDelta,
            montant_nouveau: montantNouveau,
            montant: montantNouveau,
            cumul_annuel_calcule: cumulStructure,
            soumis_visa_cdg: isOver23k,
            statut_visa_cdg: isOver23k ? (isAdmin ? 'VISE_CDG' : 'ATTENTE_VISA_CDG') : 'NON_SOUMIS',
            date_visa_cdg: (isOver23k && isAdmin) ? new Date().toISOString() : null,
            statut_signature: (isOver23k && !isAdmin) ? 'ATTENTE_VISA_CDG' : 'EN_ATTENTE',
            transmis_asso: false,
            objet_avenant: payload.objet_avenant || `Avenant n° ${numeroAvenant} à la convention #${parentConv.code_hex}`,
            articles: Array.isArray(payload.articles) && payload.articles.length > 0 ? payload.articles : (window.CCMVR.CONFIG.AVENANT_MODELE_DEFAUT?.articles || []),
            created_at: new Date().toISOString()
        };

        let savedAv = null;
        if (this.supabase && parentConv.structure_id && parentConv.pole_id) {
            try {
                const isStructUuid = typeof parentConv.structure_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentConv.structure_id);
                const isDossierUuid = typeof parentConv.dossier_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentConv.dossier_id);
                const isParentUuid = typeof parentConv.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentConv.id);
                if (isStructUuid) {
                    const sbAvRowBase = {
                        code_hex: codeHex,
                        structure_id: parentConv.structure_id,
                        dossier_id: isDossierUuid ? parentConv.dossier_id : null,
                        pole_id: parentConv.pole_id,
                        type_convention: 'AVENANT',
                        date_debut: parentConv.date_debut || `${annee}-01-01`,
                        date_fin: payload.date_fin || parentConv.date_fin || `${annee}-12-31`,
                        duree_mois: 12,
                        statut_signature: (isOver23k && !isAdmin) ? 'ATTENTE_VISA_CDG' : 'EN_ATTENTE',
                        nom_fichier_docx: (avenantRow.objet_avenant || 'Avenant').slice(0, 250)
                    };
                    const sbAvRowFull = {
                        ...sbAvRowBase,
                        parent_convention_id: isParentUuid ? parentConv.id : null,
                        montant_delta: montantDelta,
                        montant_nouveau: montantNouveau
                    };
                    let { data, error } = await this.supabase.from('conventions').insert(sbAvRowFull).select().single();
                    if (error) {
                        console.warn('[Supabase] Insertion avenant avec colonnes étendues échouée, repli schéma standard :', error.message);
                        ({ data, error } = await this.supabase.from('conventions').insert(sbAvRowBase).select().single());
                    }
                    if (error) throw new Error(error.message || 'Échec de création de l\'avenant dans Supabase.');
                    if (data) savedAv = data;
                }
            } catch (err) {
                throw new Error(err?.message || 'Échec de création de l\'avenant dans Supabase.');
            }
        }
        if (savedAv) {
            avenantRow.id = savedAv.id;
        }

        this.state.conventions.unshift(avenantRow);
        await this.saveConventionCustomMeta(avenantRow.id, avenantRow.code_hex, {
            type_code: 'AVENANT',
            is_avenant: true,
            parent_convention_id: parentConv.id,
            numero_avenant: numeroAvenant,
            objet_specifique: avenantRow.objet_avenant,
            montant_initial: montantInitial,
            montant_delta: montantDelta,
            montant_nouveau: montantNouveau,
            soumis_visa_cdg: isOver23k,
            statut_visa_cdg: avenantRow.statut_visa_cdg,
            date_visa_cdg: avenantRow.date_visa_cdg,
            articles_corps: avenantRow.articles
        });

        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return avenantRow;
    },

    async visaCdgAvenant(avenantId) {
        const av = this.state.conventions.find(c => c.id === avenantId);
        if (!av) throw new Error("Avenant introuvable.");

        const dateIso = new Date().toISOString();
        av.statut_visa_cdg = 'VISE_CDG';
        av.visa_cdg_valide = true;
        av.date_visa_cdg = dateIso;
        av.vise_par = this.currentUser?.nom || 'Contrôle de Gestion CCMVR';
        if (av.statut_signature === 'ATTENTE_VISA_CDG') {
            av.statut_signature = 'EN_ATTENTE';
        }

        const meta = this.getConventionCustomMeta(av);
        meta.statut_visa_cdg = 'VISE_CDG';
        meta.date_visa_cdg = dateIso;
        meta.visa_cdg_valide = true;
        av.custom_meta = meta;

        if (this.supabase && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(av.id))) {
            const { data, error } = await this.supabase
                .from('conventions')
                .update({
                    statut_signature: av.statut_signature,
                    visa_cdg_valide: true,
                    date_visa_cdg: dateIso,
                    custom_meta: meta
                })
                .eq('id', av.id)
                .select()
                .single();
            if (error) throw new Error(error.message);
            if (data) Object.assign(av, data);
        }

        this.saveConventionCustomMeta(av.id, av.code_hex, meta);
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return av;
    },

    async ensureConventionForVotedDossier(dossier) {
        const existing = this.state.conventions.find(
            c => c.dossier_id === dossier.id && this.normalizeConventionTypeCode(c.type_convention) === 'COM_OBJECTIFS'
        );
        if (existing) return existing;

        const fin = window.CCMVR.FinanceEngine;
        const montant = parseFloat(dossier.montant_vote || dossier.montant_propose_pole || dossier.montant_demande) || 0;
        const isPluriannuelle = this.isDossierSoumisCdg(dossier) || montant >= 23000;
        const annee = Number(dossier.annee) || 2027;
        const dureeAnnees = isPluriannuelle ? 3 : 1;
        const struct = this.state.structures.find(s => s.id === dossier.structure_id);
        const pole = this.state.poles.find(p => p.id === dossier.pole_id);
        const cleanNom = (struct?.nom_dusage || struct?.nom_officiel || 'ASSO').replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
        const codeHexUsed = this.state.conventions.some(c => c.code_hex === dossier.code_hex);
        const codeHex = codeHexUsed ? fin.generateHexId() : dossier.code_hex;

        const convRow = {
            code_hex: codeHex,
            structure_id: dossier.structure_id,
            dossier_id: dossier.id,
            pole_id: dossier.pole_id,
            type_convention: 'COM_OBJECTIFS',
            date_debut: `${annee}-01-01`,
            date_fin: `${annee + dureeAnnees - 1}-12-31`,
            duree_mois: dureeAnnees * 12,
            statut_signature: 'ATTENTE_TRANSMISSION',
            date_signature_asso: null,
            date_signature_ccmvr: null,
            nom_fichier_docx: dossier.intitule_projet || 'Convention d\'Objectifs et de Moyens',
            nom_fichier_pdf: `${annee}_${pole?.code || 'CCMVR'}_${struct?.siret || '000'}_${cleanNom}_${codeHex}.pdf`
        };

        let saved = null;
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('conventions')
                .insert(convRow)
                .select()
                .single();
            if (error) {
                throw new Error(error.message || 'Échec de génération de la convention dans Supabase.');
            }
            if (data) saved = data;
        }
        if (!saved) {
            saved = { id: 'conv-' + Date.now() + '-' + Math.floor(Math.random() * 1000), ...convRow };
        }

        const metaObj = {
            type_code: 'COM_OBJECTIFS',
            intitule: dossier.intitule_projet || 'Convention d\'Objectifs et de Moyens',
            montant_specifique: montant,
            date_vote_conseil: new Date().toISOString(),
            transmis_asso: false
        };
        this.saveConventionCustomMeta(saved.id, saved.code_hex, metaObj);

        this.state.conventions.unshift(saved);
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return saved;
    },

    // Alias de compatibilité
    async saveCustomConvention(payload) {
        return this.createOrUpdateCustomConvention(payload);
    },

    // Création ou édition d'une convention multi-type (COM, Minibus, Locaux, Personnel, ou Hors Cadre)
    async createOrUpdateCustomConvention(payload) {
        const fin = window.CCMVR.FinanceEngine;
        const struct = this.state.structures.find(s => s.id === payload.structure_id) || {};
        const pole = this.state.poles.find(p => p.id === payload.pole_id) || this.state.poles[0] || {};
        const normType = this.normalizeConventionTypeCode(payload.type_convention || payload.type_code);
        const isHorsCadre = normType === 'HORS_CADRE';
        const isAdmin = this.currentUser?.role === 'admin';
        const annee = payload.annee || this.activeMillesime || 2027;
        const cleanNom = (struct.nom_dusage || struct.nom_officiel || 'ASSO').replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
        const intituleText = payload.intitule || payload.objet_specifique || '';

        const start = new Date(payload.date_debut || `${annee}-01-01`);
        const end = new Date(payload.date_fin || `${annee}-12-31`);
        const dureeMois = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 30)));

        let savedConv = null;

        if (payload.id) {
            const existing = this.state.conventions.find(c => c.id === payload.id);
            const patchRow = {
                structure_id: payload.structure_id,
                dossier_id: payload.dossier_id || null,
                pole_id: payload.pole_id,
                type_convention: normType,
                date_debut: payload.date_debut,
                date_fin: payload.date_fin,
                duree_mois: dureeMois,
                nom_fichier_docx: intituleText.slice(0, 250)
            };
            if (isHorsCadre && !isAdmin && existing?.statut_signature !== 'VALIDE') {
                const oldMeta = this.getConventionCustomMeta(existing);
                if (!oldMeta.visa_cdg_valide) {
                    patchRow.statut_signature = 'ATTENTE_VISA_CDG';
                }
            }
            if (this.supabase) {
                const { data, error } = await this.supabase
                    .from('conventions')
                    .update(patchRow)
                    .eq('id', payload.id)
                    .select()
                    .single();
                if (error) throw new Error(error.message || 'Échec de mise à jour de la convention.');
                savedConv = data;
            }
            if (!savedConv) {
                savedConv = { ...(existing || {}), id: payload.id, ...patchRow };
            }
            const idx = this.state.conventions.findIndex(c => c.id === savedConv.id);
            if (idx >= 0) this.state.conventions[idx] = savedConv;
        } else {
            const codeHex = fin.generateHexId();
            const initialStatut = payload.statut_signature || ((isHorsCadre && !isAdmin) ? 'ATTENTE_VISA_CDG' : 'EN_ATTENTE');
            const convRow = {
                code_hex: codeHex,
                structure_id: payload.structure_id,
                dossier_id: payload.dossier_id || null,
                pole_id: payload.pole_id,
                type_convention: normType,
                date_debut: payload.date_debut || `${annee}-01-01`,
                date_fin: payload.date_fin || `${annee}-12-31`,
                duree_mois: dureeMois,
                statut_signature: initialStatut,
                date_signature_asso: null,
                date_signature_ccmvr: payload.date_signature_ccmvr || null,
                visa_cdg_valide: isHorsCadre ? isAdmin : true,
                date_visa_cdg: (isHorsCadre && isAdmin) ? new Date().toISOString() : null,
                nom_fichier_docx: intituleText.slice(0, 250),
                nom_fichier_pdf: `${annee}_${pole.code || 'CCMVR'}_${normType}_${cleanNom}_${codeHex}.pdf`
            };
            if (this.supabase) {
                const { data, error } = await this.supabase
                    .from('conventions')
                    .insert(convRow)
                    .select()
                    .single();
                if (error) throw new Error(error.message || 'Échec de création de la convention.');
                savedConv = data;
            }
            if (!savedConv) {
                savedConv = { id: 'conv-' + Date.now() + '-' + Math.floor(Math.random() * 1000), ...convRow };
            }
            this.state.conventions.unshift(savedConv);
        }

        // Sauvegarde de l'annexe personnalisée et/ou des articles Hors Cadre propres à cette convention
        const existingMeta = this.getConventionCustomMeta(savedConv);
        const clausesArr = payload.annexe_clauses || payload.clauses_specifiques || existingMeta.annexe_clauses || [];
        const visaOk = isHorsCadre ? (isAdmin ? true : Boolean(existingMeta.visa_cdg_valide)) : true;
        const metaObj = {
            ...existingMeta,
            type_code: normType,
            intitule: intituleText,
            objet_specifique: intituleText,
            prescriptions_specifiques: payload.prescriptions_specifiques || '',
            montant_specifique: payload.montant_specifique !== undefined ? Number(payload.montant_specifique) : existingMeta.montant_specifique,
            annexe_intitule: payload.annexe_intitule || '',
            annexe_clauses: clausesArr,
            clauses_specifiques: clausesArr,
            articles_corps: isHorsCadre ? (payload.articles_corps || []) : null,
            visa_cdg_valide: visaOk,
            statut_visa_cdg: visaOk ? 'VISE_CDG' : 'ATTENTE_VISA_CDG',
            date_visa_cdg: (isHorsCadre && isAdmin && !existingMeta.date_visa_cdg) ? new Date().toISOString() : (existingMeta.date_visa_cdg || null),
            updated_at: new Date().toISOString()
        };
        await this.saveConventionCustomMeta(savedConv.id, savedConv.code_hex, metaObj);
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));

        return savedConv;
    },

    async visaHorsCadreConvention(conventionId) {
        const conv = this.state.conventions.find(c => c.id === conventionId);
        if (!conv) return;
        const meta = this.getConventionCustomMeta(conv);
        const nowIso = new Date().toISOString();
        meta.visa_cdg_valide = true;
        meta.statut_visa_cdg = 'VISE_CDG';
        meta.date_visa_cdg = nowIso;
        meta.vise_par = this.currentUser?.nom || 'Contrôleur de Gestion CCMVR';
        await this.saveConventionCustomMeta(conv.id, conv.code_hex, meta);

        const nextStatus = conv.statut_signature === 'ATTENTE_VISA_CDG' ? 'EN_ATTENTE' : conv.statut_signature;
        let updated = { ...conv, statut_signature: nextStatus, visa_cdg_valide: true, date_visa_cdg: nowIso };
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('conventions')
                .update({ statut_signature: nextStatus, visa_cdg_valide: true, date_visa_cdg: nowIso })
                .eq('id', conventionId)
                .select()
                .single();
            if (error) throw new Error(error.message || 'Échec du visa CDG sur la convention.');
            if (data) updated = { ...data, custom_meta: meta };
        }
        const idx = this.state.conventions.findIndex(c => c.id === conventionId);
        if (idx >= 0) this.state.conventions[idx] = updated;
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return updated;
    },

    // Protection anti-suppression : les données métier liées au SIREN/SIRET ne sont jamais détruites depuis le portail.
    // Seule une suppression manuelle dans Supabase supprime réellement les données.
    async deleteConvention(convId) {
        if (!convId) return false;
        const conv = this.state.conventions.find(c => c.id === convId);
        const codeHex = conv?.code_hex;
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

        if (this.supabase) {
            try {
                // Supprimer les avenants enfants liés par leur code_hex (ex: #HEX-AV%)
                if (codeHex) {
                    await this.supabase.from('conventions').delete().like('code_hex', `${codeHex}-AV%`);
                    await this.supabase.from('conventions').delete().eq('code_hex', codeHex);
                }
                if (isUuid(convId)) {
                    await this.supabase.from('conventions').delete().eq('id', convId);
                }
            } catch (err) {
                console.warn('Supabase delete convention exception :', err);
            }
        }

        // Nettoyage mémoire de la convention et de ses avenants
        const idsToRemove = [convId];
        this.state.conventions.forEach(c => {
            if (c.parent_convention_id === convId) idsToRemove.push(c.id);
        });

        idsToRemove.forEach(id => {
            localStorage.removeItem(`ccmvr_scan_conv_${id}`);
            localStorage.removeItem(`ccmvr_custom_meta_conv_${id}`);
            localStorage.removeItem(`ccmvr_scan_data_${id}`);
        });

        this.state.conventions = this.state.conventions.filter(c => !idsToRemove.includes(c.id));
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return true;
    },

    // 8. Signature Numérique et Gestion des Conventions
    async signConvention(conventionId, signataireParty, auditTrail = null) {
        const conv = this.state.conventions.find(c => c.id === conventionId);
        if (!conv) return;

        const scanPres = conv.scan_signe_nom || localStorage.getItem(`ccmvr_scan_conv_${conv.id}`);
        const isPresSigned = Boolean(conv.date_signature_ccmvr || scanPres || conv.statut_signature === 'SIGNE_CCMVR' || (conv.statut_signature === 'VALIDE' && (conv.date_signature_ccmvr || scanPres)));
        const isAssoSigned = Boolean(conv.date_signature_asso || conv.audit_signature_asso || conv.statut_signature === 'SIGNE_ASSO' || (conv.statut_signature === 'VALIDE' && conv.date_signature_asso));

        let newStatus = conv.statut_signature;
        const patch = {};
        if (signataireParty === 'ASSO') {
            patch.date_signature_asso = new Date().toISOString();
            if (auditTrail) patch.audit_signature_asso = auditTrail;
            newStatus = isPresSigned ? 'VALIDE' : 'SIGNE_ASSO';
        } else {
            patch.date_signature_ccmvr = new Date().toISOString();
            if (auditTrail) patch.audit_signature_ccmvr = auditTrail;
            newStatus = isAssoSigned ? 'VALIDE' : 'SIGNE_CCMVR';
        }
        patch.statut_signature = newStatus;

        let updated = null;
        if (this.supabase) {
            let { data, error } = await this.supabase
                .from('conventions')
                .update(patch)
                .eq('id', conventionId)
                .select()
                .single();
            if (error) {
                console.warn('[Supabase] signConvention tentative étendue:', error);
                const minimalSignPatch = { statut_signature: patch.statut_signature };
                if (patch.date_signature_asso) minimalSignPatch.date_signature_asso = patch.date_signature_asso;
                if (patch.date_signature_ccmvr) minimalSignPatch.date_signature_ccmvr = patch.date_signature_ccmvr;
                const { data: fbData, error: fbErr } = await this.supabase
                    .from('conventions')
                    .update(minimalSignPatch)
                    .eq('id', conventionId)
                    .select()
                    .single();
                if (fbErr || !fbData) {
                    throw new Error(fbErr?.message || error.message || 'Échec de l\'enregistrement de la signature.');
                }
                updated = fbData;
            } else if (data) {
                updated = data;
            }
        }
        const idx = this.state.conventions.findIndex(c => c.id === conventionId);
        if (idx >= 0) {
            this.state.conventions[idx] = { ...this.state.conventions[idx], ...(updated || {}), ...patch };
            localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
            return this.state.conventions[idx];
        }
        return updated;
    },

    // Validation par le Pôle Métier de l'envoi de la convention à l'association (après Conseil et signature Présidente)
    async transmettreConventionAsso(conventionId) {
        const conv = this.state.conventions.find(c => c.id === conventionId);
        if (!conv) return null;

        const scanPres = conv.scan_signe_nom || localStorage.getItem(`ccmvr_scan_conv_${conv.id}`);
        const isPresSigned = Boolean(conv.statut_signature === 'SIGNE_CCMVR' || conv.statut_signature === 'VALIDE' || conv.date_signature_ccmvr || scanPres);

        // Si la présidente a déjà signé, le statut reste SIGNE_CCMVR (prêt pour signature asso) sinon TRANSMIS_ASSO
        const newStatus = isPresSigned ? 'SIGNE_CCMVR' : 'TRANSMIS_ASSO';
        const nowIso = new Date().toISOString();
        const patch = {
            statut_signature: newStatus,
            transmis_asso: true,
            date_transmission_asso: nowIso,
            transmis_par_agent: this.currentUser?.nom || this.currentUser?.email || 'Pôle Métier'
        };

        if (this.supabase) {
            const { error: trErr } = await this.supabase.from('conventions').update({ statut_signature: newStatus }).eq('id', conventionId);
            if (trErr) {
                throw new Error(trErr.message || 'Échec de la transmission de la convention.');
            }
        }

        const idx = this.state.conventions.findIndex(c => c.id === conventionId);
        const merged = { ...(this.state.conventions[idx] || conv), ...patch };
        if (idx >= 0) this.state.conventions[idx] = merged;

        const meta = this.getConventionCustomMeta(conv);
        await this.saveConventionCustomMeta(conv.id, conv.code_hex, {
            ...meta,
            transmis_asso: true,
            date_transmission_asso: nowIso
        });

        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return merged;
    },

    // Gestion modulaire des Socles Juridiques Institutionnels par Type de Convention (Réservé Contrôle de Gestion)
    getSocleCommunArticles(typeCode = 'COM_OBJECTIFS') {
        const normType = this.normalizeConventionTypeCode(typeCode);
        if (this.state.socles_communs && Array.isArray(this.state.socles_communs[normType]) && this.state.socles_communs[normType].length > 0) {
            return JSON.parse(JSON.stringify(this.state.socles_communs[normType]));
        }
        const cfgSocles = window.CCMVR.CONFIG.SOCLES_COMMUNS_PAR_TYPE;
        if (cfgSocles && Array.isArray(cfgSocles[normType]) && cfgSocles[normType].length > 0) {
            return JSON.parse(JSON.stringify(cfgSocles[normType]));
        }
        if (normType === 'COM_OBJECTIFS' && Array.isArray(this.state.tronc_commun_articles) && this.state.tronc_commun_articles.length > 0) {
            return JSON.parse(JSON.stringify(this.state.tronc_commun_articles));
        }
        return [];
    },

    async saveSocleCommunArticles(typeCode, articlesArray) {
        const normType = this.normalizeConventionTypeCode(typeCode);
        if (!this.state.socles_communs) this.state.socles_communs = {};
        this.state.socles_communs[normType] = JSON.parse(JSON.stringify(articlesArray));
        localStorage.setItem('ccmvr_socles_communs', JSON.stringify(this.state.socles_communs));

        if (normType === 'COM_OBJECTIFS') {
            this.state.tronc_commun_articles = JSON.parse(JSON.stringify(articlesArray));
            localStorage.setItem('ccmvr_tronc_commun', JSON.stringify(articlesArray));
        }

        // Sauvegarde immédiate dans Supabase pour répercussion instantanée multi-postes
        if (this.supabase) {
            // 1. Essai table conventions_socles si existante
            try {
                await this.supabase.from('conventions_socles').upsert({
                    id: normType,
                    type_code: normType,
                    libelle: 'Socle Juridique ' + normType,
                    articles: articlesArray,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'id' });
            } catch (_) {}

            // 2. Persistance universelle dans criteres_metiers (_SYS_SOCLES_CONFIG)
            try {
                const cdgPole = (this.state.poles || []).find(p => p.code === 'CDG') || (this.state.poles || [])[0];
                const poleId = cdgPole?.id;
                if (!poleId) throw new Error('Aucun pôle disponible pour enregistrer _SYS_SOCLES_CONFIG.');
                const existingConfig = (this.state.criteres_metiers || []).find(c => c.code_variable === '_SYS_SOCLES_CONFIG');
                const payload = {
                    pole_id: poleId,
                    annee_millesime: 9999,
                    libelle: 'Configuration Socles Juridiques (CDG Sync)',
                    code_variable: '_SYS_SOCLES_CONFIG',
                    type_donnee: 'text',
                    est_obligatoire: true,
                    aide_saisie: JSON.stringify(this.state.socles_communs),
                    ordre_affichage: 9999
                };
                if (existingConfig && existingConfig.id) {
                    await this.supabase.from('criteres_metiers').update(payload).eq('id', existingConfig.id);
                    existingConfig.aide_saisie = payload.aide_saisie;
                } else {
                    const { data: newRow } = await this.supabase.from('criteres_metiers').insert(payload).select().single();
                    if (newRow) {
                        if (!this.state.criteres_metiers) this.state.criteres_metiers = [];
                        this.state.criteres_metiers.push(newRow);
                    }
                }
            } catch (errSync) {
                console.warn('[CCMVR] Erreur synchronisation Supabase socles :', errSync);
            }
        }
    },

    async resetSocleCommunArticles(typeCode) {
        const normType = this.normalizeConventionTypeCode(typeCode);
        const cfgSocles = window.CCMVR.CONFIG.SOCLES_COMMUNS_PAR_TYPE;
        let defaultArticles = [];
        if (cfgSocles && Array.isArray(cfgSocles[normType])) {
            defaultArticles = JSON.parse(JSON.stringify(cfgSocles[normType]));
        } else if (normType === 'COM_OBJECTIFS') {
            defaultArticles = JSON.parse(JSON.stringify(window.CCMVR.CONFIG.TRONC_COMMUN_ARTICLES || []));
        }
        await this.saveSocleCommunArticles(typeCode, defaultArticles);
        return defaultArticles;
    },


    getTroncCommunArticles() {
        return this.getSocleCommunArticles('COM_OBJECTIFS');
    },


    // Récupère le modèle d'Annexe (ou d'articles Hors Cadre) pour un Pôle et un Type de convention donné
    getPoleAnnexeTemplate(poleCode, convType = 'COM_OBJECTIFS') {
        const normType = this.normalizeConventionTypeCode(convType);
        const key = normType === 'COM_OBJECTIFS' ? poleCode : `${poleCode}__${normType}`;
        if (this.state.annexes_poles_modeles && this.state.annexes_poles_modeles[key]) {
            return JSON.parse(JSON.stringify(this.state.annexes_poles_modeles[key]));
        }
        if (normType === 'COM_OBJECTIFS') {
            const def = (window.CCMVR.CONFIG.ANNEXES_POLES_MODELES && window.CCMVR.CONFIG.ANNEXES_POLES_MODELES[poleCode])
                || window.CCMVR.CONFIG.ANNEXES_POLES_MODELES.SPORT;
            return JSON.parse(JSON.stringify(def));
        }
        const typeDef = (window.CCMVR.CONFIG.ANNEXES_PAR_TYPE_DEFAUT && window.CCMVR.CONFIG.ANNEXES_PAR_TYPE_DEFAUT[normType])
            || { intitule: `Annexe Métier (${poleCode})`, clauses: [] };
        return JSON.parse(JSON.stringify(typeDef));
    },

    savePoleAnnexeTemplate(poleCode, templateObj, convType = 'COM_OBJECTIFS') {
        if (!this.state.annexes_poles_modeles) this.state.annexes_poles_modeles = {};
        const normType = this.normalizeConventionTypeCode(convType);
        const key = normType === 'COM_OBJECTIFS' ? poleCode : `${poleCode}__${normType}`;
        this.state.annexes_poles_modeles[key] = templateObj;
        localStorage.setItem('ccmvr_annexes_poles', JSON.stringify(this.state.annexes_poles_modeles));
    },

    // --- GESTION DES DEMANDES D'AVANCE (25 % SUBVENTION N-1) ---
    getAvanceCampagneConfig(annee = null) {
        const y = Number(annee || this.activeMillesime || new Date().getFullYear());
        const found = (this.state.avances_campagnes_config || []).find(c => Number(c.annee) === y);
        return found || {
            annee: y,
            actif: false,
            date_ouverture: `${y}-01-01`,
            date_cloture: `${y}-01-31`,
            taux_avance: 25,
            mois_paiement_prevu: 'Mars',
            message_associations: 'Vous pouvez solliciter une avance de trésorerie de 25 % sur la base de votre subvention N-1 conventionnée, versée en mars.'
        };
    },

    isAvanceCampagneOpen(annee = null) {
        const cfg = this.getAvanceCampagneConfig(annee);
        if (!cfg || !cfg.actif) return false;
        const today = new Date().toISOString().slice(0, 10);
        return (!cfg.date_ouverture || today >= cfg.date_ouverture) && (!cfg.date_cloture || today <= cfg.date_cloture);
    },

    async saveAvanceCampagneConfig(payload) {
        const y = Number(payload?.annee || this.activeMillesime || new Date().getFullYear());
        const row = {
            annee: y,
            actif: Boolean(payload?.actif),
            date_ouverture: payload?.date_ouverture || `${y}-01-01`,
            date_cloture: payload?.date_cloture || `${y}-01-31`,
            taux_avance: Number(payload?.taux_avance) > 0 ? Number(payload.taux_avance) : 25,
            mois_paiement_prevu: (payload?.mois_paiement_prevu || 'Mars').trim(),
            message_associations: (payload?.message_associations || '').trim(),
            updated_at: new Date().toISOString()
        };
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('avances_campagnes_config')
                .upsert(row, { onConflict: 'annee' })
                .select()
                .single();
            if (error) throw new Error(error.message || 'Échec de sauvegarde de la configuration des avances.');
            if (data) Object.assign(row, data);
        }
        if (!Array.isArray(this.state.avances_campagnes_config)) this.state.avances_campagnes_config = [];
        const idx = this.state.avances_campagnes_config.findIndex(c => Number(c.annee) === y);
        if (idx >= 0) this.state.avances_campagnes_config[idx] = row;
        else this.state.avances_campagnes_config.unshift(row);
        return row;
    },

    getConventionBaseAmountN1(conv) {
        if (!conv) return 0;
        const d = conv.dossier || (conv.dossier_id ? (this.state.dossiers_subventions || []).find(x => x.id === conv.dossier_id) : null);
        const meta = conv.customMeta || this.getConventionCustomMeta(conv) || {};
        const raw = d?.montant_vote ?? d?.montant_propose_pole ?? d?.montant_demande ?? conv.montant_nouveau ?? meta.montant ?? 0;
        const n = Number(raw);
        return Number.isFinite(n) && n > 0 ? n : 0;
    },

    isConventionEligibleForAvance(conv) {
        if (!conv) return false;
        const isSigned22 = conv.statut_signature === 'VALIDE' || (conv.isSignePresidente && conv.isSigneAsso);
        if (!isSigned22) return false;
        if (conv.is_avenant || String(conv.type_convention || '').toUpperCase() === 'AVENANT') return false;
        const normType = String(conv.normType || conv.type_convention || '').toUpperCase();
        if (/(MINIBUS|LOCAUX|PERSONNEL|MATERIEL|NATURE)/.test(normType)) return false;
        return this.getConventionBaseAmountN1(conv) > 0;
    },

    getDemandeAvanceForConvention(convId, annee = null) {
        const y = Number(annee || this.activeMillesime || new Date().getFullYear());
        return (this.state.demandes_avances || []).find(a => a.convention_id === convId && Number(a.annee) === y) || null;
    },

    async requestConventionAvance(convId, annee = null) {
        const y = Number(annee || this.activeMillesime || new Date().getFullYear());
        if (!this.supabase) throw new Error('Connexion Supabase requise pour déposer une demande d\'avance.');
        const { data, error } = await this.supabase.rpc('ccmvr_asso_demander_avance', {
            p_convention_id: convId,
            p_annee: y
        });
        if (error) throw new Error(error.message || 'Impossible d\'enregistrer la demande d\'avance.');
        if (data) {
            if (!Array.isArray(this.state.demandes_avances)) this.state.demandes_avances = [];
            const idx = this.state.demandes_avances.findIndex(a => a.id === data.id);
            if (idx >= 0) this.state.demandes_avances[idx] = data;
            else this.state.demandes_avances.unshift(data);
        }
        return data;
    },

    async updateDemandeAvanceStatut(id, statut, notesCdg = undefined, datePaiement = undefined) {
        if (!id || !statut) return null;
        const patch = { statut, updated_at: new Date().toISOString() };
        if (notesCdg !== undefined) patch.notes_cdg = notesCdg;
        if (statut === 'PAYEE') {
            patch.date_paiement = datePaiement || new Date().toISOString().slice(0, 10);
        } else if (datePaiement !== undefined) {
            patch.date_paiement = datePaiement;
        }
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('demandes_avances')
                .update(patch)
                .eq('id', id)
                .select()
                .single();
            if (error) throw new Error(error.message || 'Échec de mise à jour de la demande d\'avance.');
            if (data) {
                const idx = (this.state.demandes_avances || []).findIndex(a => a.id === id);
                if (idx >= 0) this.state.demandes_avances[idx] = data;
                return data;
            }
        }
        return null;
    },
});
