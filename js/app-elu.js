// ==============================================================================
// MODULE CCMVR: VUE ÉLUS & COMMISSION (100 % LECTURE SEULE)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.Elu = {
    _eluPoleFilter: 'ALL',
    _eluStatutFilter: 'ALL',
    _eluSearch: '',

    renderEluSyntheseGlobale(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const annee = store.activeMillesime;

        const allDossiers = store.getEnrichedDossiers()
            .filter(d => Number(d.annee) === Number(annee) && d.statut_workflow !== 'BROUILLON');
        const allPrestations = (store.state.prestations_nature_consommees || [])
            .filter(p => Number(p.annee) === Number(annee));

        const filtered = allDossiers.filter(d => {
            if (this._eluPoleFilter !== 'ALL' && d.pole?.code !== this._eluPoleFilter) return false;
            if (this._eluStatutFilter !== 'ALL' && d.statut_workflow !== this._eluStatutFilter) return false;
            const q = this._eluSearch.trim().toLowerCase();
            if (q) {
                const hay = `${d.code_hex} ${d.intitule_projet} ${d.structure?.nom_officiel || ''} ${d.structure?.ville || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        const filteredStructIds = new Set(filtered.map(d => d.structure_id).filter(Boolean));
        const filteredPrestations = allPrestations.filter(p => {
            if (this._eluPoleFilter !== 'ALL') {
                const poleType = (store.state.types_prestations_nature || []).find(t => t.id === p.type_prestation_id)?.pole_gestionnaire;
                if (poleType && poleType !== this._eluPoleFilter && !filteredStructIds.has(p.structure_id)) return false;
                if (!poleType && !filteredStructIds.has(p.structure_id)) return false;
            }
            if ((this._eluSearch.trim() || this._eluStatutFilter !== 'ALL') && !filteredStructIds.has(p.structure_id)) {
                return false;
            }
            return true;
        });

        const totDemande = filtered.reduce((a, d) => a + (parseFloat(d.montant_demande) || 0), 0);
        const totPropose = filtered.reduce((a, d) => a + (parseFloat(d.montant_propose_pole) || 0), 0);
        const totVote = filtered.reduce((a, d) => a + (parseFloat(d.montant_vote) || 0), 0);
        const totNature = filteredPrestations.reduce((a, p) => a + (parseFloat(p.montant_total_valorise) || 0), 0);

        const polesOpts = (store.state.poles || [])
            .filter(p => ['SPORT', 'ENFANCE', 'CULTURE', 'TOURISME', 'ECONOMIE', 'CDG'].includes(p.code));

        container.innerHTML = `
            <div class="space-y-6">
                <div class="p-5 rounded-2xl bg-gradient-to-r from-violet-950 via-indigo-950 to-slate-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-violet-500/30 text-violet-200 border border-violet-400/30">
                            Espace Élus &amp; Commission • Lecture Seule
                        </span>
                        <h1 class="text-xl font-extrabold text-white mt-1">Synthèse des Subventions &amp; Aides en Nature — Exercice ${annee}</h1>
                        <p class="text-xs text-slate-300 mt-0.5">Consultation consolidée des dossiers déposés, propositions des Pôles, votes du Conseil et concours en nature.</p>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                        <button type="button" onclick="CCMVR.App.switchTab('elu_enfance_2027')" class="px-4 py-2.5 bg-white text-indigo-950 hover:bg-indigo-50 rounded-xl text-xs font-extrabold shadow-sm">
                            🎯 Commission Enfance ${annee}
                        </button>
                        <button type="button" onclick="CCMVR.App.switchTab('elu_sport_2027')" class="px-4 py-2.5 bg-orange-500 text-white hover:bg-orange-600 rounded-xl text-xs font-extrabold shadow-sm">
                            🏅 Commission Sport ${annee}
                        </button>
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold text-slate-500 uppercase">Dossiers déposés</div>
                        <div class="text-2xl font-black text-slate-900 mt-1">${filtered.length}</div>
                    </div>
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold text-slate-500 uppercase">Total Demandé</div>
                        <div class="text-2xl font-black text-blue-700 mt-1 font-mono-code">${fin.formatCurrency(totDemande)}</div>
                    </div>
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold text-slate-500 uppercase">Total Proposé Pôles</div>
                        <div class="text-2xl font-black text-indigo-700 mt-1 font-mono-code">${fin.formatCurrency(totPropose)}</div>
                    </div>
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold text-slate-500 uppercase">Total Voté Conseil</div>
                        <div class="text-2xl font-black text-emerald-700 mt-1 font-mono-code">${fin.formatCurrency(totVote)}</div>
                    </div>
                    <div class="card-minimal p-4">
                        <div class="text-[11px] font-bold text-slate-500 uppercase">Aides en Nature (${annee})</div>
                        <div class="text-2xl font-black text-amber-700 mt-1 font-mono-code">${fin.formatCurrency(totNature)}</div>
                    </div>
                </div>

                <div class="card-minimal overflow-hidden">
                    <div class="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                        <div class="flex flex-wrap items-center gap-2">
                            <input type="text" id="elu-search-inp" value="${this.escapeHtml(this._eluSearch)}" oninput="CCMVR.App.setEluFilter('search', this.value)" placeholder="Rechercher association, ville, réf..." class="input-clean text-xs w-64"/>
                            <select onchange="CCMVR.App.setEluFilter('pole', this.value)" class="input-clean text-xs w-52 font-semibold">
                                <option value="ALL" ${this._eluPoleFilter === 'ALL' ? 'selected' : ''}>Tous les Pôles</option>
                                ${polesOpts.map(p => `<option value="${p.code}" ${this._eluPoleFilter === p.code ? 'selected' : ''}>${this.escapeHtml(p.libelle)}</option>`).join('')}
                            </select>
                            <select onchange="CCMVR.App.setEluFilter('statut', this.value)" class="input-clean text-xs w-48 font-semibold">
                                <option value="ALL" ${this._eluStatutFilter === 'ALL' ? 'selected' : ''}>Tous les statuts</option>
                                <option value="DEPOSE" ${this._eluStatutFilter === 'DEPOSE' ? 'selected' : ''}>Déposé</option>
                                <option value="VISE_CDG" ${this._eluStatutFilter === 'VISE_CDG' ? 'selected' : ''}>Visé CdG</option>
                                <option value="AVIS_POLE_FAVORABLE" ${this._eluStatutFilter === 'AVIS_POLE_FAVORABLE' ? 'selected' : ''}>Avis favorable Pôle</option>
                                <option value="VALIDE_COMMISSION" ${this._eluStatutFilter === 'VALIDE_COMMISSION' ? 'selected' : ''}>Validé Commission</option>
                                <option value="VOTE_CONSEIL" ${this._eluStatutFilter === 'VOTE_CONSEIL' ? 'selected' : ''}>Voté Conseil</option>
                            </select>
                        </div>
                        <span class="text-xs text-slate-500 font-semibold">${filtered.length} dossier(s)</span>
                    </div>

                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase bg-slate-50/40">
                                    <th class="py-2.5 px-4">Réf.</th>
                                    <th class="py-2.5 px-4">Association &amp; Commune</th>
                                    <th class="py-2.5 px-4">Pôle</th>
                                    <th class="py-2.5 px-4">Objet</th>
                                    <th class="py-2.5 px-4 text-right">Demandé</th>
                                    <th class="py-2.5 px-4 text-right">Proposé Pôle</th>
                                    <th class="py-2.5 px-4 text-right">Voté Conseil</th>
                                    <th class="py-2.5 px-4 text-center">Statut</th>
                                    <th class="py-2.5 px-4 text-right">Consultation</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${filtered.map(d => {
                                    const badge = typeof this.getWorkflowBadge === 'function'
                                        ? this.getWorkflowBadge(d.statut_workflow, d)
                                        : `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px] font-bold">${d.statut_workflow}</span>`;
                                    const isEnfance = d.pole?.code === 'ENFANCE';
                                    const isSport = d.pole?.code === 'SPORT';
                                    const siren = String(d.structure?.siret || '').replace(/\D/g, '').slice(0, 9);
                                    return `
                                        <tr class="border-b border-slate-100 hover:bg-slate-50/70 transition text-xs">
                                            <td class="py-3 px-4 font-mono-code font-bold text-slate-900">#${this.escapeHtml(d.code_hex)}</td>
                                            <td class="py-3 px-4">
                                                <div class="font-bold text-slate-900">${this.escapeHtml(d.structure?.nom_officiel || '—')}</div>
                                                <div class="text-[11px] text-slate-500">${this.escapeHtml(d.structure?.ville || '—')}</div>
                                            </td>
                                            <td class="py-3 px-4 text-slate-700">${this.escapeHtml(d.pole?.libelle || '—')}</td>
                                            <td class="py-3 px-4 max-w-xs truncate" title="${this.escapeHtml(d.intitule_projet)}">${this.escapeHtml(d.intitule_projet)}</td>
                                            <td class="py-3 px-4 text-right font-mono-code font-bold">${fin.formatCurrency(d.montant_demande)}</td>
                                            <td class="py-3 px-4 text-right font-mono-code font-bold text-indigo-700">${d.montant_propose_pole != null ? fin.formatCurrency(d.montant_propose_pole) : '—'}</td>
                                            <td class="py-3 px-4 text-right font-mono-code font-extrabold text-emerald-700">${d.montant_vote != null ? fin.formatCurrency(d.montant_vote) : '—'}</td>
                                            <td class="py-3 px-4 text-center">${badge}</td>
                                            <td class="py-3 px-4 text-right">
                                                <div class="inline-flex items-center gap-1.5">
                                                    <button type="button" onclick="CCMVR.App.openDossierModal('${d.id}')" class="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold">
                                                        Consulter
                                                    </button>
                                                    ${isEnfance && siren ? `
                                                        <button type="button" onclick="CCMVR.App.openEnfanceAnalyseForSiren('${siren}')" class="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold" title="Voir l'analyse Enfance 2027">
                                                            📊 2027
                                                        </button>
                                                    ` : ''}
                                                    ${isSport && siren ? `
                                                        <button type="button" onclick="CCMVR.App.openSportAnalyseForSiren('${siren}')" class="px-2.5 py-1.5 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-[11px] font-bold" title="Voir la grille Sport 2027">
                                                            🏅 2027
                                                        </button>
                                                    ` : ''}
                                                </div>
                                            </td>
                                        </tr>
                                    `;
                                }).join('') || `<tr><td colspan="9" class="py-10 text-center text-xs text-slate-400">Aucun dossier correspondant aux filtres pour l'exercice ${annee}.</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    setEluFilter(key, val) {
        if (key === 'pole') this._eluPoleFilter = val;
        else if (key === 'statut') this._eluStatutFilter = val;
        else if (key === 'search') this._eluSearch = val;
        this.renderMainView();
        if (key === 'search') {
            const inp = document.getElementById('elu-search-inp');
            if (inp) {
                inp.focus();
                inp.setSelectionRange(inp.value.length, inp.value.length);
            }
        }
    },
};
