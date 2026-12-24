// ==============================================================================
// MODULE CCMVR : JOURNAL TECHNIQUE, EXPORT CSV & ADMINISTRATION ÉQUIPE/SITES
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.TechniqueAdmin = {
    // ==========================================================================
    // 3. TABLEAU DE BORD & HISTORIQUE DES INTERVENTIONS (+ EXPORT EXCEL/CSV)
    // ==========================================================================

    renderTechDashboardJournal(container, onlyMyInterventions = false) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml;
        const annee = store.activeMillesime || new Date().getFullYear();

        const baseList = this._filterTechInterventions(annee, onlyMyInterventions);

        const realised = baseList.filter(x => x.statut === 'REALISE');
        const previsionnels = baseList.filter(x => x.statut === 'PREVISIONNEL');
        const sumHours = realised.reduce((s, x) => s + (parseFloat(x.heures_agents_total) || 0), 0);
        const sumMo = realised.reduce((s, x) => s + (parseFloat(x.cout_main_oeuvre) || 0), 0);
        const sumMat = realised.reduce((s, x) => s + (parseFloat(x.achat_materiel_montant) || 0), 0);
        const sumTot = realised.reduce((s, x) => s + (parseFloat(x.cout_total) || 0), 0);

        const communes = this._getCommunesList();
        const agents = store.state.agents_techniques || [];

        const rowsHtml = baseList.map(it => {
            const isPrev = it.statut === 'PREVISIONNEL';
            const agentsDisplay = Array.isArray(it.agents_presents) && it.agents_presents.length > 0
                ? it.agents_presents.map(a => a.nom || a).join(', ')
                : (it.agent_declarant_nom || '—');
            return `
                <tr class="border-b border-slate-100 hover:bg-slate-50 transition">
                    <td class="py-3 px-3 text-xs font-semibold text-slate-900 whitespace-nowrap">${fin.formatDate(it.date_intervention)}</td>
                    <td class="py-3 px-3 text-xs">
                        <div class="font-bold text-slate-900">${esc(it.structure_nom)}</div>
                        <div class="text-[11px] text-slate-500">${esc(it.commune)} • <span class="font-semibold">${esc(it.pole_code || 'TECHNIQUE')}</span></div>
                    </td>
                    <td class="py-3 px-3 text-xs font-mono-code whitespace-nowrap">
                        <div>${esc(it.heure_arrivee || '--:--')} → ${esc(it.heure_depart || '--:--')}</div>
                        <div class="text-[10px] text-slate-500">${Number(it.duree_heures || 0).toFixed(2)} h × ${it.nb_agents || 1} pers.</div>
                    </td>
                    <td class="py-3 px-3 text-xs text-slate-700 max-w-xs">
                        <div class="line-clamp-2">${esc(it.detail_intervention)}</div>
                    </td>
                    <td class="py-3 px-3 text-xs text-slate-800">
                        <div class="font-semibold">${esc(agentsDisplay)}</div>
                    </td>
                    <td class="py-3 px-3 text-xs text-right font-mono-code whitespace-nowrap">
                        ${Number(it.achat_materiel_montant || 0) > 0
                            ? `<div class="font-bold text-amber-800">${fin.formatCurrency(it.achat_materiel_montant)}</div><div class="text-[10px] text-slate-500">${esc(it.achat_materiel_detail || '')}</div>`
                            : '<span class="text-slate-400">0,00 €</span>'}
                    </td>
                    <td class="py-3 px-3 text-xs text-right font-mono-code font-extrabold text-emerald-700 whitespace-nowrap">
                        ${fin.formatCurrency(it.cout_total)}
                    </td>
                    <td class="py-3 px-3 text-center whitespace-nowrap">
                        ${isPrev
                            ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900">🕒 Prévu</span>'
                            : '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900">✅ Réalisé</span>'}
                    </td>
                    <td class="py-3 px-3 text-right whitespace-nowrap">
                        <button type="button" onclick="CCMVR.App.openTechInterventionDetailModal('${esc(it.id)}')" class="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-[11px] font-bold text-slate-800">
                            Voir
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div class="space-y-5">
                ${this._renderTechSqlNoticeBanner()}
                ${this._renderNetworkAndQueueBanner()}

                <div class="p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-teal-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                            ${onlyMyInterventions ? 'Mes Interventions Terrain' : 'Pilotage Services Techniques CCMVR'}
                        </span>
                        <h1 class="text-xl font-black text-white mt-1">
                            ${onlyMyInterventions ? `Historique de mes saisies (${annee})` : `Journal Consolidé des Interventions Techniques (${annee})`}
                        </h1>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button type="button" onclick="CCMVR.App.switchTab('tech_saisie')" class="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-extrabold tech-touch-btn">
                            + Nouvelle saisie
                        </button>
                        <button type="button" onclick="CCMVR.App.exportTechInterventionsCsv(${onlyMyInterventions ? 'true' : 'false'})" class="px-4 py-2.5 bg-white text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-extrabold shadow-sm tech-touch-btn">
                            📥 Export Excel (CSV)
                        </button>
                    </div>
                </div>

                <!-- KPIs -->
                <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <div class="card-minimal card-accent-emerald p-4">
                        <div class="text-[11px] text-slate-500 font-bold">Réalisées / Prévues</div>
                        <div class="text-xl font-black text-slate-900 mt-1">${realised.length} <span class="text-xs font-bold text-amber-600">/ ${previsionnels.length} prév.</span></div>
                    </div>
                    <div class="card-minimal card-accent-blue p-4">
                        <div class="text-[11px] text-slate-500 font-bold">Heures-agents</div>
                        <div class="text-xl font-black text-blue-700 font-mono-code mt-1">${sumHours.toFixed(2)} h</div>
                    </div>
                    <div class="card-minimal card-accent-indigo p-4">
                        <div class="text-[11px] text-slate-500 font-bold">Coût main d'œuvre</div>
                        <div class="text-xl font-black text-indigo-700 font-mono-code mt-1">${fin.formatCurrency(sumMo)}</div>
                    </div>
                    <div class="card-minimal card-accent-amber p-4">
                        <div class="text-[11px] text-slate-500 font-bold">Achats matériel</div>
                        <div class="text-xl font-black text-amber-700 font-mono-code mt-1">${fin.formatCurrency(sumMat)}</div>
                    </div>
                    <div class="card-minimal card-accent-emerald p-4 col-span-2 lg:col-span-1">
                        <div class="text-[11px] text-slate-500 font-bold">Valorisation totale</div>
                        <div class="text-xl font-black text-emerald-700 font-mono-code mt-1">${fin.formatCurrency(sumTot)}</div>
                    </div>
                </div>

                <!-- Filtres -->
                <div class="card-minimal p-3.5 flex flex-wrap items-center gap-2 text-xs">
                    <input id="tech-journal-search-input" type="search" value="${esc(this.techFilterSearch)}" oninput="CCMVR.App.setTechAgendaFilter('search', this.value)" placeholder="Rechercher structure, détail, matériel..." class="input-clean py-1.5 text-xs flex-1 min-w-[180px]" />
                    <select onchange="CCMVR.App.setTechAgendaFilter('month', this.value)" class="input-clean py-1.5 text-xs w-auto">
                        <option value="ALL" ${this.techFilterMonth === 'ALL' ? 'selected' : ''}>Tous les mois</option>
                        ${['01','02','03','04','05','06','07','08','09','10','11','12'].map(m => `<option value="${m}" ${this.techFilterMonth === m ? 'selected' : ''}>Mois ${m}/${annee}</option>`).join('')}
                    </select>
                    <select onchange="CCMVR.App.setTechAgendaFilter('commune', this.value)" class="input-clean py-1.5 text-xs w-auto">
                        <option value="ALL">Toutes communes</option>
                        ${communes.map(c => `<option value="${esc(c)}" ${this.techFilterCommune === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                    </select>
                    ${!onlyMyInterventions ? `
                        <select onchange="CCMVR.App.setTechAgendaFilter('agent', this.value)" class="input-clean py-1.5 text-xs w-auto">
                            <option value="ALL">Tous agents</option>
                            ${agents.map(a => `<option value="${esc(a.id)}" ${this.techFilterAgent === a.id ? 'selected' : ''}>${esc(a.prenom + ' ' + a.nom)}</option>`).join('')}
                        </select>
                    ` : ''}
                    <select onchange="CCMVR.App.setTechAgendaFilter('statut', this.value)" class="input-clean py-1.5 text-xs w-auto">
                        <option value="ALL" ${this.techFilterStatut === 'ALL' ? 'selected' : ''}>Tous statuts</option>
                        <option value="REALISE" ${this.techFilterStatut === 'REALISE' ? 'selected' : ''}>✅ Réalisé</option>
                        <option value="PREVISIONNEL" ${this.techFilterStatut === 'PREVISIONNEL' ? 'selected' : ''}>🕒 Prévisionnel</option>
                    </select>
                </div>

                <!-- Tableau -->
                <div class="card-minimal overflow-hidden">
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase bg-slate-50/70">
                                    <th class="py-2.5 px-3">Date</th>
                                    <th class="py-2.5 px-3">Structure & Commune</th>
                                    <th class="py-2.5 px-3">Arrivée / Départ</th>
                                    <th class="py-2.5 px-3">Détail de l'intervention</th>
                                    <th class="py-2.5 px-3">Agent(s)</th>
                                    <th class="py-2.5 px-3 text-right">Achat Matériel</th>
                                    <th class="py-2.5 px-3 text-right">Total Valorisé</th>
                                    <th class="py-2.5 px-3 text-center">Statut</th>
                                    <th class="py-2.5 px-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rowsHtml || `<tr><td colspan="9" class="py-8 text-center text-xs text-slate-400">Aucune intervention enregistrée sur l'exercice ${annee}.</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
    },

    exportTechInterventionsCsv(onlyMyInterventions = false) {
        const store = window.CCMVR.Store;
        const annee = store.activeMillesime || new Date().getFullYear();
        const rows = this._filterTechInterventions(annee, onlyMyInterventions);
        const headers = [
            'Statut', 'Date', 'Structure / Site', 'Commune', 'Pole',
            'Heure Arrivee', 'Heure Depart', 'Duree (h)', 'Nb Agents', 'Heures-Agents Total',
            'Agents Presents', 'Detail Intervention', 'Tarif Horaire (EUR)',
            'Cout Main Oeuvre (EUR)', 'Achat Materiel (EUR)', 'Detail Materiel', 'Cout Total (EUR)'
        ];
        const escapeCsv = (v) => {
            let sVal = String(v ?? '').replace(/\r?\n/g, ' ');
            if (/^[=+\-@]/.test(sVal)) sVal = "'" + sVal;
            return `"${sVal.replace(/"/g, '""')}"`;
        };
        const lines = [headers.map(escapeCsv).join(';')];
        rows.forEach(it => {
            const agStr = Array.isArray(it.agents_presents) && it.agents_presents.length > 0
                ? it.agents_presents.map(a => a.nom || a).join(', ')
                : (it.agent_declarant_nom || '');
            lines.push([
                it.statut,
                it.date_intervention,
                it.structure_nom,
                it.commune,
                it.pole_code,
                it.heure_arrivee,
                it.heure_depart,
                it.duree_heures,
                it.nb_agents,
                it.heures_agents_total,
                agStr,
                it.detail_intervention,
                it.tarif_horaire_applique,
                it.cout_main_oeuvre,
                it.achat_materiel_montant,
                it.achat_materiel_detail,
                it.cout_total
            ].map(escapeCsv).join(';'));
        });
        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `Interventions_Services_Techniques_CCMVR_${annee}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
        this.toast('Export Excel (CSV) téléchargé !', 'success');
    },

    // ==========================================================================
    // 4. ADMINISTRATION : ÉQUIPE AGENTS, ÉQUIPEMENTS & TARIF HORAIRE
    // ==========================================================================

    renderTechAdministration(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml;
        const annee = store.activeMillesime || new Date().getFullYear();
        const tarifActif = store.getTarifHoraireTechnique(annee);
        const agents = store.state.agents_techniques || [];
        const equips = store.state.equipements_sites || [];
        const communes = this._getCommunesList();
        const canEditTarifAndAgents = this._canManageAgentsAndTarif();

        const agentsRows = agents.map(a => `
            <tr class="border-b border-slate-100 hover:bg-slate-50">
                <td class="py-2.5 px-3 text-xs font-bold text-slate-900">
                    ${esc(a.prenom)} ${esc(a.nom)}
                    ${a.est_chef ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">Chef</span>' : ''}
                </td>
                <td class="py-2.5 px-3 text-xs font-mono-code font-bold text-blue-700">${esc(a.identifiant)}</td>
                <td class="py-2.5 px-3 text-xs text-slate-600">${esc(a.specialite || 'Polyvalent')}</td>
                <td class="py-2.5 px-3 text-center">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${a.actif !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}">
                        ${a.actif !== false ? 'Actif' : 'Désactivé'}
                    </span>
                </td>
                <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                    <button type="button" onclick="CCMVR.App.openResetAgentCodeModal('${esc(a.id)}')" class="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded text-[11px] font-bold" title="Définir / Réinitialiser le code d'accès">🔑 Code</button>
                    <button type="button" onclick="CCMVR.App.copyAgentCredentials('${esc(a.identifiant)}')" class="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 rounded text-[11px] font-bold" title="Copier le lien et l'identifiant">📋</button>
                    <button type="button" onclick="CCMVR.App.toggleAgentActif('${esc(a.id)}')" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-bold">${a.actif !== false ? 'Désactiver' : 'Réactiver'}</button>
                    <button type="button" onclick="CCMVR.App.handleDeleteAgent('${esc(a.id)}')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-[11px] font-bold">🗑️</button>
                </td>
            </tr>
        `).join('');

        const equipRows = equips.map(eq => `
            <tr class="border-b border-slate-100 hover:bg-slate-50">
                <td class="py-2.5 px-3 text-xs font-bold text-slate-900">${esc(eq.nom)}</td>
                <td class="py-2.5 px-3 text-xs text-slate-700">${esc(eq.commune)}</td>
                <td class="py-2.5 px-3 text-xs"><span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">${esc(eq.type_entite)}</span></td>
                <td class="py-2.5 px-3 text-xs text-slate-500">${esc(eq.pole_code || 'TECHNIQUE')}</td>
                <td class="py-2.5 px-3 text-right">
                    <button type="button" onclick="CCMVR.App.handleDeleteEquipement('${esc(eq.id)}')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-[11px] font-bold">🗑️</button>
                </td>
            </tr>
        `).join('');

        container.innerHTML = `
            <div class="space-y-6">
                ${this._renderTechSqlNoticeBanner()}

                <!-- Coût horaire des Services Techniques -->
                <div class="card-minimal card-accent-amber p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 text-amber-900">
                            Valorisation Régie • Exercice ${annee}
                        </span>
                        <h2 class="text-lg font-black text-slate-900 mt-1">Coût Horaire d'Intervention des Services Techniques</h2>
                        <p class="text-xs text-slate-500">Utilisé automatiquement pour valoriser chaque heure-agent (multipliée par le nombre d'agents présents).</p>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <input type="number" step="0.5" min="0" id="tech-tarif-input" value="${tarifActif}" ${canEditTarifAndAgents ? '' : 'disabled'}
                            class="w-28 px-3 py-2 text-right font-mono-code text-base font-black border border-slate-300 rounded-xl bg-white" />
                        <span class="text-xs font-bold text-slate-600">€ / heure</span>
                        ${canEditTarifAndTarifBtn(canEditTarifAndAgents)}
                    </div>
                </div>

                <!-- Équipe des Agents Techniques -->
                ${canEditTarifAndAgents ? `
                    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div class="card-minimal card-accent-emerald p-5 space-y-3">
                            <h3 class="text-sm font-black text-slate-900">+ Ajouter un Agent Technique</h3>
                            <p class="text-[11px] text-slate-500">Sans adresse e-mail requise : le responsable attribue un identifiant et un code d'accès (6 caractères minimum, chiffré côté serveur) pour la connexion mobile.</p>
                            <form onsubmit="CCMVR.App.handleSaveAgentTechnique(event)" class="space-y-3 text-xs">
                                <div class="grid grid-cols-2 gap-2">
                                    <div>
                                        <label class="block font-bold text-slate-700 mb-1">Prénom *</label>
                                        <input type="text" id="ag-prenom" required oninput="CCMVR.App.autoFillAgentIdentifiant()" placeholder="Jean" class="input-clean" />
                                    </div>
                                    <div>
                                        <label class="block font-bold text-slate-700 mb-1">Nom *</label>
                                        <input type="text" id="ag-nom" required oninput="CCMVR.App.autoFillAgentIdentifiant()" placeholder="DUPONT" class="input-clean" />
                                    </div>
                                </div>
                                <div class="grid grid-cols-2 gap-2">
                                    <div>
                                        <label class="block font-bold text-slate-700 mb-1">Identifiant connexion *</label>
                                        <input type="text" id="ag-identifiant" required placeholder="j.dupont" class="input-clean font-mono-code font-bold" />
                                    </div>
                                    <div>
                                        <label class="block font-bold text-slate-700 mb-1">Code d'accès * (6 car. min.)</label>
                                        <input type="text" id="ag-code" required minlength="6" placeholder="Ex: 482910" class="input-clean font-mono-code font-bold" />
                                    </div>
                                </div>
                                <div>
                                    <label class="block font-bold text-slate-700 mb-1">Spécialité / Poste</label>
                                    <input type="text" id="ag-spec" value="Agent technique polyvalent" class="input-clean" />
                                </div>
                                <label class="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                                    <input type="checkbox" id="ag-chef" class="rounded" />
                                    <span>Accès Chef / Encadrant Services Techniques</span>
                                </label>
                                <button type="submit" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold">
                                    Créer l'accès Agent
                                </button>
                            </form>
                        </div>

                        <div class="lg:col-span-2 card-minimal overflow-hidden">
                            <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/60 flex justify-between items-center">
                                <span class="text-xs font-extrabold text-slate-900 uppercase">Équipe Services Techniques (${agents.length})</span>
                            </div>
                            <div class="overflow-x-auto">
                                <table class="w-full text-left border-collapse">
                                    <thead>
                                        <tr class="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase bg-slate-50/40">
                                            <th class="py-2.5 px-3">Agent</th>
                                            <th class="py-2.5 px-3">Identifiant</th>
                                            <th class="py-2.5 px-3">Spécialité</th>
                                            <th class="py-2.5 px-3 text-center">Statut</th>
                                            <th class="py-2.5 px-3 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${agentsRows || '<tr><td colspan="5" class="py-6 text-center text-xs text-slate-400">Aucun agent enregistré. Ajoutez le premier agent à gauche.</td></tr>'}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                ` : ''}

                <!-- Équipements communautaires & Sites -->
                <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div class="card-minimal card-accent-blue p-5 space-y-3">
                        <h3 class="text-sm font-black text-slate-900">+ Ajouter Équipement / Site / Asso</h3>
                        <form onsubmit="CCMVR.App.handleSaveEquipementForm(event)" class="space-y-3 text-xs">
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Nom de l'équipement / structure *</label>
                                <input type="text" id="eq-nom" required placeholder="Ex: Gymnase Intercommunal Les Roches" class="input-clean" />
                            </div>
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Type *</label>
                                <select id="eq-type" class="input-clean">
                                    <option value="EQUIPEMENT_COMMUNAUTAIRE">Équipement communautaire</option>
                                    <option value="ASSOCIATION_LOCALE">Association (hors portail)</option>
                                    <option value="COMMUNE">Bâtiment / Espace communal</option>
                                </select>
                            </div>
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Commune *</label>
                                <select id="eq-commune" required class="input-clean">
                                    <option value="">-- Choisir la commune --</option>
                                    ${communes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
                                </select>
                            </div>
                            <button type="submit" class="w-full py-2.5 btn-accent font-extrabold rounded-xl">Ajouter à la liste déroulante</button>
                        </form>
                    </div>

                    <div class="lg:col-span-2 card-minimal overflow-hidden">
                        <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/60 flex justify-between items-center">
                            <span class="text-xs font-extrabold text-slate-900 uppercase">Équipements Communautaires & Sites Enregistrés (${equips.length})</span>
                        </div>
                        <div class="overflow-x-auto">
                            <table class="w-full text-left border-collapse">
                                <thead>
                                    <tr class="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase bg-slate-50/40">
                                        <th class="py-2.5 px-3">Nom</th>
                                        <th class="py-2.5 px-3">Commune</th>
                                        <th class="py-2.5 px-3">Type</th>
                                        <th class="py-2.5 px-3">Pôle</th>
                                        <th class="py-2.5 px-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${equipRows || '<tr><td colspan="5" class="py-6 text-center text-xs text-slate-400">Aucun équipement communautaire ajouté pour le moment.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;

        function canEditTarifAndTarifBtn(allowed) {
            if (!allowed) return '';
            return `<button type="button" onclick="CCMVR.App.handleSaveTechTarif(${annee})" class="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold">Enregistrer ${annee}</button>`;
        }
    },

    autoFillAgentIdentifiant() {
        const p = (document.getElementById('ag-prenom')?.value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const n = (document.getElementById('ag-nom')?.value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const idInp = document.getElementById('ag-identifiant');
        if (idInp && p && n) {
            idInp.value = `${p.charAt(0)}.${n.replace(/[^a-z0-9]/g, '')}`;
        }
    },

    async handleSaveTechTarif(annee) {
        const val = parseFloat(document.getElementById('tech-tarif-input')?.value) || 0;
        try {
            await window.CCMVR.Store.updateTarifHoraireTechnique(annee, val);
            this.renderMainView();
            this.toast(`Tarif horaire ${annee} mis à jour à ${window.CCMVR.FinanceEngine.formatCurrency(val)}/h !`, 'success');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    async handleSaveAgentTechnique(e) {
        e.preventDefault();
        const prenom = document.getElementById('ag-prenom')?.value.trim();
        const nom = document.getElementById('ag-nom')?.value.trim();
        const identifiant = document.getElementById('ag-identifiant')?.value.trim().toLowerCase();
        const code_acces = document.getElementById('ag-code')?.value.trim();
        const specialite = document.getElementById('ag-spec')?.value.trim();
        const est_chef = Boolean(document.getElementById('ag-chef')?.checked);

        if (!code_acces || code_acces.length < 6) {
            this.toast('Le code d\'accès doit contenir au moins 6 caractères.', 'error');
            return;
        }

        try {
            const saved = await window.CCMVR.Store.saveAgentTechnique({ prenom, nom, identifiant, code_acces, specialite, est_chef });
            this.renderMainView();
            this.toast(`Agent ${prenom} ${nom} créé dans Supabase Auth (identifiant : ${saved.identifiant}). Pensez à lui communiquer son code.`, 'success');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    copyAgentCredentials(identifiant) {
        const txt = `Portail CCMVR (https://ccmvr.github.io/Portail-association/)\nOnglet : Agent Technique (Mobile)\nIdentifiant Agent : ${identifiant}\n(Code personnel communiqué par le responsable)`;
        const fallbackCopy = () => {
            try {
                const ta = document.createElement('textarea');
                ta.value = txt;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                if (ok) {
                    this.toast(`Identifiant ${identifiant} et lien du portail copiés !`, 'info');
                    return;
                }
            } catch (_) {}
            this.toast(`Identifiant Agent : ${identifiant} — URL : https://ccmvr.github.io/Portail-association/`, 'info');
        };
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(txt).then(() => {
                this.toast(`Identifiant ${identifiant} et lien du portail copiés !`, 'info');
            }).catch(fallbackCopy);
        } else {
            fallbackCopy();
        }
    },

    openResetAgentCodeModal(agentId) {
        const ag = (window.CCMVR.Store.state.agents_techniques || []).find(a => a.id === agentId);
        if (!ag) return;
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;
        const esc = window.CCMVR.escapeHtml;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <div>
                    <h3 id="universal-modal-title" class="font-black text-base text-white">🔑 Nouveau code d'accès Agent</h3>
                    <p class="text-[11px] text-slate-300">${esc(ag.prenom)} ${esc(ag.nom)} (${esc(ag.identifiant)})</p>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-300 hover:text-white font-bold">✕</button>
            </div>
            <form onsubmit="CCMVR.App.handleResetAgentCodeSubmit(event)" class="p-6 space-y-4 text-xs">
                <input type="hidden" id="reset-ag-id" value="${esc(ag.id)}" />
                <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    Pour des raisons de sécurité, les codes ne sont jamais affichés ni stockés en clair. Saisissez un nouveau code (6 caractères min.) à communiquer à l'agent.
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Nouveau code d'accès * (6 car. min.)</label>
                    <input type="text" id="reset-ag-code" required minlength="6" placeholder="Ex: 482910" class="input-clean font-mono-code font-bold text-base tracking-wider" />
                </div>
                <div class="flex justify-end gap-2 pt-2">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700">Annuler</button>
                    <button type="submit" class="px-5 py-2 btn-accent rounded-xl font-extrabold">Enregistrer le code</button>
                </div>
            </form>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    },

    async handleResetAgentCodeSubmit(e) {
        e.preventDefault();
        const agentId = document.getElementById('reset-ag-id')?.value;
        const newCode = document.getElementById('reset-ag-code')?.value.trim();
        if (!agentId || !newCode || newCode.length < 6) {
            this.toast('Le code d\'accès doit comporter au moins 6 caractères.', 'error');
            return;
        }
        try {
            await window.CCMVR.Store.resetAgentTechniqueCode(agentId, newCode);
            this.closeModal();
            this.toast('Nouveau code d\'accès enregistré dans Supabase Auth.', 'success');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    async toggleAgentActif(agentId) {
        const ag = (window.CCMVR.Store.state.agents_techniques || []).find(a => a.id === agentId);
        if (!ag) return;
        try {
            await window.CCMVR.Store.toggleAgentTechniqueActif(agentId, ag.actif === false);
            this.renderMainView();
            this.toast('Statut de l\'agent mis à jour.', 'info');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    async handleDeleteAgent(agentId) {
        if (!confirm('Supprimer définitivement cet agent technique et son accès associé ?')) return;
        try {
            await window.CCMVR.Store.deleteAgentTechnique(agentId);
            this.renderMainView();
            this.toast('Agent supprimé.', 'info');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    async handleSaveEquipementForm(e) {
        e.preventDefault();
        const nom = document.getElementById('eq-nom')?.value.trim();
        const type_entite = document.getElementById('eq-type')?.value || 'EQUIPEMENT_COMMUNAUTAIRE';
        const commune = document.getElementById('eq-commune')?.value || '';
        try {
            const saved = await window.CCMVR.Store.saveEquipementSite({ nom, type_entite, commune });
            this.renderMainView();
            if (saved._syncedToSupabase) {
                this.toast(`"${nom}" enregistré dans Supabase et ajouté à la liste !`, 'success');
            } else {
                this.toast(`"${nom}" ajouté en local uniquement (${saved._supabaseError || 'non synchronisé Supabase'}).`, 'warning');
            }
        } catch (err) {
            this.toast('Erreur enregistrement équipement : ' + (err.message || err), 'error');
        }
    },

    async handleDeleteEquipement(equipId) {
        if (!confirm('Supprimer cet équipement / site de la liste ?')) return;
        try {
            await window.CCMVR.Store.deleteEquipementSite(equipId);
            this.renderMainView();
            this.toast('Équipement supprimé.', 'info');
        } catch (err) {
            this.toast('Erreur suppression équipement : ' + (err.message || err), 'error');
        }
    },

    openAddEquipementModal() {
        const esc = window.CCMVR.escapeHtml;
        const communes = this._getCommunesList();
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <h3 id="universal-modal-title" class="font-black text-base text-white">+ Ajouter un Équipement / Site / Association</h3>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-300 hover:text-white font-bold">✕</button>
            </div>
            <form onsubmit="CCMVR.App.handleSaveEquipementModal(event)" class="p-6 space-y-4 text-xs">
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Nom de la structure ou de l'équipement *</label>
                    <input type="text" id="eqm-nom" required placeholder="Ex: Piscine Intercommunale / Stade..." class="input-clean font-bold" />
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Catégorie *</label>
                    <select id="eqm-type" class="input-clean">
                        <option value="EQUIPEMENT_COMMUNAUTAIRE">Équipement communautaire</option>
                        <option value="ASSOCIATION_LOCALE">Association (hors portail)</option>
                        <option value="COMMUNE">Bâtiment / Espace communal</option>
                    </select>
                </div>
                <div>
                    <label class="block font-bold text-slate-700 mb-1">Commune (CCMVR) *</label>
                    <select id="eqm-commune" required class="input-clean font-bold">
                        <option value="">-- Choisir la commune --</option>
                        ${communes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
                    </select>
                </div>
                <div class="flex justify-end gap-2 pt-2">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700">Annuler</button>
                    <button type="submit" class="px-5 py-2 btn-accent rounded-xl font-extrabold">Enregistrer</button>
                </div>
            </form>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    },

    async handleSaveEquipementModal(e) {
        e.preventDefault();
        const nom = document.getElementById('eqm-nom')?.value.trim();
        const type_entite = document.getElementById('eqm-type')?.value || 'EQUIPEMENT_COMMUNAUTAIRE';
        const commune = document.getElementById('eqm-commune')?.value || '';
        try {
            await window.CCMVR.Store.saveEquipementSite({ nom, type_entite, commune });
            this.closeModal(true);
            this.renderMainView();
            this.toast(`"${nom}" ajouté !`, 'success');
        } catch (err) {
            this.toast('Erreur enregistrement équipement : ' + (err.message || err), 'error');
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.Technique;
}
