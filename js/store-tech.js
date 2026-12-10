// ==============================================================================
// EXTENSION STORE CCMVR: PRESTATIONS EN NATURE, TARIFS & SERVICES TECHNIQUES
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Store = Object.assign(window.CCMVR.Store || {}, {
    // 7. Gestion des Prestations en Nature, Minibus & Grilles Tarifaires Millésimées
    async addPrestationNature(payload) {
        const tarif = payload.tarif_unitaire_applique !== undefined ? Number(payload.tarif_unitaire_applique) : this.getTarifUnitaire(payload.type_prestation_id, payload.annee);
        const qte = Number(payload.quantite) || 0;
        const totalVal = payload.montant_total_valorise !== undefined ? Number(payload.montant_total_valorise) : (qte * Number(tarif));
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        const autoUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('00000000-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0'));
        const genId = isUuid(payload.id) ? payload.id : autoUuid;

        const row = {
            id: genId,
            structure_id: payload.structure_id,
            type_prestation_id: payload.type_prestation_id,
            annee: Number(payload.annee) || this.activeMillesime || 2027,
            date_debut: payload.date_debut || new Date().toISOString().slice(0, 10),
            date_fin: payload.date_fin || payload.date_debut || new Date().toISOString().slice(0, 10),
            quantite: qte,
            tarif_unitaire_applique: Number(tarif) || 0,
            montant_total_valorise: totalVal,
            observations: payload.observations || '',
            statut: payload.statut || 'VALIDE',
            saisi_par_agent: payload.saisi_par_agent || (this.currentUser ? this.currentUser.email : 'agent@ccmvr.fr')
        };
        if (isUuid(payload.dossier_id)) {
            row.dossier_id = payload.dossier_id;
        }

        let saved = null;
        if (this.supabase) {
            // Suppression de montant_total_valorise car GENERATED ALWAYS AS dans PostgreSQL
            const supabasePayload = { ...row };
            delete supabasePayload.montant_total_valorise;
            if (!supabasePayload.dossier_id) delete supabasePayload.dossier_id;

            const { data, error } = await this.supabase
                .from('prestations_nature_consommees')
                .insert(supabasePayload)
                .select()
                .single();
            if (error) {
                throw new Error(error.message || 'Échec d\'enregistrement de la prestation en nature.');
            }
            saved = data;
        }

        const finalItem = { ...row, ...(saved || {}) };
        this.state.prestations_nature_consommees.unshift(finalItem);
        try {
            localStorage.setItem('ccmvr_prestations_nature_consommees', JSON.stringify(this.state.prestations_nature_consommees));
        } catch (_) {}
        return finalItem;
    },

    async updatePrestationNature(id, patch) {
        let updated = null;
        if (this.supabase) {
            const supabasePatch = { ...patch };
            delete supabasePatch.montant_total_valorise;
            const { data, error } = await this.supabase
                .from('prestations_nature_consommees')
                .update(supabasePatch)
                .eq('id', id)
                .select()
                .single();
            if (error) {
                throw new Error(error.message || 'Échec de mise à jour de la prestation en nature.');
            }
            updated = data;
        }
        const idx = this.state.prestations_nature_consommees.findIndex(p => p.id === id);
        if (idx >= 0) {
            this.state.prestations_nature_consommees[idx] = {
                ...this.state.prestations_nature_consommees[idx],
                ...patch,
                ...(updated || {})
            };
            try {
                localStorage.setItem('ccmvr_prestations_nature_consommees', JSON.stringify(this.state.prestations_nature_consommees));
            } catch (_) {}
            return this.state.prestations_nature_consommees[idx];
        }
        return updated;
    },

    // Attribution d'Office d'une Aide en Nature par le Pôle Métier ou Contrôleur de Gestion
    async attributeDirectNatureGrant({ structure_id, pole_id, type_prestation_id, annee, date_debut, date_fin, quantite, tarif_unitaire, observations, generer_convention = true }) {
        const s = this.state.structures.find(x => x.id === structure_id);
        if (!s) throw new Error("Association introuvable.");

        const t = this.state.types_prestations_nature.find(x => x.id === type_prestation_id) || this.state.types_prestations_nature[0];
        const tarif = tarif_unitaire !== undefined ? Number(tarif_unitaire) : this.getTarifUnitaire(t.id, annee);
        const qte = Number(quantite) || 1;
        const totalVal = qte * Number(tarif);

        const pres = await this.addPrestationNature({
            structure_id,
            type_prestation_id: t.id,
            annee: Number(annee) || this.activeMillesime,
            date_debut: date_debut || new Date().toISOString().slice(0, 10),
            date_fin: date_fin || date_debut || new Date().toISOString().slice(0, 10),
            quantite: qte,
            tarif_unitaire_applique: tarif,
            montant_total_valorise: totalVal,
            observations: observations || `Attribution d'office CCMVR (${t.libelle})`,
            statut: 'VALIDE',
            saisi_par_agent: this.currentUser ? this.currentUser.email : 'agent@ccmvr.fr'
        });

        let conv = null;
        if (generer_convention) {
            let convType = 'CONV_MINIBUS';
            const codeUpper = (t.code || '').toUpperCase();
            if (codeUpper.includes('SALLE') || codeUpper.includes('BATIMENT') || codeUpper.includes('LOCAL')) convType = 'CONV_LOCAUX';
            else if (codeUpper.includes('PERSONNEL')) convType = 'CONV_PERSONNEL';

            const resolvedPoleId = pole_id || s.pole_id || (this.state.poles || []).find(p => p.code === 'TECHNIQUE' || p.code === 'VIE_ASSO')?.id || (this.state.poles || [])[0]?.id;
            conv = await this.createOrUpdateCustomConvention({
                structure_id,
                dossier_id: null,
                pole_id: resolvedPoleId,
                annee: Number(annee) || this.activeMillesime,
                type_convention: convType,
                intitule: `Convention de concours en nature d'office — ${t.libelle} (${s.nom_officiel})`,
                objet_specifique: `Mise à disposition ${t.libelle} pour ${s.nom_officiel} : ${qte} ${t.unite_mesure} valorisé(s) à ${totalVal.toFixed(2)} € (Barème CCMVR Art. L. 2313-1 CGCT).`,
                montant_vote: 0,
                montant_nature_valorise: totalVal,
                statut_signature: 'VALIDE',
                date_signature_ccmvr: new Date().toISOString(),
                date_debut: pres.date_debut,
                date_fin: pres.date_fin || `${annee}-12-31`,
                prescriptions_specifiques: observations || 'Attribution directe ex-officio'
            });
        }

        return { prestation: pres, convention: conv, montant_total_valorise: totalVal };
    },

    // Valorisation d'une Demande en Nature par un Agent CCMVR
    async valuateDossierInKind({ dossierId, type_prestation_id, quantite, observations, date_debut, date_fin }) {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId);
        if (!d) throw new Error("Dossier introuvable.");

        const t = this.state.types_prestations_nature.find(x => x.id === type_prestation_id) || this.state.types_prestations_nature[0];
        const tarif = this.getTarifUnitaire(t.id, d.annee);
        const qte = Number(quantite) || 1;
        const totalVal = qte * Number(tarif);

        const pres = await this.addPrestationNature({
            structure_id: d.structure_id,
            dossier_id: d.id,
            type_prestation_id: t.id,
            annee: d.annee,
            date_debut: date_debut || new Date().toISOString().slice(0, 10),
            date_fin: date_fin || date_debut || new Date().toISOString().slice(0, 10),
            quantite: qte,
            tarif_unitaire_applique: tarif,
            montant_total_valorise: totalVal,
            observations: observations || `Valorisation dossier #${d.code_hex} (${t.libelle})`,
            statut: 'VALIDE',
            saisi_par_agent: this.currentUser ? this.currentUser.email : 'agent@ccmvr.fr'
        });

        const existingVal = Number(d.montant_valorise_nature) || 0;
        const newVal = existingVal + totalVal;
        const nextDetails = d.nature_details
            ? `${d.nature_details}\n[Valorisation ${new Date().toLocaleDateString('fr-FR')}] : ${qte} ${t.unite_mesure} de ${t.libelle} = ${totalVal.toFixed(2)} €`
            : `[Valorisation] : ${qte} ${t.unite_mesure} de ${t.libelle} = ${totalVal.toFixed(2)} €`;
        const nextMeta = {
            ...(d.metadata && typeof d.metadata === 'object' ? d.metadata : {}),
            montant_valorise_nature: newVal,
            statut_nature: 'VALORISE',
            nature_details: nextDetails
        };
        await this.updateDossierInstruction(dossierId, {
            montant_valorise_nature: newVal,
            statut_nature: 'VALORISE',
            nature_details: nextDetails,
            metadata: nextMeta
        });

        return { prestation: pres, nouveau_total_valorise: newVal };
    },

    async addTypePrestationNature(payload) {
        const { data, error } = await this.supabase
            .from('types_prestations_nature')
            .insert({
                pole_gestionnaire: payload.pole_gestionnaire || 'BATIMENTS',
                code: (payload.code || payload.libelle).toUpperCase().replace(/[^A-Z0-9]/g, '_').slice(0, 30),
                libelle: payload.libelle,
                unite_mesure: payload.unite_mesure || 'heure'
            })
            .select()
            .single();
        if (error) throw error;
        this.state.types_prestations_nature.push(data);

        // Ajout du tarif pour l'année active
        if (payload.tarif_initial !== undefined) {
            await this.upsertTarifMillesime(data.id, this.activeMillesime, payload.tarif_initial);
        }
        return data;
    },

    async upsertTarifMillesime(typePrestationId, annee, tarifUnitaire) {
        let saved = null;
        if (this.supabase && typePrestationId && /^[0-9a-f]{8}-/i.test(String(typePrestationId))) {
            const { data, error } = await this.supabase
                .from('tarifs_millesimes')
                .upsert({
                    type_prestation_id: typePrestationId,
                    annee_millesime: Number(annee),
                    tarif_unitaire_ht: Number(tarifUnitaire)
                }, { onConflict: 'type_prestation_id,annee_millesime' })
                .select()
                .single();
            if (error) throw new Error(error.message || 'Échec de sauvegarde du tarif millésimé.');
            saved = data;
        }
        const localRow = saved || {
            id: 'tarif-' + typePrestationId + '-' + annee,
            type_prestation_id: typePrestationId,
            annee_millesime: Number(annee),
            tarif_unitaire_ht: Number(tarifUnitaire)
        };
        const idx = this.state.tarifs_millesimes.findIndex(
            t => t.type_prestation_id === typePrestationId && Number(t.annee_millesime) === Number(annee)
        );
        if (idx >= 0) this.state.tarifs_millesimes[idx] = localRow;
        else this.state.tarifs_millesimes.push(localRow);
        try {
            localStorage.setItem('ccmvr_custom_tarifs_millesimes', JSON.stringify(this.state.tarifs_millesimes));
        } catch (_) {}
        return localRow;
    },


    // État des lieux dématérialisé (Prestations & Minibus)
    async saveEtatDesLieuxPrestation(prestationId, edlPayload) {
        const p = (this.state.prestations_nature_consommees || []).find(x => x.id === prestationId);
        if (!p) throw new Error('Prestation introuvable : ' + prestationId);

        const obsString = JSON.stringify(edlPayload);
        p.observations = obsString;

        const updates = {
            observations: obsString
        };

        if (edlPayload.retour_km_parcourus !== undefined && edlPayload.retour_km_parcourus !== null && edlPayload.retour_km_parcourus !== '') {
            const km = parseFloat(edlPayload.retour_km_parcourus) || 0;
            p.quantite = km;
            const tarif = parseFloat(p.tarif_unitaire_applique) || 0;
            p.montant_total_valorise = km * tarif;
            updates.quantite = km;
            // Ne pas envoyer montant_total_valorise à Supabase car c'est une colonne GENERATED ALWAYS en SQL
        }

        if (edlPayload.etat_des_lieux_clos) {
            p.statut = 'VALIDE';
            updates.statut = 'VALIDE';
        }

        if (this.supabase) {
            const { montant_total_valorise, ...cleanUpdates } = updates;
            const { error } = await this.supabase
                .from('prestations_nature_consommees')
                .update(cleanUpdates)
                .eq('id', prestationId);
            if (error) throw error;
        }

        localStorage.setItem('ccmvr_prestations_nature_consommees', JSON.stringify(this.state.prestations_nature_consommees));
        return p;
    },

    // ==========================================================================
    // 10. MODULE SERVICES TECHNIQUES : AGENTS, ÉQUIPEMENTS, AGENDA & HORS-LIGNE
    // ==========================================================================

    _genUuid() {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        });
    },

    _isTableMissingError(err) {
        if (!err) return false;
        const msg = String(err.message || err.details || err.hint || '').toLowerCase();
        return err.code === '42P01' || err.code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
    },

    async fetchTechDataFromSupabase() {
        if (!this.supabase) return;
        try {
            const [resAg, resEq, resInt] = await Promise.all([
                this.supabase.from('agents_techniques').select('*').order('nom'),
                this.supabase.from('equipements_sites').select('*').order('nom'),
                this.supabase.from('interventions_techniques').select('*').order('date_intervention', { ascending: false })
            ]);

            if (this._isTableMissingError(resAg.error) || this._isTableMissingError(resEq.error) || this._isTableMissingError(resInt.error)) {
                this.state.tech_tables_ready = false;
                this.state.agents_techniques = JSON.parse(localStorage.getItem('ccmvr_agents_techniques')) || [];
                this.state.equipements_sites = JSON.parse(localStorage.getItem('ccmvr_equipements_sites')) || [];
                this.state.interventions_techniques = JSON.parse(localStorage.getItem('ccmvr_interventions_techniques')) || [];
                return;
            }

            this.state.tech_tables_ready = true;
            if (!resAg.error && Array.isArray(resAg.data)) {
                this.state.agents_techniques = resAg.data;
                localStorage.setItem('ccmvr_agents_techniques', JSON.stringify(resAg.data));
            }
            if (!resEq.error && Array.isArray(resEq.data)) {
                this.state.equipements_sites = resEq.data;
                localStorage.setItem('ccmvr_equipements_sites', JSON.stringify(resEq.data));
            }
            if (!resInt.error && Array.isArray(resInt.data)) {
                const pendingIds = new Set((this.state.offline_tech_queue || []).map(q => q.id));
                const localPending = (this.state.interventions_techniques || []).filter(it => pendingIds.has(it.id));
                const remoteFiltered = resInt.data.filter(it => !pendingIds.has(it.id));
                this.state.interventions_techniques = [...localPending, ...remoteFiltered];
                localStorage.setItem('ccmvr_interventions_techniques', JSON.stringify(this.state.interventions_techniques));
            }
        } catch (err) {
            console.warn('[Services Techniques] Chargement repli local :', err);
        }
    },

    getTarifHoraireTechnique(annee = null) {
        const targetAnnee = Number(annee || this.activeMillesime || 2027);
        const typeTech = (this.state.types_prestations_nature || []).find(t => t.code === 'AGENT_TECHNIQUE');
        if (typeTech) {
            const val = this.getTarifUnitaire(typeTech.id, targetAnnee);
            if (val > 0) return val;
        }
        try {
            const localTarifs = JSON.parse(localStorage.getItem('ccmvr_custom_tarifs_tech') || '{}');
            if (localTarifs[targetAnnee]) return parseFloat(localTarifs[targetAnnee]) || 26;
        } catch (_) {}
        if (targetAnnee <= 2026) return 25;
        if (targetAnnee >= 2028) return 27;
        return 26;
    },

    async updateTarifHoraireTechnique(annee, nouveauTarif) {
        const targetAnnee = Number(annee || this.activeMillesime || 2027);
        const val = Math.max(0, parseFloat(nouveauTarif) || 0);
        try {
            const localTarifs = JSON.parse(localStorage.getItem('ccmvr_custom_tarifs_tech') || '{}');
            localTarifs[targetAnnee] = val;
            localStorage.setItem('ccmvr_custom_tarifs_tech', JSON.stringify(localTarifs));
        } catch (_) {}

        let typeTech = (this.state.types_prestations_nature || []).find(t => t.code === 'AGENT_TECHNIQUE');
        if (!typeTech && this.supabase) {
            try {
                typeTech = await this.addTypePrestationNature({
                    pole_gestionnaire: 'BATIMENTS',
                    code: 'AGENT_TECHNIQUE',
                    libelle: 'Intervention agent technique régie (montage/manutention)',
                    unite_mesure: 'heure',
                    tarif_initial: val
                });
                return val;
            } catch (_) {}
        }
        if (typeTech) {
            await this.upsertTarifMillesime(typeTech.id, targetAnnee, val);
        }
        return val;
    },

    computeDurationHours(heureArrivee, heureDepart, allowOvernight = false) {
        if (!heureArrivee || !heureDepart) return 0;
        const [h1, m1] = String(heureArrivee).split(':').map(Number);
        const [h2, m2] = String(heureDepart).split(':').map(Number);
        if (isNaN(h1) || isNaN(m1) || isNaN(h2) || isNaN(m2)) return 0;
        const startMin = h1 * 60 + m1;
        let endMin = h2 * 60 + m2;
        if (endMin === startMin) return 0;
        if (endMin < startMin) {
            if (!allowOvernight) return -1;
            endMin += 24 * 60;
        }
        return Math.round(((endMin - startMin) / 60) * 100) / 100;
    },

    getStructuresAndEquipementsCatalog() {
        const assos = (this.state.structures || []).map(s => ({
            uid: `STRUCT:${s.id}`,
            kind: 'ASSOCIATION',
            structure_id: s.id,
            equipement_id: null,
            nom: s.nom_dusage && s.nom_dusage !== s.nom_officiel ? `${s.nom_dusage} (${s.nom_officiel})` : (s.nom_officiel || 'Association'),
            commune: s.ville || '',
            pole_code: ''
        }));
        const equips = (this.state.equipements_sites || []).filter(e => e.actif !== false).map(e => ({
            uid: `EQUIP:${e.id}`,
            kind: e.type_entite || 'EQUIPEMENT_COMMUNAUTAIRE',
            structure_id: e.structure_id || null,
            equipement_id: e.id,
            nom: e.nom,
            commune: e.commune || '',
            pole_code: e.pole_code || ''
        }));
        return [...equips, ...assos].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    },

    async getSignedJustificatifUrl(storagePath) {
        if (!this.supabase || !storagePath) return null;
        try {
            const { data } = await this.supabase.storage
                .from('justificatifs-subventions')
                .createSignedUrl(storagePath, 3600);
            return data?.signedUrl || null;
        } catch (_) {
            return null;
        }
    },

    async _extractEdgeErrorMessage(error, data, fallbackMsg) {
        if (data?.error) return data.error;
        if (error?.context && typeof error.context.json === 'function') {
            try {
                const body = await error.context.json();
                if (body?.error) return body.error;
            } catch (_) {}
        }
        return error?.message || fallbackMsg;
    },

    async saveAgentTechnique(payload) {
        const prenom = (payload.prenom || '').trim();
        const nom = (payload.nom || '').trim().toUpperCase();
        const identifiant = (payload.identifiant || `${prenom.charAt(0)}.${nom}`)
            .trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9._-]/g, '');

        if (!this.supabase || !this.isAuthenticated) {
            throw new Error('Authentification requise pour gérer les agents techniques.');
        }

        const { data, error } = await this.supabase.functions.invoke('manage-tech-agent', {
            body: {
                action: payload.id ? 'update' : 'create',
                id: payload.id || undefined,
                prenom,
                nom,
                identifiant,
                code_acces: payload.code_acces || '',
                specialite: payload.specialite || 'Agent technique polyvalent',
                telephone: payload.telephone || '',
                est_chef: Boolean(payload.est_chef),
                actif: payload.actif !== false
            }
        });

        if (error || !data?.success) {
            const msg = await this._extractEdgeErrorMessage(error, data, 'Edge Function manage-tech-agent indisponible');
            throw new Error(msg);
        }

        const finalRow = data.agent;
        this.state.tech_tables_ready = true;
        const idx = this.state.agents_techniques.findIndex(a => a.id === finalRow.id);
        if (idx >= 0) this.state.agents_techniques[idx] = finalRow;
        else this.state.agents_techniques.push(finalRow);
        this.state.agents_techniques.sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'));
        localStorage.setItem('ccmvr_agents_techniques', JSON.stringify(this.state.agents_techniques));
        return { ...finalRow, _syncedToSupabase: true };
    },

    async resetAgentTechniqueCode(agentId, newCode) {
        if (!this.supabase || !this.isAuthenticated) {
            throw new Error('Authentification requise.');
        }
        const { data, error } = await this.supabase.functions.invoke('manage-tech-agent', {
            body: { action: 'reset_code', id: agentId, code_acces: newCode }
        });
        if (error || !data?.success) {
            throw new Error(await this._extractEdgeErrorMessage(error, data, 'Impossible de modifier le code d\'accès.'));
        }
        return true;
    },

    async toggleAgentTechniqueActif(agentId, nextActif) {
        if (!this.supabase || !this.isAuthenticated) {
            throw new Error('Authentification requise.');
        }
        const { data, error } = await this.supabase.functions.invoke('manage-tech-agent', {
            body: { action: 'toggle_active', id: agentId, actif: Boolean(nextActif) }
        });
        if (error || !data?.success) {
            throw new Error(await this._extractEdgeErrorMessage(error, data, 'Impossible de modifier le statut.'));
        }
        const idx = this.state.agents_techniques.findIndex(a => a.id === agentId);
        if (idx >= 0 && data.agent) this.state.agents_techniques[idx] = data.agent;
        localStorage.setItem('ccmvr_agents_techniques', JSON.stringify(this.state.agents_techniques));
        return data.agent;
    },

    async deleteAgentTechnique(agentId) {
        if (!this.supabase || !this.isAuthenticated) {
            throw new Error('Authentification requise.');
        }
        const { data, error } = await this.supabase.functions.invoke('manage-tech-agent', {
            body: { action: 'delete', id: agentId }
        });
        if (error || !data?.success) {
            throw new Error(await this._extractEdgeErrorMessage(error, data, 'Suppression impossible.'));
        }
        this.state.agents_techniques = (this.state.agents_techniques || []).filter(a => a.id !== agentId);
        localStorage.setItem('ccmvr_agents_techniques', JSON.stringify(this.state.agents_techniques));
    },

    async saveEquipementSite(payload) {
        const id = payload.id || this._genUuid();
        const row = {
            id,
            nom: (payload.nom || '').trim(),
            type_entite: payload.type_entite || 'EQUIPEMENT_COMMUNAUTAIRE',
            commune: (payload.commune || '').trim(),
            pole_code: payload.pole_code || this.currentUser?.pole_code || 'TECHNIQUE',
            structure_id: payload.structure_id || null,
            actif: payload.actif !== false,
            created_by: payload.created_by || this.currentUser?.email || this.currentUser?.nom || 'Agent CCMVR'
        };

        let saved = null;
        let supabaseError = null;
        if (this.supabase && navigator.onLine !== false) {
            try {
                const { data, error } = await this.supabase.from('equipements_sites').upsert(row).select().single();
                if (!error && data) {
                    saved = data;
                    this.state.tech_tables_ready = true;
                } else if (error) {
                    supabaseError = error.message || error.details || 'Erreur Supabase';
                    console.error('[Supabase] saveEquipementSite erreur:', error);
                    if (this._isTableMissingError(error)) this.state.tech_tables_ready = false;
                }
            } catch (err) {
                supabaseError = err?.message || 'Erreur réseau Supabase';
                console.error('[Supabase] saveEquipementSite exception:', err);
            }
        } else {
            supabaseError = 'Hors ligne ou client Supabase non initialisé';
        }

        const finalRow = saved || { ...row, created_at: new Date().toISOString() };
        const idx = this.state.equipements_sites.findIndex(e => e.id === finalRow.id);
        if (idx >= 0) this.state.equipements_sites[idx] = finalRow;
        else this.state.equipements_sites.push(finalRow);
        localStorage.setItem('ccmvr_equipements_sites', JSON.stringify(this.state.equipements_sites));
        return { ...finalRow, _syncedToSupabase: Boolean(saved), _supabaseError: supabaseError };
    },

    async deleteEquipementSite(equipementId) {
        if (this.supabase && navigator.onLine !== false) {
            const { error } = await this.supabase.from('equipements_sites').delete().eq('id', equipementId);
            if (error) {
                throw new Error(error.message || 'Échec de suppression de l\'équipement.');
            }
            this.state.tech_tables_ready = true;
        }
        this.state.equipements_sites = (this.state.equipements_sites || []).filter(e => e.id !== equipementId);
        localStorage.setItem('ccmvr_equipements_sites', JSON.stringify(this.state.equipements_sites));
    },

    enqueueOfflineTechOp(op) {
        if (!Array.isArray(this.state.offline_tech_queue)) this.state.offline_tech_queue = [];
        const idx = this.state.offline_tech_queue.findIndex(x => x.id === op.id);
        if (idx >= 0) this.state.offline_tech_queue[idx] = op;
        else this.state.offline_tech_queue.push(op);
        try {
            localStorage.setItem('ccmvr_offline_tech_queue', JSON.stringify(this.state.offline_tech_queue));
        } catch (_) {}
    },

    async flushOfflineTechQueue() {
        const queue = this.state.offline_tech_queue || [];
        if (queue.length === 0 || !this.supabase || !navigator.onLine) {
            return { synced: 0, remaining: queue.length };
        }
        const remaining = [];
        let synced = 0;
        for (const item of queue) {
            try {
                if (item.action === 'UPSERT_INTERVENTION') {
                    const { error } = await this.supabase.from('interventions_techniques').upsert(item.payload);
                    if (error) {
                        if (this._isTableMissingError(error)) this.state.tech_tables_ready = false;
                        remaining.push(item);
                    } else {
                        synced += 1;
                    }
                } else if (item.action === 'DELETE_INTERVENTION') {
                    const { error } = await this.supabase.from('interventions_techniques').delete().eq('id', item.id);
                    if (error) remaining.push(item);
                    else synced += 1;
                }
            } catch (_) {
                remaining.push(item);
            }
        }
        this.state.offline_tech_queue = remaining;
        localStorage.setItem('ccmvr_offline_tech_queue', JSON.stringify(remaining));
        return { synced, remaining: remaining.length };
    },

    async saveInterventionTechnique(payload) {
        const isEdit = Boolean(payload.id);
        const id = payload.id || this._genUuid();
        const dateStr = payload.date_intervention || new Date().toISOString().slice(0, 10);
        const annee = Number(payload.annee || dateStr.slice(0, 4) || this.activeMillesime || 2027);
        const duree = payload.duree_heures !== undefined && payload.duree_heures !== null
            ? Number(payload.duree_heures)
            : this.computeDurationHours(payload.heure_arrivee, payload.heure_depart);

        const agentsPresents = Array.isArray(payload.agents_presents) ? payload.agents_presents : [];
        const nbAgents = Math.max(1, Number(payload.nb_agents || agentsPresents.length || 1));
        const heuresTotal = Math.round((duree * nbAgents) * 100) / 100;
        const tarifHoraire = payload.tarif_horaire_applique !== undefined
            ? Number(payload.tarif_horaire_applique)
            : this.getTarifHoraireTechnique(annee);
        const coutMo = Math.round((heuresTotal * tarifHoraire) * 100) / 100;
        const matMontant = Math.round((parseFloat(payload.achat_materiel_montant) || 0) * 100) / 100;
        const coutTotal = Math.round((coutMo + matMontant) * 100) / 100;

        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

        const row = {
            id,
            statut: payload.statut || 'REALISE',
            annee,
            pole_code: payload.pole_code || this.currentUser?.pole_code || 'TECHNIQUE',
            structure_id: isUuid(payload.structure_id) ? payload.structure_id : null,
            equipement_id: isUuid(payload.equipement_id) ? payload.equipement_id : null,
            structure_nom: (payload.structure_nom || '').trim(),
            commune: (payload.commune || '').trim(),
            date_intervention: dateStr,
            heure_arrivee: payload.heure_arrivee || '08:00',
            heure_depart: payload.heure_depart || '10:00',
            duree_heures: duree,
            detail_intervention: (payload.detail_intervention || '').trim(),
            agent_declarant_id: isUuid(payload.agent_declarant_id) ? payload.agent_declarant_id : null,
            agent_declarant_nom: payload.agent_declarant_nom || this.currentUser?.nom || 'Agent technique',
            agents_presents: agentsPresents,
            nb_agents: nbAgents,
            heures_agents_total: heuresTotal,
            tarif_horaire_applique: tarifHoraire,
            cout_main_oeuvre: coutMo,
            achat_materiel_montant: matMontant,
            achat_materiel_detail: (payload.achat_materiel_detail || '').trim(),
            cout_total: coutTotal,
            cree_par_email: payload.cree_par_email || this.currentUser?.email || this.loggedInEmail || 'technique@ccmvr.fr',
            updated_at: new Date().toISOString()
        };

        let savedRemote = false;
        if (this.supabase && navigator.onLine !== false) {
            try {
                const { data, error } = await this.supabase
                    .from('interventions_techniques')
                    .upsert(row)
                    .select()
                    .single();
                if (!error && data) {
                    Object.assign(row, data);
                    savedRemote = true;
                    this.state.tech_tables_ready = true;
                } else if (error) {
                    console.error('[Supabase] saveInterventionTechnique erreur:', error);
                    if (this._isTableMissingError(error)) this.state.tech_tables_ready = false;
                }
            } catch (_) {}
        }

        if (!savedRemote) {
            this.enqueueOfflineTechOp({
                id: row.id,
                action: 'UPSERT_INTERVENTION',
                payload: row,
                queued_at: new Date().toISOString()
            });
        }

        const idx = this.state.interventions_techniques.findIndex(x => x.id === row.id);
        if (idx >= 0) {
            this.state.interventions_techniques[idx] = { ...this.state.interventions_techniques[idx], ...row };
        } else if (!isEdit) {
            this.state.interventions_techniques.unshift(row);
        } else {
            this.state.interventions_techniques.unshift(row);
        }
        this.state.interventions_techniques.sort((a, b) => String(b.date_intervention || '').localeCompare(String(a.date_intervention || '')));
        localStorage.setItem('ccmvr_interventions_techniques', JSON.stringify(this.state.interventions_techniques));

        return { item: row, offlineQueued: !savedRemote };
    },

    async deleteInterventionTechnique(interventionId) {
        let deletedRemote = false;
        if (this.supabase && navigator.onLine !== false) {
            try {
                const { error } = await this.supabase.from('interventions_techniques').delete().eq('id', interventionId);
                if (!error) {
                    deletedRemote = true;
                    this.state.tech_tables_ready = true;
                }
            } catch (_) {}
        }
        if (!deletedRemote) {
            this.enqueueOfflineTechOp({
                id: interventionId,
                action: 'DELETE_INTERVENTION',
                queued_at: new Date().toISOString()
            });
        }
        this.state.interventions_techniques = (this.state.interventions_techniques || []).filter(x => x.id !== interventionId);
        localStorage.setItem('ccmvr_interventions_techniques', JSON.stringify(this.state.interventions_techniques));
    }
});


// Export ES6 si utilisé via bundler/modules natifs
if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Store;
}
