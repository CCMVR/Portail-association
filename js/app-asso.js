// ==============================================================================
// MODULE CCMVR: ASSO
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.Asso = {
    setAssoDocFilter(filter) {
        this.assoDocFilter = filter;
        const c = document.getElementById('app-main');
        if (c) this.renderAssoProfil(c);
    },

    async refreshAssoApiEntreprise(manual = false) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const s = store.getCurrentStructure();
        if (!s) return;
        const siren = (s.siret || '').replace(/\s+/g, '').slice(0, 9);
        const query = /^\d{9}$/.test(siren) ? siren : (s.rna || '').trim();
        if (!query) return;

        if (!this._assoApiSyncedSirens) this._assoApiSyncedSirens = new Set();
        if (!manual && this._assoApiSyncedSirens.has(query)) return;
        this._assoApiSyncedSirens.add(query);

        if (manual) this.showLoader(true);
        try {
            const fresh = await fin.fetchLiveApiEntrepriseData(query);
            if (fresh && (fresh._liveSource === 'LIVE_DJEPVA' || (fresh.documents_rna?.length || 0) > 0 || (fresh.documents_dac?.length || 0) > 0)) {
                s.api_entreprise_data = fresh;
                if (manual) {
                    this.toast(`Documents API État / Le Compte Asso actualisés (${(fresh.documents_rna?.length || 0) + (fresh.documents_dac?.length || 0)} pièce(s) trouvée(s)).`, 'success');
                }
                const c = document.getElementById('app-main');
                if (c && this.currentTab === 'asso_profil') {
                    this.renderAssoProfil(c);
                }
            } else if (manual) {
                this.toast('Synchronisation API État terminée : aucune pièce complémentaire publiée.', 'info');
            }
        } catch (err) {
            if (manual) {
                this.toast(`Synchronisation API État impossible : ${err.message}`, 'warning');
            }
        } finally {
            if (manual) this.showLoader(false);
        }
    },

    openAssoOfficialDoc(docId) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const s = store.getCurrentStructure() || {};
        const apiEnt = fin.getEnrichedApiEntrepriseData(s);
        const docs = fin.getLeCompteAssoChecklist(s);
        const item = docs.find(x => x.id === docId);
        const fallbackMap = {
            STATUTS: (apiEnt.documents_rna || []).find(d => d.code === 'STC' || d.type_code === 'STC'),
            DIRIGEANTS: (apiEnt.documents_rna || []).find(d => d.code === 'LDC' || d.type_code === 'LDC'),
            PV_AG: (apiEnt.documents_rna || []).find(d => d.code === 'PV' || d.type_code === 'PV'),
            CR_DERNIER: (apiEnt.documents_dac || []).find(d => (d.nom || '').toLowerCase().includes('bilan') || (d.nom || '').toLowerCase().includes('cr2')),
            BUDGET_PREV: (apiEnt.documents_dac || []).find(d => (d.nom || '').toLowerCase().includes('budget') || (d.nom || '').toLowerCase().includes('bp'))
        };
        const doc = (item && item.url) ? item : fallbackMap[docId];
        if (!doc || !doc.url) {
            this.toast('Document officiel indisponible ou non encore synchronisé.', 'warning');
            return;
        }
        const isDac = docId === 'CR_DERNIER' || docId === 'BUDGET_PREV';
        this.openDocumentPreviewModal({
            title: doc.nomFichier || doc.nom || doc.libelle || 'Document Officiel',
            url: doc.url,
            date: doc.dateCharge || doc.date_depot || doc.date || '',
            type: isDac ? 'Document DAC' : 'Pièce RNA Officielle',
            source: isDac ? 'DJEPVA — Le Compte Asso' : "Ministère de l'Intérieur",
            docId,
            structKey: s.id || s.siret || 'default'
        });
    },

    renderAssoProfil(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        let s = store.state.structures.find(x => x.id === store.activeStructureId)
            || (store.currentUser?.siret_attache ? store.state.structures.find(x => x.siret === store.currentUser.siret_attache) : null)
            || (store.loggedInEmail ? store.state.structures.find(x => (x.email_contact || '').toLowerCase() === store.loggedInEmail.toLowerCase()) : null)
            || (store.currentUser?.email ? store.state.structures.find(x => (x.email_contact || '').toLowerCase() === store.currentUser.email.toLowerCase()) : null)
            || (store.isSuperAdmin ? store.state.structures[0] : null)
            || store.state.structures[0]
            || {};
        if (s.id && !store.activeStructureId) {
            store.activeStructureId = s.id;
        }

        if (!s.id && !s.nom_officiel) {
            container.innerHTML = `
                <div class="card-minimal p-8 text-center max-w-xl mx-auto my-12 space-y-4 bg-white">
                    <div class="w-16 h-16 mx-auto rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center text-3xl">
                        🤝
                    </div>
                    <h3 class="text-lg font-black text-slate-900">Aucune association enregistrée</h3>
                    <p class="text-xs text-slate-500 leading-relaxed">
                        Aucun compte association n'est actuellement actif ou sélectionné sur la plateforme.<br>
                        Vous pouvez créer une toute nouvelle association via le bouton d'inscription ou importer une structure par SIREN dans l'annuaire CDG.
                    </p>
                    <div class="pt-2 flex justify-center gap-3">
                        <button onclick="CCMVR.App.handleStartNewAssociationSignup()" class="btn-accent px-4 py-2 text-xs font-bold flex items-center gap-2">
                            <i data-lucide="user-plus" class="w-4 h-4"></i> Créer une nouvelle association
                        </button>
                    </div>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            return;
        }
        const hasIban = Boolean(s.iban && s.iban.trim());
        const ibanCheck = hasIban
            ? fin.validateIBAN(s.iban)
            : { valid: false, message: 'ℹ️ Coordonnées bancaires requises lors du dépôt d\'une subvention financière.' };

        const joafeUrl = s.rna
            ? `https://www.journal-officiel.gouv.fr/pages/associations-recherche/?q=${encodeURIComponent(s.rna)}`
            : `https://annuaire-entreprises.data.gouv.fr/entreprise/${encodeURIComponent(s.siret || '')}`;
        const statutsDeposited = localStorage.getItem(`ccmvr_statuts_${s.siret || 'default'}`) || 'Statuts_Certifies_Loi1901_CCMVR.pdf (Certifiés conformes)';
        const apiEnt = fin.getEnrichedApiEntrepriseData(s);
        const leCompteAssoDocs = fin.getLeCompteAssoChecklist(s);

        const statutsDocItem = leCompteAssoDocs.find(x => x.id === 'STATUTS');
        const dirigeantsDocItem = leCompteAssoDocs.find(x => x.id === 'DIRIGEANTS');
        const pvDocItem = leCompteAssoDocs.find(x => x.id === 'PV_AG');
        const bilanDocItem = leCompteAssoDocs.find(x => x.id === 'CR_DERNIER');
        const budgetDocItem = leCompteAssoDocs.find(x => x.id === 'BUDGET_PREV');

        // Sélection prioritaire du document officiel le plus récent (uniquement si URL réelle disponible)
        const docStatuts = (statutsDocItem?.url ? statutsDocItem : null) || (apiEnt.documents_rna || []).find(d => (d.code === 'STC' || d.type_code === 'STC') && d.url);
        const docDirigeants = (dirigeantsDocItem?.url ? dirigeantsDocItem : null) || (apiEnt.documents_rna || []).find(d => (d.code === 'LDC' || d.type_code === 'LDC') && d.url);
        const docPv = (pvDocItem?.url ? pvDocItem : null) || (apiEnt.documents_rna || []).find(d => (d.code === 'PV' || d.type_code === 'PV') && d.url);
        const docBilan = (bilanDocItem?.url ? bilanDocItem : null) || (apiEnt.documents_dac || []).find(d => d.url && ((d.nom || '').toLowerCase().includes('bilan') || (d.nom || '').toLowerCase().includes('cr2')));
        const docBudget = (budgetDocItem?.url ? budgetDocItem : null) || (apiEnt.documents_dac || []).find(d => d.url && ((d.nom || '').toLowerCase().includes('budget') || (d.nom || '').toLowerCase().includes('bp')));

        // Déclenchement automatique unique de la synchro API Entreprise si non encore chargée
        if ((apiEnt.source_api || '').startsWith('Non synchronisé') && (s.siret || s.rna)) {
            setTimeout(() => this.refreshAssoApiEntreprise(false), 50);
        }

        const ibanRedirectAlertHtml = '';

        const esc = window.CCMVR.escapeHtml || ((x) => String(x ?? ''));
        const activeDocFilter = this.assoDocFilter || 'tous';
        const filteredDocs = activeDocFilter === 'manquants'
            ? leCompteAssoDocs.filter(d => d.status !== 'GREEN')
            : (activeDocFilter === 'courants'
                ? leCompteAssoDocs.filter(d => d.status === 'GREEN')
                : leCompteAssoDocs);
        const leCompteAssoTableRowsHtml = filteredDocs.map(d => {
            const safeNom = (d.nomFichier || d.nom).replace(/'/g, "\\'");
            const safeDocType = d.nom.replace(/'/g, "\\'");
            const structKey = s.id || s.siret || 'default';

            // Code visuel 3 états :
            // - RED (rouge clair) : Manquant
            // - YELLOW (jaune clair) : Validité antérieure / retard -> bouton Téléverser ou Valider inchangé
            // - GREEN (vert clair) : Conforme & à jour ou certifié inchangé pour l'exercice
            let rowClass = 'border-b border-emerald-200 bg-emerald-50/50 hover:bg-emerald-100/50 border-l-4 border-l-emerald-500 transition text-xs';
            let validiteHtml = '';
            let actionsHtml = '';

            if (d.status === 'RED') {
                rowClass = 'border-b border-rose-200 bg-rose-50/70 hover:bg-rose-100/60 border-l-4 border-l-rose-500 transition text-xs';
                validiteHtml = `
                    <div class="space-y-0.5">
                        <span class="px-2.5 py-1 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300 inline-flex items-center gap-1.5 shadow-2xs">
                            <span class="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse"></span>
                            🔴 Manquant
                        </span>
                        <div class="text-[9px] font-bold text-rose-700 leading-tight">${d.statusReason}</div>
                    </div>
                `;
                actionsHtml = `
                    <label class="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 transition shadow-2xs cursor-pointer">
                        <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                        <span>Téléverser</span>
                        <input type="file" accept=".pdf,.doc,.docx" class="hidden" onchange="CCMVR.App.handleDocFileUpload(this, '${d.id}', '${structKey}')"/>
                    </label>
                `;
            } else if (d.status === 'YELLOW') {
                rowClass = 'border-b border-amber-200 bg-amber-50/60 hover:bg-amber-100/60 border-l-4 border-l-amber-500 transition text-xs';
                validiteHtml = `
                    <div class="space-y-0.5">
                        <span class="px-2.5 py-1 rounded-md text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 font-mono-code inline-flex items-center gap-1.5 shadow-2xs">
                            <span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping"></span>
                            🟡 ${d.validite} (Retard)
                        </span>
                        <div class="text-[9px] font-bold text-amber-800 leading-tight">${d.statusReason}</div>
                    </div>
                `;
                actionsHtml = `
                    <div class="inline-flex items-center gap-1.5 justify-end">
                        <label class="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 transition shadow-2xs cursor-pointer" title="Téléverser une version actualisée">
                            <i data-lucide="upload" class="w-3.5 h-3.5"></i>
                            <span>Téléverser</span>
                            <input type="file" accept=".pdf,.doc,.docx" class="hidden" onchange="CCMVR.App.handleDocFileUpload(this, '${d.id}', '${structKey}')"/>
                        </label>
                        ${d.canConfirmUnchanged ? `
                            <button type="button" onclick="CCMVR.App.confirmDocUnchanged('${d.id}', '${structKey}')" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition shadow-2xs" title="Certifier que ce document est toujours valable pour l'exercice en cours">
                                ✓ Toujours valable
                            </button>
                        ` : ''}
                        ${(d.url || d.storage_path) ? `
                            <button type="button" onclick="CCMVR.App.openDocumentPreviewModal({ title: '${safeNom}', url: '${d.url || ''}', storagePath: '${d.storage_path || ''}', date: '${d.dateCharge || ''}', type: '${safeDocType}', source: 'Le Compte Asso / DJEPVA', docId: '${d.id}', structKey: '${structKey}' })" class="px-2 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded text-xs font-bold inline-flex items-center gap-1 transition shadow-2xs" title="Visualiser le document PDF">
                                <i data-lucide="eye" class="w-3.5 h-3.5 text-blue-600"></i>
                            </button>
                            <button type="button" onclick="CCMVR.App.downloadDocumentOrAttestation({ title: '${safeNom}', url: '${d.url || ''}', storagePath: '${d.storage_path || ''}', date: '${d.dateCharge || ''}', type: '${safeDocType}', source: 'Le Compte Asso / DJEPVA', docId: '${d.id}', structKey: '${structKey}' })" class="px-2 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded text-xs font-bold inline-flex items-center gap-1 transition shadow-2xs" title="Télécharger le fichier PDF">
                                <i data-lucide="download" class="w-3.5 h-3.5 text-slate-700"></i>
                            </button>
                        ` : ''}
                    </div>
                `;
            } else {
                // GREEN
                validiteHtml = `
                    <div class="space-y-0.5">
                        <span class="px-2.5 py-1 rounded-md text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 font-mono-code inline-flex items-center gap-1.5 shadow-2xs">
                            <span class="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                            🟢 ${d.statusLabel}
                        </span>
                        <div class="text-[9px] text-emerald-700 font-semibold leading-tight">${d.statusReason || 'Conforme pour l\'exercice'}</div>
                    </div>
                `;
                actionsHtml = `
                    <div class="inline-flex items-center gap-1.5 justify-end">
                        ${(d.url || d.storage_path) ? `
                            <button type="button" onclick="CCMVR.App.openDocumentPreviewModal({ title: '${safeNom}', url: '${d.url || ''}', storagePath: '${d.storage_path || ''}', date: '${d.dateCharge || ''}', type: '${safeDocType}', source: 'Le Compte Asso / DJEPVA', docId: '${d.id}', structKey: '${structKey}' })" class="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition shadow-2xs">
                                <i data-lucide="eye" class="w-3.5 h-3.5 text-blue-600"></i> Visualiser
                            </button>
                            <button type="button" onclick="CCMVR.App.downloadDocumentOrAttestation({ title: '${safeNom}', url: '${d.url || ''}', storagePath: '${d.storage_path || ''}', date: '${d.dateCharge || ''}', type: '${safeDocType}', source: 'Le Compte Asso / DJEPVA', docId: '${d.id}', structKey: '${structKey}' })" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition shadow-2xs" title="Télécharger le vrai document PDF">
                                <i data-lucide="download" class="w-3.5 h-3.5 text-blue-600"></i> Télécharger
                            </button>
                        ` : ''}
                        <label class="px-2 py-1 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer" title="Remplacer le document">
                            <span>Modifier</span>
                            <input type="file" accept=".pdf,.doc,.docx" class="hidden" onchange="CCMVR.App.handleDocFileUpload(this, '${d.id}', '${structKey}')"/>
                        </label>
                    </div>
                `;
            }

            const esc = window.CCMVR.escapeHtml || ((x) => String(x ?? ''));
            return `
            <tr class="${rowClass}">
                <td class="py-2.5 px-3 font-bold text-slate-900">
                    <div class="flex items-center gap-1.5">
                        <span>${esc(d.nom)}</span>
                        ${d.isMandatoryAnnual ? '<span class="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-blue-100 text-blue-800 shrink-0" title="Pièce annuelle obligatoire">Annuel</span>' : ''}
                    </div>
                </td>
                <td class="py-2.5 px-3 text-slate-600 font-medium">
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold ${d.origine === 'RNA' ? 'bg-indigo-100 text-indigo-800' : (d.origine === 'INSEE' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700')}">
                        ${esc(d.origine)}
                    </span>
                </td>
                <td class="py-2.5 px-3 font-mono-code text-[11px] ${d.nomFichier === 'Non défini' || d.nomFichier === 'Non déposé' ? 'text-rose-600 font-bold italic' : 'text-slate-700'}">${esc(d.nomFichier)}</td>
                <td class="py-2.5 px-3 text-slate-600 text-[11px] whitespace-nowrap">${esc(d.dateCharge || '—')}</td>
                <td class="py-2.5 px-3">${validiteHtml}</td>
                <td class="py-2.5 px-3 text-right whitespace-nowrap">
                    ${actionsHtml}
                </td>
            </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div class="space-y-6">
                <!-- Bandeau Officiel : Mon Identité SIREN, Statuts & Documents -->
                <div class="p-6 rounded-3xl bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 text-white shadow-xl border border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div class="space-y-1.5">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5">
                                <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                                Identité Juridique SIREN & Répertoire National (INSEE / RNA)
                            </span>
                            <span class="font-mono-code text-xs px-2.5 py-0.5 rounded-md bg-white/10 text-indigo-200 font-bold">
                                SIRET : ${(s.siret || '').replace(/\s+/g, '') || '—'}
                            </span>
                        </div>
                        <h1 class="text-2xl font-black text-white tracking-tight">${esc(s.nom_officiel || 'Mon Association')}</h1>
                        <p class="text-xs text-slate-300 max-w-2xl leading-relaxed">
                            Fiche d'identité certifiée, statuts déposés en Préfecture et souscription au Contrat d'Engagement Républicain. Vos données officielles sont verrouillées et protégées pour sécuriser vos demandes de subventions CCMVR.
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button onclick="CCMVR.App.switchTab('asso_conventions')" class="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-xs font-bold flex items-center gap-2 shadow transition">
                            <i data-lucide="clipboard-list" class="w-4 h-4 text-emerald-400"></i> Suivre mes Demandes
                        </button>
                        <button onclick="CCMVR.App.switchTab('asso_demande')" class="px-4 py-2.5 bg-indigo-600/80 hover:bg-indigo-600 text-white border border-indigo-400/30 rounded-xl text-xs font-bold flex items-center gap-2 shadow transition">
                            <i data-lucide="file-plus" class="w-4 h-4 text-indigo-200"></i> Déposer une Subvention →
                        </button>
                    </div>
                </div>

                ${ibanRedirectAlertHtml}

                <!-- Guide visuel dynamique des formulaires (Vert clair / Jaune clair / Rouge clair) -->
                <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-white border border-slate-200 rounded-2xl shadow-2xs">
                    <div class="flex items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0"></span>
                        <span class="text-xs font-bold text-slate-900">Guide visuel dynamique de saisie du formulaire :</span>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 text-xs">
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold">
                            <span class="w-2 h-2 rounded-full bg-emerald-600"></span> Vert clair : Bien renseigné
                        </span>
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-950 border border-amber-300 font-bold">
                            <span class="w-2 h-2 rounded-full bg-amber-500"></span> Jaune clair : Facultatif (non bloquant)
                        </span>
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-950 border border-rose-300 font-extrabold">
                            <span class="w-2 h-2 rounded-full bg-rose-600 animate-pulse"></span> Rouge clair : Obligatoire (bloquant)
                        </span>
                    </div>
                </div>

                <div class="space-y-6">
                    <!-- Identification Légale & Interrogation API Gouv SIRET -->
                    <div class="card-minimal card-accent-blue p-6 space-y-4">
                            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                <div>
                                    <div class="flex items-center gap-2">
                                        <h2 class="text-base font-extrabold text-slate-900">1. Identité Légale Certifiée de l'Association (INSEE / RNA)</h2>
                                        <span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">🔒 Lecture Seule Certifiée</span>
                                    </div>
                                    <p class="text-xs text-slate-500 mt-0.5">Les données administratives du siège sont issues des répertoires officiels de l'État.</p>
                                </div>
                            </div>

                            <!-- Avertissement officiel Le Compte Asso / Service-Public.fr -->
                            <div class="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 text-[11px] text-amber-950 leading-relaxed space-y-1">
                                <div class="font-extrabold flex items-center gap-1.5 text-amber-900">
                                    <span>ℹ️ Données légales verrouillées en lecture seule (Sécurité juridique & Trésor Public / DDFiP) :</span>
                                </div>
                                <p>
                                    Si la dénomination officielle ou l'adresse du siège social de votre association est inexacte ou a changé, merci de mettre à jour votre fiche SIRET/SIREN sur <a href="https://lecompteasso.associations.gouv.fr" target="_blank" rel="noopener" class="underline font-bold text-blue-800 hover:text-blue-950">Le Compte Asso / Service-Public.fr</a>, puis cliquez sur le bouton d'actualisation ci-dessous.
                                </p>
                            </div>

                            <form onsubmit="CCMVR.App.handleSaveAssoProfil(event)" novalidate class="space-y-4 text-xs">
                                <input type="hidden" id="asso-id" value="${s.id || ''}"/>
                                <div class="flex flex-col sm:flex-row gap-2">
                                    <div class="flex-1">
                                        <label class="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                                            <span>N° SIRET Officiel (14 chiffres) *</span>
                                            <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifié INSEE</span>
                                        </label>
                                        <input type="text" id="asso-siret" readonly required value="${esc(s.siret || '')}" class="input-clean font-mono-code font-bold bg-slate-100 text-slate-800 border-slate-300 cursor-not-allowed"/>
                                        <div class="text-[11px] text-slate-500 mt-1">
                                            SIREN détecté (Unité légale tous locaux) : <strong class="font-mono-code text-blue-700">${(s.siret || '').replace(/\s+/g, '').slice(0, 9) || '—'}</strong>
                                        </div>
                                    </div>
                                    <div class="sm:pt-5">
                                        <button type="button" id="btn-asso-apigouv" onclick="CCMVR.App.triggerApiGouvLookup()" class="w-full sm:w-auto px-4 py-2.5 btn-accent text-xs font-extrabold flex items-center justify-center gap-2 transition">
                                            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
                                            <span>Actualiser via API Gouv / INSEE</span>
                                        </button>
                                    </div>
                                </div>

                                <div id="asso-apigouv-status" class="hidden rounded-xl p-3 text-xs font-semibold"></div>

                                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                    <div class="sm:col-span-2">
                                        <label class="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                                            <span>Dénomination officielle (JOAFE / INSEE) *</span>
                                            <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifiée</span>
                                        </label>
                                        <input type="text" id="asso-nom" readonly required value="${esc(s.nom_officiel || '')}" class="input-clean font-bold bg-slate-100 text-slate-900 border-slate-300 cursor-not-allowed"/>
                                    </div>
                                    <div>
                                        <label class="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                                            <span>Numéro RNA Préfecture (W...)</span>
                                            <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifié</span>
                                        </label>
                                        <input type="text" id="asso-rna" readonly value="${esc(s.rna || '')}" placeholder="Ex: W431000214" class="input-clean font-mono-code font-bold text-indigo-700 bg-slate-100 border-slate-300 cursor-not-allowed"/>
                                    </div>
                                    <div>
                                        <label class="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                                            <span>Adresse du siège social</span>
                                            <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifiée</span>
                                        </label>
                                        <input type="text" id="asso-adresse" readonly value="${esc(s.adresse_siege || '')}" class="input-clean bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                                    </div>
                                    <div>
                                        <label class="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                                            <span>Code Postal</span>
                                            <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifié</span>
                                        </label>
                                        <input type="text" id="asso-cp" readonly value="${esc(s.code_postal || '')}" class="input-clean font-mono-code bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                                    </div>
                                    <div>
                                        <label class="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                                            <span>Commune</span>
                                            <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifiée</span>
                                        </label>
                                        <input type="text" id="asso-ville" readonly value="${esc(s.ville || '')}" class="input-clean bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                                    </div>
                                </div>

                                <!-- Organisation de la Gouvernance & Bureau de l'Association -->
                                <div class="border-t border-slate-100 pt-3 space-y-3">
                                    <div class="flex items-center justify-between">
                                        <div class="text-xs font-extrabold uppercase tracking-wide text-slate-900">Organisation du Bureau & Gouvernance</div>
                                        <span class="text-[10px] text-slate-500 font-semibold">Présidence • Co-présidence • Bureau collégial</span>
                                    </div>
                                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div>
                                            <label class="block font-semibold text-slate-700 mb-1">Type d'organisation du bureau *</label>
                                            <select id="asso-gov-type" class="input-clean font-bold text-slate-800">
                                                <option value="PRESIDENCE_UNIQUE" ${(s.gov_type || 'PRESIDENCE_UNIQUE') === 'PRESIDENCE_UNIQUE' ? 'selected' : ''}>Présidence unique</option>
                                                <option value="CO_PRESIDENCE" ${s.gov_type === 'CO_PRESIDENCE' ? 'selected' : ''}>Co-présidence</option>
                                                <option value="BUREAU_COLLEGIAL" ${s.gov_type === 'BUREAU_COLLEGIAL' ? 'selected' : ''}>Bureau collégial (Direction partagée)</option>
                                            </select>
                                        </div>
                                        <div class="sm:col-span-2">
                                            <label class="block font-semibold text-slate-700 mb-1">Nom / Prénom des membres du bureau ou bureau collégial *</label>
                                            <input type="text" id="asso-gov-membres" value="${esc(s.gov_membres || `${s.representant_prenom || ''} ${s.representant_nom || ''} (${s.representant_fonction || 'Président'})`.trim())}" placeholder="Ex: Jean DUPONT (Président), Marie MARTIN (Secrétaire), Paul DURAND (Trésorier)" class="input-clean font-medium"/>
                                        </div>
                                    </div>

                                    <!-- Coordonnées directes de la Gouvernance & Coordonnées générales -->
                                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                                        <div>
                                            <label class="block text-[11px] font-bold text-indigo-950 mb-1">E-mail direct de la Gouvernance *</label>
                                            <input type="email" id="asso-gov-email" value="${esc(s.gov_email || s.email_contact || '')}" placeholder="president@association.fr" class="input-clean font-semibold bg-white"/>
                                        </div>
                                        <div>
                                            <label class="block text-[11px] font-bold text-indigo-950 mb-1">Tél direct de la Gouvernance *</label>
                                            <input type="tel" id="asso-gov-tel" value="${esc(s.gov_tel || s.telephone || '')}" placeholder="06 12 34 56 78" class="input-clean font-semibold bg-white font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-[11px] font-bold text-slate-700 mb-1">E-mail général de l'association *</label>
                                            <input type="email" id="asso-general-email" value="${esc(s.email_contact || '')}" placeholder="contact@association.fr" class="input-clean bg-white"/>
                                        </div>
                                        <div>
                                            <label class="block text-[11px] font-bold text-slate-700 mb-1">Tél général de l'association</label>
                                            <input type="tel" id="asso-general-tel" value="${esc(s.telephone || '')}" placeholder="04 71 66 00 00" class="input-clean bg-white font-mono-code"/>
                                        </div>
                                    </div>
                                </div>

                                <div class="border-t border-slate-100 pt-3 space-y-3">
                                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div>
                                            <div class="text-xs font-bold text-slate-900">Personnes habilitées à signer (Président, Trésorier, Secrétaire...)</div>
                                            <p class="text-[11px] text-slate-500">Liste des dirigeants statutairement ou mandatés pour signer les conventions et le CER.</p>
                                        </div>
                                        <button type="button" onclick="CCMVR.App.openAddSignataireModal('${s.id}')" class="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-2xs shrink-0">
                                            + Ajouter un signataire habilité
                                        </button>
                                    </div>

                                    <div class="space-y-2">
                                        ${store.getSignatairesHabilites(s.id).map(sig => `
                                            <div class="p-3 bg-white rounded-xl border ${sig.est_defaut ? 'border-blue-300 ring-1 ring-blue-200' : 'border-slate-200'} flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs shadow-2xs">
                                                <div class="flex items-center gap-2.5 flex-wrap">
                                                    <span class="w-2.5 h-2.5 rounded-full ${sig.est_defaut ? 'bg-emerald-500' : 'bg-slate-300'} shrink-0"></span>
                                                    <strong class="text-slate-900 font-bold">${esc(sig.prenom)} ${esc(sig.nom)}</strong>
                                                    <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">${esc(sig.fonction)}</span>
                                                    ${sig.est_defaut ? `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">Signataire par défaut</span>` : ''}
                                                    ${sig.email ? `<span class="text-[11px] text-slate-500">(${esc(sig.email)})</span>` : ''}
                                                </div>
                                                <div class="flex items-center gap-1.5 shrink-0">
                                                    ${!sig.est_defaut ? `
                                                        <button type="button" onclick="CCMVR.App.setDefaultSignataire('${s.id}', '${sig.id}')" class="px-2.5 py-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded transition">
                                                            Définir par défaut
                                                        </button>
                                                        <button type="button" onclick="CCMVR.App.deleteSignataire('${s.id}', '${sig.id}')" class="p-1 text-slate-400 hover:text-rose-600 rounded transition" title="Supprimer ce signataire">
                                                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                                                        </button>
                                                    ` : ''}
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                    <input type="hidden" id="asso-rep-prenom" value="${s.representant_prenom || ''}"/>
                                    <input type="hidden" id="asso-rep-nom" value="${s.representant_nom || ''}"/>
                                    <input type="hidden" id="asso-rep-fonction" value="${s.representant_fonction || 'Président(e)'}"/>
                                </div>

                                <div id="asso-iban-section" class="border-t border-slate-100 pt-3">
                                    <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                                        <div>
                                            <span class="text-xs font-bold text-slate-900">Coordonnées Bancaires (Contrôle Modulo 97)</span>
                                            <span class="ml-2 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold">Obligatoire pour toute subvention financière</span>
                                        </div>
                                    </div>
                                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div class="sm:col-span-2">
                                            <label class="block font-semibold text-slate-700 mb-1">IBAN (27 caractères France — obligatoire pour demande financière)</label>
                                            <input type="text" id="asso-iban" value="${s.iban || ''}" placeholder="Ex: FR76 ...." oninput="CCMVR.App.checkIbanLive(this.value)" class="input-clean font-mono-code bg-white"/>
                                            <div id="iban-live-feedback" class="text-[11px] mt-1 font-medium ${!hasIban ? 'text-blue-700' : (ibanCheck.valid ? 'text-emerald-600' : 'text-rose-600')}">
                                                ${ibanCheck.message}
                                            </div>
                                        </div>
                                        <div>
                                            <label class="block font-semibold text-slate-700 mb-1">Code BIC / SWIFT</label>
                                            <input type="text" id="asso-bic" value="${s.bic || ''}" placeholder="Ex: AGRIFRPP" class="input-clean font-mono-code bg-white"/>
                                        </div>
                                    </div>
                                </div>

                                <div class="flex justify-end pt-2">
                                    ${store.hasAssoPermission('edit_profil') ? `
                                        <button type="submit" class="px-5 py-2.5 btn-primary text-xs font-bold">
                                            Enregistrer
                                        </button>
                                    ` : `
                                        <span class="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
                                            🔒 Compte secondaire en lecture seule sur la fiche identité / IBAN
                                        </span>
                                    `}
                                </div>
                            </form>
                        </div>

                        <!-- Section 2 : Statuts Officiels, Objet Social & API Entreprise v4 DJEPVA -->
                        <div class="card-minimal card-accent-indigo p-6 space-y-4">
                            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                <div>
                                    <span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-extrabold uppercase">API Entreprise v4 (associations_djepva + INSEE)</span>
                                    <h2 class="text-base font-extrabold text-slate-900 mt-1">2. Statuts Officiels RNA, Objet Social & Pièces Préfectorales</h2>
                                </div>
                                <div class="flex flex-wrap items-center gap-2">
                                    ${docStatuts ? `
                                        <button type="button" onclick="CCMVR.App.openAssoOfficialDoc('STATUTS')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition">
                                            <i data-lucide="eye" class="w-3.5 h-3.5"></i> Statuts PDF (API État)
                                        </button>
                                    ` : ''}
                                    ${docDirigeants ? `
                                        <button type="button" onclick="CCMVR.App.openAssoOfficialDoc('DIRIGEANTS')" class="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition">
                                            <i data-lucide="eye" class="w-3.5 h-3.5"></i> Dirigeants PDF
                                        </button>
                                    ` : ''}
                                    ${docPv ? `
                                        <button type="button" onclick="CCMVR.App.openAssoOfficialDoc('PV_AG')" class="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition">
                                            <i data-lucide="eye" class="w-3.5 h-3.5"></i> PV AG PDF
                                        </button>
                                    ` : ''}
                                    ${docBilan ? `
                                        <button type="button" onclick="CCMVR.App.openAssoOfficialDoc('CR_DERNIER')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs transition">
                                            <i data-lucide="eye" class="w-3.5 h-3.5"></i> Bilan (${esc(docBilan.annee_validite || docBilan.validite || 'Clos')})
                                        </button>
                                    ` : ''}
                                    ${docBudget ? `
                                        <button type="button" onclick="CCMVR.App.openAssoOfficialDoc('BUDGET_PREV')" class="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs transition">
                                            <i data-lucide="eye" class="w-3.5 h-3.5"></i> Budget (${esc(docBudget.annee_validite || docBudget.validite || 'En cours')})
                                        </button>
                                    ` : ''}
                                    <a id="asso-link-joafe" href="${joafeUrl}" target="_blank" rel="noopener" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition">
                                        <i data-lucide="external-link" class="w-3.5 h-3.5"></i> JOAFE
                                    </a>
                                </div>
                            </div>

                            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                                <div class="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                    <span class="text-[10px] font-bold uppercase text-slate-400 block">Objet social statutaire (DJEPVA / RNA)</span>
                                    <strong id="asso-statut-objet" class="text-slate-900 mt-0.5 block">${(window.CCMVR.escapeHtml || (x => x))(apiEnt.objet || apiEnt.objet_social || s.objet_social || 'Objet associatif non synchronisé')}${apiEnt.code_ape ? ` (${(window.CCMVR.escapeHtml || (x => x))(apiEnt.code_ape)})` : ''}</strong>
                                </div>
                                <div class="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                    <span class="text-[10px] font-bold uppercase text-slate-400 block">Création, Multi-locaux & Fiscalité</span>
                                    <strong id="asso-statut-date" class="text-slate-900 font-mono-code mt-0.5 block">Créée le ${(window.CCMVR.escapeHtml || (x => x))(apiEnt.date_creation || '—')} • ${(apiEnt.nb_etablissements ?? apiEnt.nb_etablissements_locaux ?? 1)} local(aux)</strong>
                                    <span class="text-[10px] text-slate-500 block mt-0.5">${(window.CCMVR.escapeHtml || (x => x))(apiEnt.regime || apiEnt.regime_fiscal || 'Association Loi 1901')}</span>
                                </div>
                                <div class="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
                                    <span class="text-[10px] font-bold uppercase text-emerald-700 block">Statut Administratif Préfecture</span>
                                    <strong id="asso-statut-etat" class="text-emerald-900 mt-0.5 block">✓ Association Active (RNA ${(window.CCMVR.escapeHtml || (x => x))(apiEnt.rna || s.rna || '—')})</strong>
                                    <span class="text-[10px] text-emerald-700 block mt-0.5">${apiEnt.eligibilite_cec ? '✓ Éligible CEC' : 'Standard Loi 1901'}</span>
                                </div>
                            </div>
                        </div>

                        <!-- 3. Contrat d'Engagement Républicain (CER) -->
                        <div class="card-minimal card-accent-emerald p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div class="flex items-center gap-3">
                                <div class="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                                    <i data-lucide="shield-check" class="w-5 h-5 text-emerald-700"></i>
                                </div>
                                <div>
                                    <div class="flex items-center gap-2">
                                        <h2 class="text-sm font-extrabold text-slate-900">3. Contrat d'Engagement Républicain (CER)</h2>
                                        <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase">Décret 2021-1947</span>
                                    </div>
                                    <p class="text-[11px] text-slate-600 mt-0.5">
                                        Engagement républicain requis lors du dépôt de chaque demande (souscription expresse à l'Étape 3) • Signataire déclaré : <strong>${esc(s.signataire_cer_nom || s.representant_nom || 'Représentant habilité')}</strong>
                                    </p>
                                </div>
                            </div>
                            <button type="button" onclick="CCMVR.App.openCerModal()" class="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-xl text-xs font-extrabold shrink-0 transition flex items-center gap-2 shadow-2xs">
                                <i data-lucide="file-text" class="w-4 h-4 text-emerald-700"></i>
                                Consulter les 7 engagements du CER
                            </button>
                        </div>
                    </div>

                <!-- Section 2B : Synchronisation Le Compte Asso (lecompteasso.associations.gouv.fr) & Démarches DJEPVA -->
                <div class="card-minimal card-accent-blue p-6 space-y-4">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                        <div class="flex items-center gap-3">
                            <span class="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-700 to-indigo-800 text-white flex items-center justify-center font-black text-sm shadow-sm">
                                🏛️
                            </span>
                            <div>
                                <div class="flex items-center gap-2">
                                    <h2 class="text-base font-extrabold text-slate-900">Synchronisation des 10 Pièces sur « Le Compte Asso » (Gouv.fr)</h2>
                                    <span class="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-extrabold uppercase">DJEPVA • Gouv.fr</span>
                                </div>
                                <p class="text-xs text-slate-500">
                                    Conformément au principe « Dites-le-nous une fois », tenez à jour vos pièces administratives sur 
                                    <a href="https://lecompteasso.associations.gouv.fr/" target="_blank" rel="noopener" class="text-blue-700 font-bold underline hover:text-blue-900">lecompteasso.associations.gouv.fr</a> 
                                    pour que la CCMVR les synchronise automatiquement par flux d'État.
                                </p>
                            </div>
                        </div>
                        <a href="https://lecompteasso.associations.gouv.fr/" target="_blank" rel="noopener" class="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm transition shrink-0">
                            <i data-lucide="external-link" class="w-4 h-4"></i> Consulter les documents sur Le Compte Asso ↗
                        </a>
                    </div>

                    <!-- Règle de conformité selon montant demandé (< 23 000 € vs ≥ 23 000 €) -->
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div class="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-xl flex items-start gap-2.5">
                            <div class="p-1 rounded bg-emerald-100 text-emerald-800 shrink-0 font-bold">✓</div>
                            <div>
                                <strong class="text-emerald-950 font-extrabold block">Demande &lt; 23 000 € (Procédure Allégée) :</strong>
                                <p class="text-emerald-900 text-[11px] mt-0.5">
                                    Le téléversement des 10 pièces n'est <strong>pas strictement nécessaire</strong> pour le dépôt et l'instruction de votre demande simplifiée par le Pôle Métier.
                                </p>
                            </div>
                        </div>
                        <div class="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl flex items-start gap-2.5">
                            <div class="p-1 rounded bg-amber-100 text-amber-900 shrink-0 font-bold">⚠️</div>
                            <div>
                                <strong class="text-amber-950 font-extrabold block">Demande ≥ 23 000 € (Seuil Légal Conventionnel) :</strong>
                                <p class="text-amber-950 text-[11px] mt-0.5">
                                    Le dépôt complet et à jour de l'ensemble des pièces ci-dessous sur <strong>Le Compte Asso</strong> est <strong>indispensable</strong> (Art. L. 1611-4 CGCT & Loi n° 2000-321) pour permettre le visa obligatoire du Contrôleur de Gestion.
                                </p>
                            </div>
                        </div>
                    </div>

                    <!-- Tableau officiel de conformité des 10 documents Le Compte Asso -->
                    <div class="card-minimal overflow-hidden border border-slate-200">
                        <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2">
                                <span class="text-xs font-bold text-slate-800 uppercase tracking-wider">Liste des documents de l'association</span>
                                <span class="text-[10px] text-slate-500 font-medium">(Flux Ministère de l'Intérieur / RNA + DJEPVA)</span>
                            </div>
                            <div class="flex items-center gap-1.5 text-xs">
                                <button type="button" onclick="CCMVR.App.refreshAssoApiEntreprise(true)" class="px-2.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold transition" title="Synchroniser les pièces déposées sur Le Compte Asso / RNA">
                                    🔄 Actualiser (API État)
                                </button>
                                <span class="text-slate-500 text-[11px] ml-1">Afficher :</span>
                                <button type="button" onclick="CCMVR.App.setAssoDocFilter('tous')" class="px-2.5 py-0.5 rounded text-[10px] font-bold transition ${activeDocFilter === 'tous' ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}">Tous (${leCompteAssoDocs.length})</button>
                                <button type="button" onclick="CCMVR.App.setAssoDocFilter('manquants')" class="px-2.5 py-0.5 rounded text-[10px] font-bold transition ${activeDocFilter === 'manquants' ? 'bg-rose-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}">À compléter (${leCompteAssoDocs.filter(x => x.status !== 'GREEN').length})</button>
                                <button type="button" onclick="CCMVR.App.setAssoDocFilter('courants')" class="px-2.5 py-0.5 rounded text-[10px] font-bold transition ${activeDocFilter === 'courants' ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}">Conformes (${leCompteAssoDocs.filter(x => x.status === 'GREEN').length})</button>
                            </div>
                        </div>

                        <!-- Légende épurée du code visuel de conformité (Vert / Jaune / Rouge) -->
                        <div class="px-4 py-2 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center gap-3 text-[11px]">
                            <span class="font-bold text-slate-700">Code visuel de conformité :</span>
                            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200 font-bold">
                                <span class="w-2 h-2 rounded-full bg-emerald-500"></span> Vert clair : Document 100% à jour ou validé inchangé
                            </span>
                            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                                <span class="w-2 h-2 rounded-full bg-amber-500"></span> Jaune clair : Validité antérieure / retard (cliquer pour Mettre à jour ou Valider inchangé)
                            </span>
                            <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-50 text-rose-900 border border-rose-200 font-bold">
                                <span class="w-2 h-2 rounded-full bg-rose-500"></span> Rouge clair : Document manquant
                            </span>
                        </div>

                        <div class="overflow-x-auto">
                            <table class="w-full text-left border-collapse">
                                <thead>
                                    <tr class="border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase bg-slate-50/60">
                                        <th class="py-2.5 px-3">Modèle / Type</th>
                                        <th class="py-2.5 px-3">Origine</th>
                                        <th class="py-2.5 px-3">Nom du document</th>
                                        <th class="py-2.5 px-3">Chargé le</th>
                                        <th class="py-2.5 px-3">Validité</th>
                                        <th class="py-2.5 px-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="asso-documents-tbody">
                                    ${leCompteAssoTableRowsHtml}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;

        setTimeout(() => {
            if (!store.hasAssoPermission('edit_profil')) {
                const formEl = container.querySelector('form');
                if (formEl) {
                    formEl.querySelectorAll('input, select, textarea, button[type="submit"]').forEach(el => {
                        el.disabled = true;
                    });
                }
            }
            this.applyFormVisualFeedback(container);
            if (!container.dataset.feedbackBound) {
                container.addEventListener('input', () => this.applyFormVisualFeedback(container));
                container.addEventListener('change', () => this.applyFormVisualFeedback(container));
                container.dataset.feedbackBound = '1';
            }
        }, 10);
    },

    checkIbanLive(val) {
        const el = document.getElementById('iban-live-feedback');
        if (!el) return;
        if (!val || !val.trim()) {
            el.textContent = 'ℹ️ Facultatif à la création du compte — Requis uniquement lors du dépôt d\'une demande de subvention financière.';
            el.className = 'text-[11px] mt-1 font-medium text-blue-700';
            return;
        }
        const res = window.CCMVR.FinanceEngine.validateIBAN(val);
        el.textContent = res.message;
        el.className = `text-[11px] mt-1 font-medium ${res.valid ? 'text-emerald-600' : 'text-rose-600'}`;
    },

    async triggerApiGouvLookup() {
        const siretInput = document.getElementById('asso-siret');
        const btn = document.getElementById('btn-asso-apigouv');
        const statusBox = document.getElementById('asso-apigouv-status');
        const query = siretInput ? siretInput.value.trim() : '';

        if (!query || query.replace(/\s+/g, '').length < 3) {
            this.toast('Veuillez saisir un numéro SIREN, SIRET, RNA ou le nom de l\'association.', 'warning');
            if (siretInput) siretInput.focus();
            return;
        }

        const originalBtnHtml = btn ? btn.innerHTML : 'Auto-compléter via API Gouv';
        if (btn) {
            btn.disabled = true;
            btn.classList.add('opacity-80', 'cursor-wait');
            btn.innerHTML = `
                <svg class="animate-spin h-4 w-4 text-white inline-block" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                </svg>
                <span>Recherche API Gouv en cours...</span>
            `;
        }
        if (statusBox) {
            statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-blue-100/90 border border-blue-300 text-blue-900 flex items-center gap-2.5 animate-pulse';
            statusBox.innerHTML = `
                <div class="w-4 h-4 border-2 border-blue-700 border-t-transparent rounded-full animate-spin shrink-0"></div>
                <span>Interrogation en direct du répertoire national INSEE / RNA / API Recherche d'Entreprises (api.gouv.fr)... Veuillez patienter.</span>
            `;
            statusBox.classList.remove('hidden');
        }
        this.showLoader(true);

        try {
            const res = await window.CCMVR.FinanceEngine.lookupSiretApiGouv(query);
            if (!res || (res.found === false) || (!res.nom_officiel && !res.siren)) {
                if (statusBox) {
                    statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900';
                    statusBox.innerHTML = `⚠️ ${res?.error || 'Aucune structure trouvée.'} Vous pouvez compléter les champs manuellement.`;
                }
                this.toast(res?.error || 'Structure non trouvée sur API Gouv', 'warning');
                return;
            }

            if (document.getElementById('asso-siret')) document.getElementById('asso-siret').value = res.siret || query;
            if (document.getElementById('asso-nom')) document.getElementById('asso-nom').value = res.nom_officiel || '';
            if (document.getElementById('asso-rna')) document.getElementById('asso-rna').value = res.rna || '';
            if (document.getElementById('asso-adresse')) document.getElementById('asso-adresse').value = res.adresse_siege || '';
            if (document.getElementById('asso-cp')) document.getElementById('asso-cp').value = res.code_postal || '';
            if (document.getElementById('asso-ville')) document.getElementById('asso-ville').value = res.ville || '';

            const objEl = document.getElementById('asso-statut-objet');
            const dateEl = document.getElementById('asso-statut-date');
            const etatEl = document.getElementById('asso-statut-etat');
            const linkJoafe = document.getElementById('asso-link-joafe');
            const linkAnnuaire = document.getElementById('asso-link-annuaire');
            if (objEl) objEl.textContent = res.objet_social;
            if (dateEl) dateEl.textContent = res.date_creation || 'Inscrite au Répertoire Sirene';
            if (etatEl) etatEl.textContent = `✓ ${res.etat_administratif} ${res.rna ? `(RNA ${res.rna})` : ''}`;
            if (linkJoafe && res.joafe_url) linkJoafe.href = res.joafe_url;
            if (linkAnnuaire && res.annuaire_gouv_url) linkAnnuaire.href = res.annuaire_gouv_url;

            if (statusBox) {
                const esc = window.CCMVR.escapeHtml || ((x) => String(x ?? ''));
                statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-emerald-50 border border-emerald-300 text-emerald-900';
                statusBox.innerHTML = `✓ Données officielles synchronisées avec succès via API Gouv : <strong>${esc(res.nom_officiel)}</strong> (SIRET : ${esc(res.siret)}${res.rna ? ' — RNA : ' + esc(res.rna) : ''}).`;
            }
            this.toast(`Structure officielle & Statuts RNA identifiés : ${res.nom_officiel} !`, 'success');
        } catch (err) {
            if (statusBox) {
                statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-rose-50 border border-rose-300 text-rose-800';
                statusBox.innerHTML = `⚠️ Erreur lors de l'interrogation API Gouv : ${err.message}`;
            }
            this.toast(err.message, 'warning');
        } finally {
            this.showLoader(false);
            if (btn) {
                btn.disabled = false;
                btn.classList.remove('opacity-80', 'cursor-wait');
                btn.innerHTML = originalBtnHtml;
            }
            if (window.lucide) window.lucide.createIcons();
            this.applyFormVisualFeedback();
        }
    },

    async handleSaveAssoProfil(e) {
        e.preventDefault();
        if (!window.CCMVR.Store.hasAssoPermission('edit_profil')) {
            this.toast('Votre compte secondaire n\'est pas habilité à modifier la fiche identité ou l\'IBAN.', 'warning');
            return;
        }
        const ibanVal = (document.getElementById('asso-iban')?.value || '').trim();
        if (ibanVal) {
            const ibanCheck = window.CCMVR.FinanceEngine.validateIBAN(ibanVal);
            if (!ibanCheck.valid) {
                this.toast(ibanCheck.message, 'error');
                return;
            }
        }

        const store = window.CCMVR.Store;
        const currentStruct = store.state.structures.find(x => x.id === store.activeStructureId);
        const genEmail = (document.getElementById('asso-general-email')?.value || currentStruct?.email_contact || store.currentUser?.email || 'contact@association-ccmvr.fr').trim();
        const genTel = (document.getElementById('asso-general-tel')?.value || '').trim();
        const govType = document.getElementById('asso-gov-type')?.value || 'PRESIDENCE_UNIQUE';
        const govMembres = (document.getElementById('asso-gov-membres')?.value || '').trim();
        const govEmail = (document.getElementById('asso-gov-email')?.value || genEmail).trim();
        const govTel = (document.getElementById('asso-gov-tel')?.value || genTel).trim();

        const structId = document.getElementById('asso-id')?.value || store.activeStructureId;

        let existingGov = {};
        try {
            existingGov = JSON.parse(localStorage.getItem(`ccmvr_governance_${structId}`) || '{}');
        } catch (_) {}

        // Persistance locale des données étendues de gouvernance (en préservant les signataires habilités déclarés)
        const govData = {
            ...existingGov,
            gov_type: govType,
            gov_membres: govMembres,
            gov_email: govEmail,
            gov_tel: govTel,
            email_contact: genEmail,
            telephone: genTel
        };
        try {
            localStorage.setItem(`ccmvr_governance_${structId}`, JSON.stringify(govData));
            const curS = store.getCurrentStructure();
            if (curS?.siret) localStorage.setItem(`ccmvr_governance_${curS.siret}`, JSON.stringify(govData));
        } catch (_) {}

        const payload = {
            id: structId || null,
            siret: document.getElementById('asso-siret').value,
            nom_officiel: document.getElementById('asso-nom').value,
            nom_dusage: (store.getCurrentStructure()?.nom_dusage || document.getElementById('asso-nom').value),
            rna: document.getElementById('asso-rna').value,
            adresse_siege: document.getElementById('asso-adresse').value,
            code_postal: document.getElementById('asso-cp').value,
            ville: document.getElementById('asso-ville').value,
            representant_prenom: document.getElementById('asso-rep-prenom').value,
            representant_nom: document.getElementById('asso-rep-nom').value,
            representant_fonction: (document.getElementById('asso-rep-fonction')?.value || 'Président(e)').replace(/\s*\([^)]*\)\s*$/, '').trim(),
            iban: ibanVal,
            bic: document.getElementById('asso-bic').value,
            email_contact: genEmail,
            telephone: genTel,
            ...govData
        };

        this.showLoader(true);
        try {
            await store.saveStructure(payload);
            this.highlightIbanRequired = false;
            this.renderHeader();
            this.renderNavigation();
            this.toast(ibanVal
                ? 'Identité juridique et RIB/IBAN enregistrés avec succès ! Vous pouvez déposer vos demandes.'
                : 'Identité juridique enregistrée avec succès (sans IBAN pour l\'instant) !');
            // Maintien sur la page association courante sans redirection
            this.applyFormVisualFeedback();
        } catch (err) {
            this.toast('Erreur sauvegarde : ' + err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },




    // ==========================================================================
    // VALIDATION VISUELLE TEMPS RÉEL (VERT CLAIR / JAUNE CLAIR / ROUGE CLAIR)
    // ==========================================================================

    applyFormVisualFeedback(container = null) {
        const root = container || document.getElementById('app-main');
        if (!root) return;

        // 1. Contrôles formulaires textuels, number, email, tel, selects et textareas
        const controls = root.querySelectorAll('input:not([type="hidden"]):not([type="file"]):not([type="radio"]):not([type="checkbox"]), select, textarea');

        // Identifiants des champs obligatoires (bloquants)
        const blockingIds = new Set([
            'asso-siret', 'asso-nom', 'asso-gov-type', 'asso-gov-membres', 'asso-gov-email', 
            'asso-gov-tel', 'asso-general-email', 'asso-rep-prenom', 'asso-rep-nom', 
            'asso-rep-fonction', 'dem-pole', 'dem-intitule', 'dem-montant', 
            'simp-total-charges', 'simp-recette-propres', 'simp-treso', 
            'dem-cer-signataire',
            'signup-siret', 'signup-nom', 'signup-adresse', 'signup-cp', 'signup-ville',
            'signup-rep-prenom', 'signup-rep-nom', 'signup-rep-fonction', 'signup-email', 'signup-password'
        ]);

        const currentNature = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
        if (currentNature === 'NATURE') {
            blockingIds.delete('simp-total-charges');
            blockingIds.delete('simp-recette-propres');
            blockingIds.delete('simp-treso');
            blockingIds.delete('dem-montant');
        }

        controls.forEach(el => {
            if (el.closest('.no-feedback-style') || el.readOnly || el.disabled) return;

            // Déterminer si le champ est bloquant (obligatoire) ou non
            const isBlocking = el.hasAttribute('required') || 
                               el.getAttribute('aria-required') === 'true' || 
                               blockingIds.has(el.id);

            const val = el.value ? el.value.trim() : '';
            let isFilled = false;

            if (el.tagName === 'SELECT') {
                isFilled = Boolean(val && val !== '' && val !== 'null' && !val.startsWith('--'));
            } else if (el.type === 'number') {
                const n = parseFloat(val);
                if (el.id === 'dem-montant' || el.id === 'simp-total-charges' || el.id === 'simp-recette-propres') {
                    isFilled = !isNaN(n) && n > 0;
                } else {
                    isFilled = !isNaN(n) && val !== '';
                }
            } else if (el.id === 'signup-password') {
                isFilled = val.length >= 6;
            } else {
                isFilled = val.length > 0;
            }

            // Réinitialiser les classes
            el.classList.remove('field-status-green', 'field-status-yellow', 'field-status-red');

            if (isFilled) {
                // VERT CLAIR : Bien renseigné
                el.classList.add('field-status-green');
            } else if (isBlocking) {
                // ROUGE CLAIR : Non renseigné et bloquant (obligatoire)
                el.classList.add('field-status-red');
            } else {
                // JAUNE CLAIR : Non renseigné mais pas bloquant (facultatif)
                el.classList.add('field-status-yellow');
            }

            this.updateFieldLabelBadge(el, isFilled, isBlocking);
        });

        // 2. Gestion du groupe radio dem-nature
        const natureRadios = root.querySelectorAll('input[type="radio"][name="dem-nature"]');
        if (natureRadios.length > 0) {
            const hasChecked = Array.from(natureRadios).some(r => r.checked);
            natureRadios.forEach(r => {
                const card = r.closest('label');
                if (card) {
                    card.classList.remove('card-status-green', 'card-status-red', 'card-status-yellow');
                    if (r.checked) {
                        card.classList.add('card-status-green');
                    } else if (!hasChecked) {
                        card.classList.add('card-status-red');
                    }
                }
            });

            const natureHeader = root.querySelector('#dem-nature-header');
            if (natureHeader) {
                const old = natureHeader.querySelector('.field-feedback-badge');
                if (old) old.remove();
                if (hasChecked) {
                    natureHeader.insertAdjacentHTML('beforeend', '<span class="field-feedback-badge text-[9px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-1.5 py-0.2 rounded ml-1.5 inline-flex items-center gap-0.5">✓ Renseigné</span>');
                } else {
                    natureHeader.insertAdjacentHTML('beforeend', '<span class="field-feedback-badge text-[9px] font-extrabold text-rose-800 bg-rose-100 border border-rose-300 px-1.5 py-0.2 rounded ml-1.5 inline-flex items-center gap-0.5 animate-pulse">🔴 Requis</span>');
                }
            }
        }

        // 3. Gestion des Checkboxes obligatoires du CER (dem-cer-check, dem-engagement-check)
        ['dem-cer-check', 'dem-engagement-check'].forEach(id => {
            const cb = document.getElementById(id);
            if (cb) {
                const card = cb.closest('label');
                if (card) {
                    card.classList.remove('card-status-green', 'card-status-red');
                    if (cb.checked) {
                        card.classList.add('card-status-green');
                    } else {
                        card.classList.add('card-status-red');
                    }
                }
            }
        });
    },

    updateFieldLabelBadge(el, isFilled, isBlocking) {
        const formGroup = el.closest('div');
        if (!formGroup) return;
        let label = formGroup.querySelector('label');
        if (!label && formGroup.parentElement) {
            label = formGroup.parentElement.querySelector('label');
        }
        if (!label) return;

        const old = label.querySelector('.field-feedback-badge');
        if (old) old.remove();

        let badgeHtml = '';
        if (isFilled) {
            badgeHtml = '<span class="field-feedback-badge text-[9px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-1.5 py-0.2 rounded ml-1.5 inline-flex items-center gap-0.5" title="Bien renseigné">✓ Renseigné</span>';
        } else if (isBlocking) {
            badgeHtml = '<span class="field-feedback-badge text-[9px] font-extrabold text-rose-800 bg-rose-100 border border-rose-300 px-1.5 py-0.2 rounded ml-1.5 inline-flex items-center gap-0.5 animate-pulse" title="Ce champ est obligatoire pour valider la démarche">🔴 Requis</span>';
        } else {
            badgeHtml = '<span class="field-feedback-badge text-[9px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.2 rounded ml-1.5 inline-flex items-center gap-0.5" title="Ce champ est facultatif (non bloquant)">🟡 Facultatif</span>';
        }

        label.insertAdjacentHTML('beforeend', badgeHtml);
    },



    openAddSignataireModal(structureId) {
        if (!window.CCMVR.Store.hasAssoPermission('edit_profil')) {
            this.toast('Votre compte secondaire n\'est pas habilité à gérer les signataires.', 'warning');
            return;
        }
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-slate-900 to-indigo-950 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center font-bold">
                        <i data-lucide="user-check" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 class="font-extrabold text-white text-base">Ajouter un signataire habilité</h3>
                        <p class="text-[11px] text-blue-200">Mandataire pour conventions et CER</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-white p-1 rounded-md transition">✕</button>
            </div>

            <form onsubmit="CCMVR.App.handleSaveSignataire(event, '${structureId}')" class="p-6 space-y-4 text-xs">
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Prénom *</label>
                    <input type="text" id="add-sig-prenom" required placeholder="Ex : Marie" class="input-clean font-semibold"/>
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Nom *</label>
                    <input type="text" id="add-sig-nom" required placeholder="Ex : DUPONT" class="input-clean font-semibold uppercase"/>
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Qualité / Fonction statutaire *</label>
                    <select id="add-sig-fonction" class="input-clean font-semibold">
                        <option value="Président(e)">Président(e)</option>
                        <option value="Vice-Président(e)">Vice-Président(e)</option>
                        <option value="Trésorier(ère)">Trésorier(ère)</option>
                        <option value="Trésorier(ère) adjoint(e)">Trésorier(ère) adjoint(e)</option>
                        <option value="Secrétaire général(e)">Secrétaire général(e)</option>
                        <option value="Directeur(trice) général(e)">Directeur(trice) général(e)</option>
                        <option value="Mandataire dûment habilité(e)">Mandataire dûment habilité(e)</option>
                    </select>
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">E-mail direct (notification SES)</label>
                    <input type="email" id="add-sig-email" placeholder="signataire@association.fr" class="input-clean"/>
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Téléphone portable</label>
                    <input type="tel" id="add-sig-tel" placeholder="06 12 34 56 78" class="input-clean font-mono-code"/>
                </div>

                <div class="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700 hover:bg-slate-100 transition">
                        Annuler
                    </button>
                    <button type="submit" class="px-5 py-2 btn-accent font-bold rounded-xl shadow-md">
                        Enregistrer le signataire
                    </button>
                </div>
            </form>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    async handleSaveSignataire(e, structureId) {
        e.preventDefault();
        if (!window.CCMVR.Store.hasAssoPermission('edit_profil')) {
            this.toast('Votre compte secondaire n\'est pas habilité à gérer les signataires.', 'warning');
            return;
        }
        const prenom = document.getElementById('add-sig-prenom')?.value?.trim();
        const nom = document.getElementById('add-sig-nom')?.value?.trim();
        const fonction = document.getElementById('add-sig-fonction')?.value || 'Mandataire habilité(e)';
        const email = document.getElementById('add-sig-email')?.value?.trim() || '';
        const tel = document.getElementById('add-sig-tel')?.value?.trim() || '';

        if (!prenom || !nom) return;

        const store = window.CCMVR.Store;
        const list = store.getSignatairesHabilites(structureId);
        list.push({
            id: 'sig-' + Date.now(),
            prenom,
            nom,
            fonction,
            email,
            telephone: tel,
            est_defaut: false
        });
        try {
            await store.saveSignatairesHabilites(structureId, list);
            this.closeModal();
            this.renderMainView();
            this.toast(`Signataire ${prenom} ${nom} enregistré !`, 'success');
        } catch (err) {
            this.toast('Erreur enregistrement signataire : ' + (err.message || err), 'error');
        }
    },

    async deleteSignataire(structureId, sigId) {
        if (!window.CCMVR.Store.hasAssoPermission('edit_profil')) {
            this.toast('Votre compte secondaire n\'est pas habilité à gérer les signataires.', 'warning');
            return;
        }
        if (!confirm('Voulez-vous retirer cette personne de la liste des signataires habilités ?')) return;
        const store = window.CCMVR.Store;
        let list = store.getSignatairesHabilites(structureId);
        list = list.filter(x => x.id !== sigId);
        if (list.length > 0 && !list.some(x => x.est_defaut)) {
            list[0].est_defaut = true;
        }
        try {
            await store.saveSignatairesHabilites(structureId, list);
            this.renderMainView();
            this.toast('Signataire retiré.', 'info');
        } catch (err) {
            this.toast('Erreur : ' + (err.message || err), 'error');
        }
    },

    async setDefaultSignataire(structureId, sigId) {
        if (!window.CCMVR.Store.hasAssoPermission('edit_profil')) {
            this.toast('Votre compte secondaire n\'est pas habilité à gérer les signataires.', 'warning');
            return;
        }
        const store = window.CCMVR.Store;
        const list = store.getSignatairesHabilites(structureId);
        list.forEach(x => { x.est_defaut = (x.id === sigId); });
        try {
            await store.saveSignatairesHabilites(structureId, list);
            this.renderMainView();
            this.toast('Signataire principal par défaut mis à jour !', 'success');
        } catch (err) {
            this.toast('Erreur : ' + (err.message || err), 'error');
        }
    },
};

// Export ES6 si utilisé via bundler/modules natifs
if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.Asso;
}
