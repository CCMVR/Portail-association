// ==============================================================================
// EXTENSION STORE CCMVR : CRITÈRES PÔLES & PIÈCES JUSTIFICATIVES (STORAGE)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Store = Object.assign(window.CCMVR.Store || {}, {
    // 6. Gestion des Critères Métiers Dynamiques par Pôle
    async addCritereMetier(payload) {
        const { data, error } = await this.supabase
            .from('criteres_metiers')
            .insert(payload)
            .select()
            .single();
        if (error) throw error;
        this.state.criteres_metiers.push(data);
        return data;
    },

    async deleteCritereMetier(critereId) {
        if (!critereId) return;
        if (this.supabase) {
            try {
                await this.supabase
                    .from('criteres_metiers')
                    .delete()
                    .eq('id', critereId);
            } catch (err) {
                console.warn('Supabase delete critere exception :', err);
            }
        }
        this.state.criteres_metiers = this.state.criteres_metiers.filter(c => c.id !== critereId);
        localStorage.setItem('ccmvr_custom_criteres', JSON.stringify(this.state.criteres_metiers));
    },

    savePoleFormula(poleCode, expression, description, forfaitSocle = 0, weights = {}) {
        const existing = this.getPoleFormula(poleCode);
        this.state.formules_poles[poleCode] = {
            ...existing,
            expression,
            description,
            forfait_socle: Number(forfaitSocle) || 0,
            weights: { ...(existing.weights || {}), ...(weights || {}) }
        };
        localStorage.setItem('ccmvr_formules_poles', JSON.stringify(this.state.formules_poles));
    },

    getPoleFormula(poleCode) {
        const def = window.CCMVR.CONFIG.FORMULES_POLES[poleCode] || { forfait_socle: 0, weights: {}, expression: '0', description: 'Aucune formule configurée' };
        const saved = this.state.formules_poles[poleCode] || {};
        return {
            ...def,
            ...saved,
            forfait_socle: saved.forfait_socle !== undefined ? saved.forfait_socle : (def.forfait_socle || 0),
            weights: { ...(def.weights || {}), ...(saved.weights || {}) }
        };
    },

    // =========================================================================
    // GESTION DES CATÉGORIES / DISPOSITIFS ET GRILLES PAR PÔLE MÉTIER
    // =========================================================================

    getPoleCategories(poleCode) {
        if (!poleCode) return [];
        let categories = [];
        try {
            const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
            if (savedCustom && savedCustom[poleCode]) {
                const poleData = savedCustom[poleCode];
                if (Array.isArray(poleData.categories)) {
                    categories = poleData.categories;
                } else if (Array.isArray(poleData.volets)) {
                    // Rétrocompatibilité : ancienne structure plate Sport avec volets directs
                    categories = [{
                        id: 'sport_fonct_global',
                        nom: 'Fonctionnement global club',
                        description: 'Dispositif standard de soutien au fonctionnement général des clubs et associations sportives.',
                        mode_calcul: poleData.mode_calcul || 'POINTS',
                        valeur_point: poleData.valeur_point || 5.25,
                        forfait_socle: poleData.forfait_socle || 0,
                        volets: poleData.volets || []
                    }];
                }
            }
        } catch(e){}

        if (categories.length === 0 && window.CCMVR.CONFIG.GRILLES_POLES && window.CCMVR.CONFIG.GRILLES_POLES[poleCode]) {
            const defPole = window.CCMVR.CONFIG.GRILLES_POLES[poleCode];
            if (Array.isArray(defPole.categories)) {
                categories = JSON.parse(JSON.stringify(defPole.categories));
            } else if (Array.isArray(defPole.volets)) {
                categories = [{
                    id: 'sport_fonct_global',
                    nom: 'Fonctionnement global club',
                    description: 'Dispositif standard de soutien au fonctionnement général des clubs et associations sportives.',
                    mode_calcul: defPole.mode_calcul || 'POINTS',
                    valeur_point: defPole.valeur_point || 5.25,
                    forfait_socle: defPole.forfait_socle || 0,
                    volets: defPole.volets || []
                }];
            }
        }

        return categories;
    },

    getPoleCategory(poleCode, categoryId = null) {
        const cats = this.getPoleCategories(poleCode);
        if (cats.length === 0) return null;
        if (categoryId) {
            const found = cats.find(c => c.id === categoryId);
            if (found) return found;
        }
        return cats[0];
    },

    async savePoleCategories(poleCode, categoriesArray) {
        if (!poleCode) return;
        try {
            const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
            savedCustom[poleCode] = {
                pole_code: poleCode,
                categories: categoriesArray
            };
            localStorage.setItem('ccmvr_custom_grilles_poles', JSON.stringify(savedCustom));
        } catch(e){}

        // Persistance et synchronisation temps réel dans Supabase
        if (this.supabase) {
            try {
                const pole = (this.state.poles || []).find(p => p.code === poleCode) || (this.state.poles || [])[0];
                if (pole) {
                    const codeVar = `_SYS_GRILLES_${poleCode}`;
                    const existingConfig = (this.state.criteres_metiers || []).find(c => c.code_variable === codeVar);
                    const payload = {
                        pole_id: pole.id,
                        annee_millesime: 9999,
                        libelle: `Dispositifs & Grilles Métier (${poleCode})`,
                        code_variable: codeVar,
                        type_donnee: 'text',
                        est_obligatoire: true,
                        aide_saisie: JSON.stringify({
                            pole_code: poleCode,
                            categories: categoriesArray
                        }),
                        ordre_affichage: 9998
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
                }
            } catch (errSync) {
                console.warn(`[CCMVR] Erreur synchronisation Supabase Dispositifs ${poleCode} :`, errSync);
            }
        }
    },

    async savePoleCategory(poleCode, categoryObj) {
        if (!poleCode || !categoryObj) return null;
        const cats = this.getPoleCategories(poleCode);
        const idx = cats.findIndex(c => c.id === categoryObj.id);
        if (idx >= 0) {
            cats[idx] = { ...cats[idx], ...categoryObj };
        } else {
            if (!categoryObj.id) {
                categoryObj.id = 'cat_' + Date.now();
            }
            cats.push(categoryObj);
        }
        await this.savePoleCategories(poleCode, cats);
        return categoryObj;
    },

    async deletePoleCategory(poleCode, categoryId) {
        if (!poleCode || !categoryId) return false;
        const cats = this.getPoleCategories(poleCode).filter(c => c.id !== categoryId);
        await this.savePoleCategories(poleCode, cats);
        return true;
    },

    // Récupération de la grille officielle ou personnalisée du pôle (rétrocompatibilité)
    getPoleGrille(poleCode, categoryId = null) {
        const cat = this.getPoleCategory(poleCode, categoryId);
        if (cat) return cat;
        return window.CCMVR.CONFIG.GRILLES_POLES ? (window.CCMVR.CONFIG.GRILLES_POLES[poleCode] || null) : null;
    },

    savePoleGrille(poleCode, grilleConfig, categoryId = null) {
        try {
            if (grilleConfig && Array.isArray(grilleConfig.categories)) {
                this.savePoleCategories(poleCode, grilleConfig.categories);
            } else if (grilleConfig && (grilleConfig.volets || grilleConfig.nom)) {
                const targetId = categoryId || grilleConfig.id;
                const cat = {
                    ...grilleConfig,
                    id: targetId || 'sport_fonct_global'
                };
                this.savePoleCategory(poleCode, cat);
            } else {
                const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
                savedCustom[poleCode] = grilleConfig;
                localStorage.setItem('ccmvr_custom_grilles_poles', JSON.stringify(savedCustom));
            }
        } catch(e){}
    },

    async updateDossierCategory(dossierId, categorieId, categorieNom) {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId || x.code_hex === dossierId);
        if (!d) return false;
        d.categorie_id = categorieId;
        d.categorie_nom = categorieNom;

        let meta = (d.metadata && typeof d.metadata === 'object') ? { ...d.metadata } : {};
        if (Object.keys(meta).length === 0 && d.notes_internes_pole) {
            try {
                const parsed = typeof d.notes_internes_pole === 'string' ? JSON.parse(d.notes_internes_pole) : d.notes_internes_pole;
                if (parsed && typeof parsed === 'object') meta = { ...parsed };
            } catch (_) {}
        }
        // Préserver les champs métier déjà extraits par fetchAllFromSupabase()
        if (d.nature_demande && !meta.nature_demande) meta.nature_demande = d.nature_demande;
        if (Array.isArray(d.nature_categories) && d.nature_categories.length > 0 && !meta.nature_categories) meta.nature_categories = d.nature_categories;
        if (d.nature_details && !meta.nature_details) meta.nature_details = d.nature_details;
        if (d.description_projet && !meta.description_projet) meta.description_projet = d.description_projet;
        if (d.motivation_demande && !meta.motivation_demande) meta.motivation_demande = d.motivation_demande;
        if (d.criteres_reponses && !meta.criteres_reponses) meta.criteres_reponses = d.criteres_reponses;

        meta.categorie_id = categorieId;
        meta.categorie_nom = categorieNom;
        d.metadata = meta;

        if (this.supabase) {
            let { error } = await this.supabase
                .from('dossiers_subventions')
                .update({ metadata: meta })
                .eq('id', d.id);
            if (error && /metadata/i.test(error.message || '')) {
                // Repli uniquement si sql/07 non encore appliqué et si notes_internes_pole ne contient pas de texte libre
                const existingNotes = (d.notes_internes_pole || '').trim();
                const safeMeta = existingNotes && !existingNotes.startsWith('{') ? { ...meta, notes: existingNotes } : meta;
                ({ error } = await this.supabase
                    .from('dossiers_subventions')
                    .update({ notes_internes_pole: JSON.stringify(safeMeta) })
                    .eq('id', d.id));
            }
            if (error) {
                console.warn('Erreur Supabase updateDossierCategory:', error);
                throw new Error(error.message || 'Échec de mise à jour de la catégorie.');
            }
        }
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));
        return true;
    },

    // Téléversement d'un justificatif (Storage Supabase + métadonnées PostgreSQL)
    async uploadJustificatifFile(file, meta = {}) {
        const timestamp = Date.now();
        const safeName = (file.name || 'document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
        const dossierId = meta.dossierId || 'draft';
        const voletId = meta.voletId || 'volet';
        const structureId = meta.structureId || meta.structure_id || this.activeStructureId || this.currentUser?.structure_id || 'common';
        const storagePath = `${structureId}/${dossierId}/${voletId}_${timestamp}_${safeName}`;

        let fileUrl = null;
        let storageSuccess = false;

        if (this.supabase && this.supabase.storage) {
            const { data, error } = await this.supabase.storage
                .from('justificatifs-subventions')
                .upload(storagePath, file, { upsert: true });

            if (error) {
                throw new Error(error.message || 'Échec du téléversement du justificatif vers le stockage sécurisé.');
            }
            if (data) {
                const { data: signedData } = await this.supabase.storage
                    .from('justificatifs-subventions')
                    .createSignedUrl(storagePath, 3600);
                fileUrl = signedData?.signedUrl || null;
                storageSuccess = true;
            }
        }

        // Fallback dataURL uniquement si mode hors-ligne sans client Supabase
        if (!storageSuccess && !this.supabase) {
            fileUrl = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (e) => resolve(e.target.result);
                reader.onerror = () => resolve('');
                reader.readAsDataURL(file);
            });
        }

        const docRecord = {
            id: this._genUuid(),
            dossier_id: dossierId,
            structure_id: structureId,
            volet_id: voletId,
            code_variable: meta.critereCode || null,
            nom_fichier: file.name,
            taille_octets: file.size,
            type_mime: file.type || 'application/pdf',
            url: fileUrl,
            storage_path: storagePath,
            storage_type: storageSuccess ? 'SUPABASE_STORAGE' : 'LOCAL_BLOB',
            date_depot: new Date().toISOString()
        };

        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        const isCompteAssoDoc = dossierId === 'compte_asso' || !dossierId;
        if (storageSuccess && this.supabase && isUuid(structureId) && (isUuid(dossierId) || isCompteAssoDoc)) {
            const resolvedVoletId = isCompteAssoDoc ? `COMPTE_ASSO_${voletId}` : voletId;
            const resolvedCodeVar = isCompteAssoDoc
                ? `UPLOADED_${this.activeMillesime || 2027}`
                : docRecord.code_variable;
            if (isCompteAssoDoc) {
                await this.supabase
                    .from('justificatifs_dossiers')
                    .delete()
                    .eq('structure_id', structureId)
                    .is('dossier_id', null)
                    .eq('volet_id', resolvedVoletId);
            }
            const dbRow = {
                id: docRecord.id,
                dossier_id: isCompteAssoDoc ? null : dossierId,
                structure_id: structureId,
                volet_id: resolvedVoletId,
                code_variable: resolvedCodeVar,
                nom_fichier: docRecord.nom_fichier,
                taille_octets: docRecord.taille_octets,
                type_mime: docRecord.type_mime,
                storage_path: storagePath,
                storage_type: 'SUPABASE_STORAGE'
            };
            const { data: savedMeta, error: metaErr } = await this.supabase
                .from('justificatifs_dossiers')
                .insert(dbRow)
                .select()
                .single();
            if (!metaErr && savedMeta) {
                Object.assign(docRecord, savedMeta);
                if (!this.state.justificatifs_dossiers) this.state.justificatifs_dossiers = [];
                this.state.justificatifs_dossiers = this.state.justificatifs_dossiers.filter(
                    j => isCompteAssoDoc
                        ? !(j.structure_id === structureId && !j.dossier_id && j.volet_id === resolvedVoletId && j.id !== docRecord.id)
                        : !(j.dossier_id === dossierId && j.volet_id === voletId && j.code_variable === docRecord.code_variable && j.id !== docRecord.id)
                );
                this.state.justificatifs_dossiers.push(docRecord);
            } else if (metaErr) {
                console.warn('[Justificatifs] Erreur enregistrement métadonnées DB:', metaErr);
            }
        } else {
            // Pour un brouillon avant création de l'UUID du dossier, mémoriser les métadonnées légères (sans dataURL si déjà en Storage)
            try {
                const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
                const filtered = existingAll.filter(j => !(j.dossier_id === dossierId && j.volet_id === voletId && j.code_variable === meta.critereCode));
                const cacheRecord = storageSuccess ? { ...docRecord, url: null } : docRecord;
                filtered.push(cacheRecord);
                localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(filtered));
            } catch (_) {}
        }

        return docRecord;
    },

    async saveCompteAssoDocUnchanged(structureId, docId, activeYear = null) {
        const year = activeYear || this.activeMillesime || 2027;
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        if (!this.supabase || !isUuid(structureId) || !docId) return null;

        const voletId = `COMPTE_ASSO_${docId}`;
        await this.supabase
            .from('justificatifs_dossiers')
            .delete()
            .eq('structure_id', structureId)
            .is('dossier_id', null)
            .eq('volet_id', voletId);

        const dbRow = {
            id: this._genUuid(),
            dossier_id: null,
            structure_id: structureId,
            volet_id: voletId,
            code_variable: `UNCHANGED_${year}`,
            nom_fichier: `Certifié inchangé (${year})`,
            taille_octets: 0,
            type_mime: 'text/plain',
            storage_path: `unchanged://${structureId}/${docId}`,
            storage_type: 'CERTIFIED_UNCHANGED'
        };
        const { data, error } = await this.supabase
            .from('justificatifs_dossiers')
            .insert(dbRow)
            .select()
            .single();
        if (error) throw new Error(error.message || 'Échec de validation du document.');

        if (!this.state.justificatifs_dossiers) this.state.justificatifs_dossiers = [];
        this.state.justificatifs_dossiers = this.state.justificatifs_dossiers.filter(
            j => !(j.structure_id === structureId && !j.dossier_id && j.volet_id === voletId)
        );
        this.state.justificatifs_dossiers.push(data);
        return data;
    },

    async bindDraftJustificatifsToDossier(dossierId, structureId) {
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        if (!isUuid(dossierId) || !isUuid(structureId)) return;
        let drafts = [];
        try {
            const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
            drafts = existingAll.filter(j => j.dossier_id === 'draft');
            const remaining = existingAll.filter(j => j.dossier_id !== 'draft');
            if (drafts.length === 0) return;
            if (this.supabase) {
                const dbRows = drafts
                    .filter(j => j.storage_path)
                    .map(j => ({
                        id: isUuid(j.id) ? j.id : this._genUuid(),
                        dossier_id: dossierId,
                        structure_id: structureId,
                        volet_id: j.volet_id || 'volet',
                        code_variable: j.code_variable || null,
                        nom_fichier: j.nom_fichier || 'document.pdf',
                        taille_octets: j.taille_octets || null,
                        type_mime: j.type_mime || 'application/pdf',
                        storage_path: j.storage_path,
                        storage_type: 'SUPABASE_STORAGE'
                    }));
                if (dbRows.length > 0) {
                    const { data: inserted, error } = await this.supabase
                        .from('justificatifs_dossiers')
                        .upsert(dbRows, { onConflict: 'id' })
                        .select();
                    if (!error && inserted) {
                        if (!this.state.justificatifs_dossiers) this.state.justificatifs_dossiers = [];
                        this.state.justificatifs_dossiers.push(...inserted);
                    }
                }
            }
            localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(remaining));
        } catch (e) {
            console.warn('[Justificatifs] Erreur liaison brouillons:', e);
        }
    },

    async openDesktopLocalFileIfAvailable(storagePath, bucket = 'justificatifs-subventions') {
        if (!storagePath || !window.pywebview?.api?.open_local_storage_file) {
            return { found: false, opened: false };
        }
        try {
            const res = await window.pywebview.api.open_local_storage_file(String(storagePath), String(bucket || 'justificatifs-subventions'));
            return res || { found: false, opened: false };
        } catch (err) {
            console.warn('[Desktop] Ouverture locale impossible :', err);
            return { found: false, opened: false };
        }
    },

    async getSignedStorageUrl(storagePath, expiresIn = 3600) {
        if (!storagePath || !this.supabase || !this.supabase.storage) return null;
        try {
            const { data, error } = await this.supabase.storage
                .from('justificatifs-subventions')
                .createSignedUrl(storagePath, expiresIn);
            if (!error && data?.signedUrl) return data.signedUrl;
        } catch (_) {}
        return null;
    },

    async getJustificatifSignedUrl(justif) {
        if (!justif) return null;
        if (justif.storage_path) {
            const signed = await this.getSignedStorageUrl(justif.storage_path, 3600);
            if (signed) return signed;
        }
        return justif.url || null;
    },

    async uploadConventionScanPdf(convId, structureId, file) {
        if (!file) throw new Error('Aucun fichier sélectionné.');
        if (!this.supabase || !this.supabase.storage) {
            throw new Error('Connexion au stockage sécurisé requise pour déposer un scan PDF.');
        }
        const safeName = (file.name || 'convention_signee.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
        const structPrefix = structureId || this.activeStructureId || this.currentUser?.structure_id || 'common';
        const storagePath = `${structPrefix}/conventions/${convId}_${Date.now()}_${safeName}`;

        const { error: upErr } = await this.supabase.storage
            .from('justificatifs-subventions')
            .upload(storagePath, file, { upsert: true });
        if (upErr) throw new Error(upErr.message || 'Échec du téléversement du scan PDF.');

        const { data: signedData } = await this.supabase.storage
            .from('justificatifs-subventions')
            .createSignedUrl(storagePath, 3600);

        const { data: updatedConv, error: updErr } = await this.supabase
            .from('conventions')
            .update({ scan_storage_path: storagePath, nom_fichier_pdf: safeName })
            .eq('id', convId)
            .select()
            .single();
        if (updErr) throw new Error(updErr.message || 'Échec de mise à jour du chemin scan sur la convention.');

        const idx = this.state.conventions.findIndex(c => c.id === convId);
        if (idx >= 0 && updatedConv) this.state.conventions[idx] = { ...this.state.conventions[idx], ...updatedConv };
        return { storagePath, signedUrl: signedData?.signedUrl || null, convention: updatedConv };
    },

    getJustificatifsForDossier(dossierId) {
        const dbItems = (this.state.justificatifs_dossiers || []).filter(j => j.dossier_id === dossierId);
        let localItems = [];
        try {
            const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
            localItems = existingAll.filter(j => j.dossier_id === dossierId || (dossierId === 'draft' && j.dossier_id === 'draft'));
        } catch (_) {}
        const byId = new Map();
        dbItems.forEach(j => byId.set(j.id, j));
        localItems.forEach(j => { if (!byId.has(j.id)) byId.set(j.id, j); });
        return Array.from(byId.values());
    },

    async deleteJustificatifFile(justifId) {
        const dbItem = (this.state.justificatifs_dossiers || []).find(j => j.id === justifId);
        if (this.supabase) {
            if (dbItem?.storage_path && this.supabase.storage) {
                try {
                    await this.supabase.storage.from('justificatifs-subventions').remove([dbItem.storage_path]);
                } catch (_) {}
            }
            const isUuid = typeof justifId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(justifId);
            if (isUuid) {
                try {
                    await this.supabase.from('justificatifs_dossiers').delete().eq('id', justifId);
                } catch (_) {}
            }
        }
        this.state.justificatifs_dossiers = (this.state.justificatifs_dossiers || []).filter(j => j.id !== justifId);
        try {
            const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
            const filtered = existingAll.filter(j => j.id !== justifId);
            localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(filtered));
        } catch (_) {}
    },
});
