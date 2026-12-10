// ==============================================================================
// MODULE CCMVR: SERVICES TECHNIQUES, SAISIE TERRAIN MOBILE & AGENDA PARTAGÉ
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.Technique = {
    techCalendarMonth: null, // Format 'YYYY-MM'
    techAgendaViewMode: null, // 'calendar' | 'list' (auto selon largeur écran)
    techDraftFromPrevisionnelId: null,
    techFormSelectedAgents: [], // Liste d'IDs ou noms d'agents cochés dans le formulaire courant
    techFilterStatut: 'ALL',
    techFilterPole: 'ALL',
    techFilterCommune: 'ALL',
    techFilterAgent: 'ALL',
    techFilterSearch: '',
    techFilterMonth: 'ALL',

    _getCommunesList() {
        return window.CCMVR.CONFIG.COMMUNES_CCMVR || [
            'Bas-en-Basset', 'Beauzac', 'Boisset', 'La Chapelle-d\'Aurec', 'Les Villettes',
            'Malvalette', 'Monistrol-sur-Loire', 'Saint-André-de-Chalencon',
            'Saint-Pal-de-Chalencon', 'Saint-Pal-de-Mons', 'Sainte-Sigolène',
            'Solignac-sous-Roche', 'Tiranges', 'Valprivas'
        ];
    },

    _canManagePrevisionnel() {
        const role = window.CCMVR.Store.currentUser?.role;
        return ['admin', 'service_technique', 'pole_batiments', 'pole_metier'].includes(role);
    },

    _canManageAgentsAndTarif() {
        const role = window.CCMVR.Store.currentUser?.role;
        return ['admin', 'service_technique', 'pole_batiments'].includes(role);
    },

    _canManageEquipements() {
        const role = window.CCMVR.Store.currentUser?.role;
        return ['admin', 'service_technique', 'pole_batiments', 'pole_metier'].includes(role);
    },

    _renderTechSqlNoticeBanner() {
        const store = window.CCMVR.Store;
        if (store.state.tech_tables_ready !== false) return '';
        if (!this._canManageAgentsAndTarif()) return '';
        return `
            <div class="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="text-xs leading-relaxed">
                    <div class="font-extrabold text-amber-900">⚠️ Tables Supabase Services Techniques non encore créées (mode cache local actif)</div>
                    <p class="mt-0.5 text-amber-800">
                        Exécutez <code class="px-1.5 py-0.5 bg-amber-100 rounded font-mono-code font-bold">sql/01_services_techniques.sql</code> puis <code class="px-1.5 py-0.5 bg-amber-100 rounded font-mono-code font-bold">sql/05_hardening_v6_0_2.sql</code> dans le SQL Editor de Supabase pour activer la synchronisation multi-téléphones sécurisée en temps réel.
                    </p>
                </div>
                <button type="button" onclick="CCMVR.App.refreshTechFromCloud()" class="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shrink-0">
                    🔄 Re-tester la connexion
                </button>
            </div>
        `;
    },

    _renderNetworkAndQueueBanner() {
        const store = window.CCMVR.Store;
        const queueCount = (store.state.offline_tech_queue || []).length;
        const isOnline = navigator.onLine !== false;
        if (isOnline && queueCount === 0) return '';
        return `
            <div class="p-3.5 rounded-2xl ${isOnline ? 'bg-blue-50 border-blue-200 text-blue-900' : 'bg-rose-50 border-rose-300 text-rose-950'} border flex flex-wrap items-center justify-between gap-3 text-xs">
                <div class="flex items-center gap-2 font-bold">
                    <span>${isOnline ? '📶' : '📴'}</span>
                    <span>
                        ${!isOnline
                            ? `Mode hors-ligne actif : vos saisies sont sauvegardées sur le téléphone (${queueCount} en attente d'envoi).`
                            : `${queueCount} intervention(s) en attente de synchronisation vers le serveur.`}
                    </span>
                </div>
                ${isOnline && queueCount > 0 ? `
                    <button type="button" onclick="CCMVR.App.syncOfflineTechNow()" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-extrabold text-xs">
                        Synchroniser maintenant
                    </button>
                ` : ''}
            </div>
        `;
    },

    async refreshTechFromCloud() {
        const store = window.CCMVR.Store;
        await store.fetchTechDataFromSupabase();
        this.renderMainView();
        this.toast(store.state.tech_tables_ready ? 'Connexion Supabase Services Techniques active !' : 'Tables SQL non encore détectées sur Supabase.', store.state.tech_tables_ready ? 'success' : 'warning');
    },

    async syncOfflineTechNow() {
        const res = await window.CCMVR.Store.flushOfflineTechQueue();
        this.renderMainView();
        this.toast(`${res.synced} intervention(s) envoyée(s). Restant : ${res.remaining}.`, res.remaining === 0 ? 'success' : 'warning');
    },

    // ==========================================================================
    // 1. VUE TERRAIN MOBILE-FIRST : SAISIE RAPIDE AGENT TECHNIQUE
    // ==========================================================================

    renderTechSaisieMobile(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml;
        const annee = store.activeMillesime || new Date().getFullYear();
        const tarifHoraire = store.getTarifHoraireTechnique(annee);
        const agents = (store.state.agents_techniques || []).filter(a => a.actif !== false);
        const catalog = store.getStructuresAndEquipementsCatalog();
        const communes = this._getCommunesList();
        const todayStr = new Date().toISOString().slice(0, 10);

        const draftPrev = this.techDraftFromPrevisionnelId
            ? (store.state.interventions_techniques || []).find(x => x.id === this.techDraftFromPrevisionnelId)
            : null;

        // Initialiser l'agent connecté sélectionné par défaut
        const loggedAgentId = store.currentUser?.agent_id || '';
        if ((!this.techFormSelectedAgents || this.techFormSelectedAgents.length === 0) && loggedAgentId) {
            this.techFormSelectedAgents = [loggedAgentId];
        }
        if (draftPrev && Array.isArray(draftPrev.agents_presents) && draftPrev.agents_presents.length > 0 && this.techFormSelectedAgents.length === 0) {
            this.techFormSelectedAgents = draftPrev.agents_presents.map(a => a.id || a.nom).filter(Boolean);
        }

        const defaultDate = draftPrev?.date_intervention || todayStr;
        const defaultArr = draftPrev?.heure_arrivee || '08:00';
        const defaultDep = draftPrev?.heure_depart || '10:00';
        const defaultDetail = draftPrev?.detail_intervention || '';
        const defaultCommune = draftPrev?.commune || '';
        const defaultMatAmt = draftPrev?.achat_materiel_montant || '';
        const defaultMatDetail = draftPrev?.achat_materiel_detail || '';
        const defaultTargetUid = draftPrev?.equipement_id
            ? `EQUIP:${draftPrev.equipement_id}`
            : (draftPrev?.structure_id ? `STRUCT:${draftPrev.structure_id}` : '');

        const upcomingPrevs = (store.state.interventions_techniques || [])
            .filter(it => it.statut === 'PREVISIONNEL')
            .sort((a, b) => String(a.date_intervention).localeCompare(String(b.date_intervention)))
            .slice(0, 6);

        const catalogOptionsHtml = catalog.map(c => {
            const label = `${c.nom}${c.commune ? ' — ' + c.commune : ''} ${c.kind === 'ASSOCIATION' ? '(Asso)' : '(Équipement)'}`;
            const sel = defaultTargetUid === c.uid ? 'selected' : '';
            return `<option value="${esc(c.uid)}" data-commune="${esc(c.commune)}" data-nom="${esc(c.nom)}" ${sel}>${esc(label)}</option>`;
        }).join('');

        const agentOptionsHtml = agents.map(a => {
            const fullName = `${a.prenom} ${a.nom}`.trim();
            const isSel = (loggedAgentId && a.id === loggedAgentId) || (draftPrev?.agent_declarant_id === a.id);
            return `<option value="${esc(a.id)}" ${isSel ? 'selected' : ''}>${esc(fullName)}</option>`;
        }).join('');

        const agentChipsHtml = agents.map(a => {
            const fullName = `${a.prenom} ${a.nom}`.trim();
            const isChecked = this.techFormSelectedAgents.includes(a.id) || this.techFormSelectedAgents.includes(fullName);
            return `
                <button type="button" onclick="CCMVR.App.toggleTechAgentChip('${esc(a.id)}')" data-agent-chip="${esc(a.id)}"
                    class="tech-agent-chip ${isChecked ? 'selected' : ''}">
                    <span>${isChecked ? '✓' : '+'}</span>
                    <span>${esc(fullName)}</span>
                </button>
            `;
        }).join('');

        const quickDetails = [
            'Montage / Démontage matériel',
            'Livraison / Reprise barrières & tables',
            'Électricité / Sono / Raccordement',
            'Maintenance / Réparation bâtiment',
            'Préparation salle / gymnase',
            'Entretien / Nettoyage abords'
        ];

        container.innerHTML = `
            <div class="max-w-3xl mx-auto space-y-4">
                ${this._renderTechSqlNoticeBanner()}
                ${this._renderNetworkAndQueueBanner()}

                <!-- En-tête mobile compact -->
                <div class="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-teal-950 to-emerald-900 text-white shadow-lg flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                            Services Techniques CCMVR • Terrain
                        </span>
                        <h1 class="text-lg sm:text-xl font-black text-white mt-1">
                            ${draftPrev ? '✅ Valider une intervention planifiée' : '🔧 Déclarer une intervention'}
                        </h1>
                        <p class="text-[11px] text-emerald-100/90">
                            Saisie rapide en moins de 30 secondes • Coût horaire actif : <strong class="font-mono-code text-emerald-300">${fin.formatCurrency(tarifHoraire)}/h</strong>
                        </p>
                    </div>
                    <div class="flex items-center gap-2">
                        ${draftPrev ? `
                            <button type="button" onclick="CCMVR.App.cancelPrevisionnelConversion()" class="px-3 py-2 bg-white/15 hover:bg-white/25 text-white rounded-xl text-xs font-bold">
                                Annuler reprise
                            </button>
                        ` : ''}
                        <button type="button" onclick="CCMVR.App.switchTab('tech_agenda')" class="px-3.5 py-2 bg-white text-slate-900 hover:bg-emerald-50 rounded-xl text-xs font-extrabold shadow-sm">
                            📅 Voir l'Agenda (${upcomingPrevs.length})
                        </button>
                    </div>
                </div>

                ${!draftPrev && upcomingPrevs.length > 0 ? `
                    <div class="card-minimal p-4 bg-blue-50/60 border-blue-200 space-y-2.5">
                        <div class="flex items-center justify-between">
                            <span class="text-xs font-extrabold text-blue-950 uppercase tracking-wide">
                                📅 Interventions prévues à l'agenda (${upcomingPrevs.length})
                            </span>
                            <button type="button" onclick="CCMVR.App.switchTab('tech_agenda')" class="text-[11px] font-bold text-blue-700 hover:underline">
                                Tout voir →
                            </button>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            ${upcomingPrevs.slice(0, 4).map(p => `
                                <div class="p-3 rounded-xl bg-white border border-blue-200 flex items-center justify-between gap-2 shadow-2xs">
                                    <div class="min-w-0">
                                        <div class="text-[11px] font-extrabold text-blue-700">${fin.formatDate(p.date_intervention)} • ${esc(p.heure_arrivee || '--:--')}–${esc(p.heure_depart || '--:--')}</div>
                                        <div class="text-xs font-bold text-slate-900 truncate">${esc(p.structure_nom)}</div>
                                        <div class="text-[11px] text-slate-500 truncate">${esc(p.commune)} • ${esc(p.detail_intervention)}</div>
                                    </div>
                                    <button type="button" onclick="CCMVR.App.startConvertPrevisionnel('${esc(p.id)}')" class="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-extrabold shrink-0 tech-touch-btn">
                                        ✅ Fait
                                    </button>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}

                <!-- Formulaire mobile-first -->
                <form onsubmit="CCMVR.App.handleSaveTechIntervention(event)" class="card-minimal p-4 sm:p-6 space-y-4 text-sm">
                    <input type="hidden" id="tech-edit-id" value="${esc(draftPrev?.id || '')}" />

                    <!-- 1. Nom de la Structure & Commune -->
                    <div class="space-y-2.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <label class="text-xs font-extrabold uppercase tracking-wide text-slate-800">1. Structure / Équipement & Commune *</label>
                            ${this._canManageEquipements() ? `
                                <button type="button" onclick="CCMVR.App.openAddEquipementModal()" class="text-[11px] font-extrabold text-blue-700 hover:underline">
                                    + Ajouter équipement / site
                                </button>
                            ` : ''}
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1">Filtrer / Rechercher</label>
                                <input type="search" id="tech-struct-search" placeholder="Taper nom ou commune..." oninput="CCMVR.App.filterTechCatalogOptions()" class="input-clean text-sm py-2.5 bg-white" />
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1">Commune (CCMVR) *</label>
                                <select id="tech-commune" required class="input-clean text-sm py-2.5 bg-white font-semibold" onchange="CCMVR.App.filterTechCatalogOptions()">
                                    <option value="">-- Choisir la commune --</option>
                                    ${communes.map(cm => `<option value="${esc(cm)}" ${defaultCommune.toLowerCase() === cm.toLowerCase() ? 'selected' : ''}>${esc(cm)}</option>`).join('')}
                                    <option value="Hors CCMVR / Autre" ${defaultCommune === 'Hors CCMVR / Autre' ? 'selected' : ''}>Autre commune</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label class="block text-[11px] font-bold text-slate-600 mb-1">Nom de la structure ou du site *</label>
                            <select id="tech-target-uid" required onchange="CCMVR.App.onTechCatalogSelectChange()" class="input-clean text-sm py-3 bg-white font-bold">
                                <option value="">-- Faire défiler et choisir une structure / un site --</option>
                                ${catalogOptionsHtml}
                                <option value="__LIBRE__" ${draftPrev && !defaultTargetUid ? 'selected' : ''}>✏️ Saisie libre (structure ou lieu non listé)</option>
                            </select>
                        </div>

                        <div id="tech-libre-box" class="${draftPrev && !defaultTargetUid ? '' : 'hidden'}">
                            <label class="block text-[11px] font-bold text-slate-700 mb-1">Nom libre de la structure ou du lieu *</label>
                            <input type="text" id="tech-struct-libre" value="${esc(draftPrev && !defaultTargetUid ? draftPrev.structure_nom : '')}" placeholder="Ex: Comité des Fêtes de Beauzac / Salle polyvalente" class="input-clean bg-white" />
                        </div>
                    </div>

                    <!-- 2. Date & Horaires d'arrivée / départ -->
                    <div class="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <label class="text-xs font-extrabold uppercase tracking-wide text-slate-800">2. Date & Horaires d'intervention *</label>
                            <div class="flex gap-1.5">
                                <button type="button" onclick="CCMVR.App.setTechQuickDate(0)" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 tech-touch-btn">Aujourd'hui</button>
                                <button type="button" onclick="CCMVR.App.setTechQuickDate(-1)" class="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 tech-touch-btn">Hier</button>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1">Date *</label>
                                <input type="date" id="tech-date" required value="${esc(defaultDate)}" onchange="CCMVR.App.updateTechLiveSummary()" class="input-clean bg-white font-bold py-2.5" />
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1">Horaire d'arrivée *</label>
                                <input type="time" id="tech-heure-arr" required value="${esc(defaultArr)}" oninput="CCMVR.App.updateTechLiveSummary()" class="input-clean bg-white font-mono-code font-bold py-2.5 text-base" />
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1">Horaire de départ *</label>
                                <input type="time" id="tech-heure-dep" required value="${esc(defaultDep)}" oninput="CCMVR.App.updateTechLiveSummary()" class="input-clean bg-white font-mono-code font-bold py-2.5 text-base" />
                            </div>
                        </div>
                        <label class="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 cursor-pointer">
                            <input type="checkbox" id="tech-allow-overnight" onchange="CCMVR.App.updateTechLiveSummary()" class="rounded text-emerald-600" />
                            <span>Intervention nocturne (à cheval sur minuit)</span>
                        </label>
                    </div>

                    <!-- 3. Détail de l'intervention -->
                    <div class="space-y-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <label class="block text-xs font-extrabold uppercase tracking-wide text-slate-800">3. Détail de l'intervention *</label>
                        <div class="flex flex-wrap gap-1.5 pb-1">
                            ${quickDetails.map(q => `
                                <button type="button" onclick="CCMVR.App.appendTechQuickDetail('${esc(q.replace(/'/g, "\\'"))}')"
                                    class="px-2.5 py-1 rounded-full bg-white hover:bg-emerald-50 border border-slate-300 text-[11px] font-semibold text-slate-700">
                                    + ${esc(q)}
                                </button>
                            `).join('')}
                        </div>
                        <textarea id="tech-detail" required rows="3" placeholder="Décrivez brièvement les travaux effectués, matériel livré/installé..." class="input-clean bg-white text-sm">${esc(defaultDetail)}</textarea>
                    </div>

                    <!-- 4. Achat de matériel -->
                    <div class="space-y-2 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200">
                        <label class="block text-xs font-extrabold uppercase tracking-wide text-amber-950">4. Achat de matériel (si applicable)</label>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                                <label class="block text-[11px] font-bold text-amber-900 mb-1">Montant achat (€)</label>
                                <input type="number" id="tech-materiel-montant" step="0.01" min="0" value="${esc(defaultMatAmt)}" placeholder="0.00" oninput="CCMVR.App.updateTechLiveSummary()" class="input-clean bg-white font-mono-code font-bold py-2.5" />
                            </div>
                            <div class="sm:col-span-2">
                                <label class="block text-[11px] font-bold text-amber-900 mb-1">Détail matériel / fournisseur / N° bon (optionnel)</label>
                                <input type="text" id="tech-materiel-detail" value="${esc(defaultMatDetail)}" placeholder="Ex: Visserie + câble 25m (Bricomarché)" class="input-clean bg-white py-2.5" />
                            </div>
                        </div>
                    </div>

                    <!-- 5. Nom de l'agent & Équipe présente (1 seule déclaration pour tout le groupe) -->
                    <div class="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <label class="text-xs font-extrabold uppercase tracking-wide text-slate-800">5. Agent(s) intervenant(s) *</label>
                            <span class="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                1 seule saisie suffit pour toute l'équipe
                            </span>
                        </div>

                        <div>
                            <label class="block text-[11px] font-bold text-slate-600 mb-1">Agent déclarant (menu déroulant) *</label>
                            <select id="tech-agent-principal" onchange="CCMVR.App.onTechPrincipalAgentChange()" class="input-clean bg-white font-bold py-2.5">
                                ${agents.length > 0
                                    ? `<option value="">-- Choisir votre nom --</option>${agentOptionsHtml}`
                                    : `<option value="__SELF__">${esc(store.currentUser?.nom || 'Agent Technique')}</option>`
                                }
                            </select>
                        </div>

                        ${agents.length > 0 ? `
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1.5">
                                    Collègues présents avec vous (touchez pour cocher / décocher) :
                                </label>
                                <div id="tech-agent-chips-wrap" class="flex flex-wrap gap-2">
                                    ${agentChipsHtml}
                                </div>
                            </div>
                        ` : `
                            <div>
                                <label class="block text-[11px] font-bold text-slate-600 mb-1">Nombre total d'agents sur l'intervention</label>
                                <input type="number" id="tech-nb-agents-fallback" min="1" max="20" value="1" oninput="CCMVR.App.updateTechLiveSummary()" class="input-clean bg-white font-mono-code font-bold" />
                            </div>
                        `}
                    </div>

                    <!-- Récapitulatif temps réel -->
                    <div id="tech-live-summary" class="p-4 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                        <div class="text-xs space-y-0.5">
                            <div class="text-slate-300">Récapitulatif automatique :</div>
                            <div id="tech-summary-detail" class="font-bold text-white">2.00 h × 1 agent = 2.00 h-agent</div>
                        </div>
                        <div class="text-right">
                            <div class="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">Valorisation totale</div>
                            <div id="tech-summary-total" class="text-xl font-black font-mono-code text-emerald-400">52,00 €</div>
                        </div>
                    </div>

                    <button type="submit" class="w-full py-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl text-sm sm:text-base font-black uppercase tracking-wide shadow-lg tech-touch-btn transition">
                        ${draftPrev ? '✅ Valider le travail réalisé' : '💾 Enregistrer l\'intervention'}
                    </button>
                </form>
            </div>
        `;

        this.updateTechLiveSummary();
    },

    setTechQuickDate(offsetDays) {
        const d = new Date();
        d.setDate(d.getDate() + offsetDays);
        const inp = document.getElementById('tech-date');
        if (inp) {
            inp.value = d.toISOString().slice(0, 10);
            this.updateTechLiveSummary();
        }
    },

    appendTechQuickDetail(text) {
        const ta = document.getElementById('tech-detail');
        if (!ta) return;
        const cur = ta.value.trim();
        ta.value = cur ? `${cur} — ${text}` : text;
        ta.focus();
    },

    filterTechCatalogOptions() {
        const search = (document.getElementById('tech-struct-search')?.value || '').trim().toLowerCase();
        const communeFilter = (document.getElementById('tech-commune')?.value || '').trim().toLowerCase();
        const select = document.getElementById('tech-target-uid');
        if (!select) return;

        const currentVal = select.value;
        const catalog = window.CCMVR.Store.getStructuresAndEquipementsCatalog();
        const filtered = catalog.filter(c => {
            const label = `${c.nom} ${c.commune || ''}`.toLowerCase();
            const cCom = (c.commune || '').toLowerCase();
            const matchSearch = !search || label.includes(search);
            const matchCommune = !communeFilter || !cCom || cCom === communeFilter || cCom.includes(communeFilter);
            return matchSearch && (search ? true : matchCommune);
        });

        select.innerHTML = '';
        const defOpt = document.createElement('option');
        defOpt.value = '';
        defOpt.textContent = `-- Choisir parmi ${filtered.length} structure(s) / site(s) --`;
        select.appendChild(defOpt);

        filtered.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.uid;
            opt.dataset.commune = c.commune || '';
            opt.dataset.nom = c.nom || '';
            opt.textContent = `${c.nom}${c.commune ? ' — ' + c.commune : ''} ${c.kind === 'ASSOCIATION' ? '(Asso)' : '(Équipement)'}`;
            if (c.uid === currentVal) opt.selected = true;
            select.appendChild(opt);
        });

        const libreOpt = document.createElement('option');
        libreOpt.value = '__LIBRE__';
        libreOpt.textContent = '✏️ Saisie libre (structure ou lieu non listé)';
        if (currentVal === '__LIBRE__') libreOpt.selected = true;
        select.appendChild(libreOpt);
    },

    onTechCatalogSelectChange() {
        const select = document.getElementById('tech-target-uid');
        const libreBox = document.getElementById('tech-libre-box');
        const communeSel = document.getElementById('tech-commune');
        if (!select) return;

        const val = select.value;
        if (libreBox) {
            libreBox.classList.toggle('hidden', val !== '__LIBRE__');
        }
        const selectedOpt = select.options[select.selectedIndex];
        const optCommune = selectedOpt?.dataset?.commune || '';
        if (optCommune && communeSel) {
            const match = Array.from(communeSel.options).find(o => o.value.toLowerCase() === optCommune.toLowerCase());
            if (match) communeSel.value = match.value;
        }
    },

    onTechPrincipalAgentChange() {
        const sel = document.getElementById('tech-agent-principal');
        const val = sel?.value;
        if (val && val !== '__SELF__' && !this.techFormSelectedAgents.includes(val)) {
            this.techFormSelectedAgents.push(val);
            const chip = document.querySelector(`[data-agent-chip="${CSS.escape(val)}"]`);
            if (chip) {
                chip.classList.add('selected');
                const spanIcon = chip.querySelector('span');
                if (spanIcon) spanIcon.textContent = '✓';
            }
        }
        this.updateTechLiveSummary();
    },

    toggleTechAgentChip(agentId) {
        if (!Array.isArray(this.techFormSelectedAgents)) this.techFormSelectedAgents = [];
        const idx = this.techFormSelectedAgents.indexOf(agentId);
        if (idx >= 0) {
            this.techFormSelectedAgents.splice(idx, 1);
        } else {
            this.techFormSelectedAgents.push(agentId);
        }
        const chip = document.querySelector(`[data-agent-chip="${CSS.escape(agentId)}"]`);
        if (chip) {
            const isSel = this.techFormSelectedAgents.includes(agentId);
            chip.classList.toggle('selected', isSel);
            const spanIcon = chip.querySelector('span');
            if (spanIcon) spanIcon.textContent = isSel ? '✓' : '+';
        }
        this.updateTechLiveSummary();
    },

    _getSelectedAgentsPayload() {
        const store = window.CCMVR.Store;
        const agents = (store.state.agents_techniques || []).filter(a => a.actif !== false);
        const principalVal = document.getElementById('tech-agent-principal')?.value || '';

        const chosenIds = new Set(this.techFormSelectedAgents || []);
        if (principalVal && principalVal !== '__SELF__') {
            chosenIds.add(principalVal);
        }

        const list = [];
        chosenIds.forEach(idOrName => {
            const ag = agents.find(a => a.id === idOrName);
            if (ag) {
                list.push({ id: ag.id, nom: `${ag.prenom} ${ag.nom}`.trim() });
            }
        });

        if (list.length === 0) {
            const fallbackNb = parseInt(document.getElementById('tech-nb-agents-fallback')?.value || '1', 10) || 1;
            const fallbackName = store.currentUser?.nom || 'Agent Technique';
            for (let i = 0; i < fallbackNb; i++) {
                list.push({ id: store.currentUser?.agent_id || null, nom: i === 0 ? fallbackName : `Agent collègue #${i + 1}` });
            }
        }
        return list;
    },

    updateTechLiveSummary() {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const dateVal = document.getElementById('tech-date')?.value || new Date().toISOString().slice(0, 10);
        const annee = Number(dateVal.slice(0, 4)) || store.activeMillesime || 2027;
        const tarif = store.getTarifHoraireTechnique(annee);
        const hArr = document.getElementById('tech-heure-arr')?.value || '08:00';
        const hDep = document.getElementById('tech-heure-dep')?.value || '10:00';
        const allowOvernight = Boolean(document.getElementById('tech-allow-overnight')?.checked);
        const dureeRaw = store.computeDurationHours(hArr, hDep, allowOvernight);
        const duree = Math.max(0, dureeRaw);
        const agentsList = this._getSelectedAgentsPayload();
        const nb = Math.max(1, agentsList.length);
        const heuresTotal = Math.round(duree * nb * 100) / 100;
        const mat = parseFloat(document.getElementById('tech-materiel-montant')?.value) || 0;
        const total = Math.round((heuresTotal * tarif + mat) * 100) / 100;

        const detEl = document.getElementById('tech-summary-detail');
        const totEl = document.getElementById('tech-summary-total');
        if (detEl) {
            detEl.textContent = dureeRaw <= 0
                ? '⚠️ Horaire invalide : le départ doit être postérieur à l\'arrivée (ou cocher « nocturne »).'
                : `${duree.toFixed(2)} h × ${nb} agent${nb > 1 ? 's' : ''} = ${heuresTotal.toFixed(2)} h-agent${mat > 0 ? ` + ${fin.formatCurrency(mat)} matériel` : ''}`;
        }
        if (totEl) {
            totEl.textContent = fin.formatCurrency(total);
        }
    },

    async handleSaveTechIntervention(e) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        const editId = document.getElementById('tech-edit-id')?.value || '';
        const targetUid = document.getElementById('tech-target-uid')?.value || '';
        const commune = document.getElementById('tech-commune')?.value || '';
        const dateVal = document.getElementById('tech-date')?.value || new Date().toISOString().slice(0, 10);
        const hArr = document.getElementById('tech-heure-arr')?.value || '';
        const hDep = document.getElementById('tech-heure-dep')?.value || '';
        const allowOvernight = Boolean(document.getElementById('tech-allow-overnight')?.checked);
        const detail = document.getElementById('tech-detail')?.value.trim() || '';
        const matMontant = parseFloat(document.getElementById('tech-materiel-montant')?.value) || 0;
        const matDetail = document.getElementById('tech-materiel-detail')?.value.trim() || '';

        if (!targetUid || !commune || !dateVal || !hArr || !hDep || !detail) {
            this.toast('Merci de compléter tous les champs obligatoires (*).', 'error');
            return;
        }
        const duration = store.computeDurationHours(hArr, hDep, allowOvernight);
        if (duration <= 0) {
            this.toast('Horaire invalide : l\'heure de départ doit être strictement postérieure à l\'heure d\'arrivée (ou cochez « Intervention nocturne »).', 'error');
            return;
        }

        let structureId = null;
        let equipementId = null;
        let structureNom = '';
        let poleCode = store.currentUser?.pole_code || 'TECHNIQUE';

        if (targetUid === '__LIBRE__') {
            structureNom = (document.getElementById('tech-struct-libre')?.value || '').trim();
            if (!structureNom) {
                this.toast('Veuillez saisir le nom de la structure ou du site.', 'error');
                return;
            }
        } else {
            const cat = store.getStructuresAndEquipementsCatalog().find(c => c.uid === targetUid);
            if (cat) {
                structureId = cat.structure_id;
                equipementId = cat.equipement_id;
                structureNom = cat.nom;
                if (cat.pole_code) poleCode = cat.pole_code;
            }
        }

        const agentsPresents = this._getSelectedAgentsPayload();
        const principalId = document.getElementById('tech-agent-principal')?.value;
        const principalObj = (store.state.agents_techniques || []).find(a => a.id === principalId) || agentsPresents[0];
        const principalNom = principalObj
            ? (principalObj.prenom ? `${principalObj.prenom} ${principalObj.nom}`.trim() : principalObj.nom)
            : (store.currentUser?.nom || 'Agent Technique');

        const existing = editId ? (store.state.interventions_techniques || []).find(x => x.id === editId) : null;

        try {
            const res = await store.saveInterventionTechnique({
                id: editId || undefined,
                statut: 'REALISE',
                pole_code: existing?.pole_code || poleCode,
                structure_id: structureId,
                equipement_id: equipementId,
                structure_nom: structureNom,
                commune,
                date_intervention: dateVal,
                heure_arrivee: hArr,
                heure_depart: hDep,
                detail_intervention: detail,
                agent_declarant_id: principalObj?.id || store.currentUser?.agent_id || null,
                agent_declarant_nom: principalNom,
                agents_presents: agentsPresents,
                nb_agents: agentsPresents.length,
                achat_materiel_montant: matMontant,
                achat_materiel_detail: matDetail
            });

            this.techDraftFromPrevisionnelId = null;
            this.techFormSelectedAgents = store.currentUser?.agent_id ? [store.currentUser.agent_id] : [];
            this.renderMainView();
            this.toast(
                res.offlineQueued
                    ? '📴 Intervention enregistrée sur le téléphone (sera envoyée dès le retour du réseau).'
                    : '✅ Intervention enregistrée et valorisée avec succès !',
                res.offlineQueued ? 'warning' : 'success'
            );
        } catch (err) {
            this.toast('Erreur enregistrement : ' + err.message, 'error');
        }
    },

    startConvertPrevisionnel(interventionId) {
        this.techDraftFromPrevisionnelId = interventionId;
        const it = (window.CCMVR.Store.state.interventions_techniques || []).find(x => x.id === interventionId);
        if (it && Array.isArray(it.agents_presents) && it.agents_presents.length > 0) {
            this.techFormSelectedAgents = it.agents_presents.map(a => a.id).filter(Boolean);
        }
        this.switchTab('tech_saisie');
    },

    cancelPrevisionnelConversion() {
        this.techDraftFromPrevisionnelId = null;
        this.renderMainView();
    },

    // ==========================================================================
    // 2. AGENDA PARTAGÉ BIDIRECTIONNEL (PRÉVISIONNEL PÔLES <-> RÉEL AGENTS)
    // ==========================================================================

    renderTechAgendaPartage(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml;
        const annee = store.activeMillesime || new Date().getFullYear();
        if (!this.techAgendaViewMode) {
            this.techAgendaViewMode = (typeof window !== 'undefined' && window.innerWidth < 768) ? 'list' : 'calendar';
        }

        if (!this.techCalendarMonth) {
            const now = new Date();
            this.techCalendarMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        }

        const [yrStr, moStr] = this.techCalendarMonth.split('-');
        const yr = parseInt(yrStr, 10);
        const mo = parseInt(moStr, 10); // 1-12
        const monthDate = new Date(yr, mo - 1, 1);
        const monthLabel = monthDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

        const allInterventions = (store.state.interventions_techniques || []).filter(it => {
            const itYear = Number(it.annee || String(it.date_intervention || '').slice(0, 4));
            if (itYear && Number(itYear) !== Number(annee)) return false;
            if (this.techFilterStatut !== 'ALL' && it.statut !== this.techFilterStatut) return false;
            if (this.techFilterPole !== 'ALL' && it.pole_code !== this.techFilterPole) return false;
            if (this.techFilterCommune !== 'ALL' && it.commune !== this.techFilterCommune) return false;
            if (this.techFilterAgent !== 'ALL') {
                const matchAgent = (it.agent_declarant_id === this.techFilterAgent) ||
                    (Array.isArray(it.agents_presents) && it.agents_presents.some(a => a.id === this.techFilterAgent));
                if (!matchAgent) return false;
            }
            return true;
        });

        const communes = this._getCommunesList();
        const agents = store.state.agents_techniques || [];
        const poles = (store.state.poles || []).filter(p => p.code !== 'CDG');

        // Grille calendrier mensuelle
        const firstDayOfWeek = (new Date(yr, mo - 1, 1).getDay() + 6) % 7; // Lundi=0..Dimanche=6
        const daysInMonth = new Date(yr, mo, 0).getDate();
        const todayIso = new Date().toISOString().slice(0, 10);

        const cellsHtml = [];
        for (let i = 0; i < firstDayOfWeek; i++) {
            cellsHtml.push('<div class="min-h-[96px] bg-slate-50/70 border border-slate-100 rounded-xl"></div>');
        }
        for (let day = 1; day <= daysInMonth; day++) {
            const dateIso = `${yr}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const dayItems = allInterventions
                .filter(it => it.date_intervention === dateIso)
                .sort((a, b) => String(a.heure_arrivee || '').localeCompare(String(b.heure_arrivee || '')));
            const isToday = dateIso === todayIso;

            const pillsHtml = dayItems.map(it => {
                const isPrev = it.statut === 'PREVISIONNEL';
                const cls = isPrev
                    ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950'
                    : (it.statut === 'ANNULE' ? 'bg-slate-100 border-slate-200 text-slate-400 line-through' : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-950');
                const icon = isPrev ? '🕒' : (it.statut === 'ANNULE' ? '✕' : '✅');
                return `
                    <button type="button" onclick="CCMVR.App.openTechInterventionDetailModal('${esc(it.id)}')"
                        class="w-full text-left px-1.5 py-1 rounded-lg border text-[10px] leading-tight transition ${cls}">
                        <div class="font-extrabold truncate">${icon} ${esc(it.heure_arrivee || '')} ${esc(it.structure_nom)}</div>
                        <div class="text-[9px] opacity-80 truncate">${esc(it.commune)} (${esc(it.pole_code || 'TECH')})</div>
                    </button>
                `;
            }).join('');

            cellsHtml.push(`
                <div class="min-h-[104px] p-1.5 rounded-xl border ${isToday ? 'border-blue-500 bg-blue-50/30 ring-2 ring-blue-200' : 'border-slate-200 bg-white'} flex flex-col gap-1">
                    <div class="flex items-center justify-between px-1">
                        <span class="text-xs font-extrabold ${isToday ? 'text-blue-700' : 'text-slate-700'}">${day}</span>
                        ${this._canManagePrevisionnel() ? `
                            <button type="button" onclick="CCMVR.App.openPlanPrevisionnelModal('${dateIso}')" title="Planifier sur le ${day}" class="w-5 h-5 rounded hover:bg-slate-100 text-slate-400 hover:text-blue-600 text-xs font-bold">+</button>
                        ` : ''}
                    </div>
                    <div class="space-y-1 overflow-y-auto max-h-28">${pillsHtml}</div>
                </div>
            `);
        }

        const listRows = allInterventions
            .slice()
            .sort((a, b) => String(b.date_intervention).localeCompare(String(a.date_intervention)))
            .map(it => {
                const isPrev = it.statut === 'PREVISIONNEL';
                const badge = isPrev
                    ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">🕒 Prévisionnel</span>'
                    : (it.statut === 'ANNULE'
                        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">Annulé</span>'
                        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300">✅ Réalisé</span>');
                return `
                    <div class="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-blue-300 transition">
                        <div class="space-y-1 min-w-0">
                            <div class="flex flex-wrap items-center gap-2">
                                ${badge}
                                <span class="text-xs font-extrabold text-slate-900">${fin.formatDate(it.date_intervention)} • ${esc(it.heure_arrivee || '--:--')}–${esc(it.heure_depart || '--:--')}</span>
                                <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">${esc(it.pole_code || 'TECHNIQUE')}</span>
                            </div>
                            <div class="text-sm font-bold text-slate-900">${esc(it.structure_nom)} <span class="text-xs font-semibold text-slate-500">(${esc(it.commune)})</span></div>
                            <div class="text-xs text-slate-600">${esc(it.detail_intervention)}</div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            ${isPrev ? `
                                <button type="button" onclick="CCMVR.App.startConvertPrevisionnel('${esc(it.id)}')" class="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold">
                                    ✅ Déclarer réalisé
                                </button>
                            ` : ''}
                            <button type="button" onclick="CCMVR.App.openTechInterventionDetailModal('${esc(it.id)}')" class="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold">
                                Détails
                            </button>
                        </div>
                    </div>
                `;
            }).join('');

        container.innerHTML = `
            <div class="space-y-5">
                ${this._renderTechSqlNoticeBanner()}

                <!-- En-tête Agenda Partagé -->
                <div class="p-5 rounded-2xl bg-gradient-to-r from-indigo-950 via-blue-900 to-teal-900 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-white/15 text-blue-100 border border-white/20">
                            Agenda Partagé Bidirectionnel • Pôles Métiers ↔ Services Techniques
                        </span>
                        <h1 class="text-xl font-black text-white mt-1">Planning Prévisionnel & Interventions Réalisées (${annee})</h1>
                        <p class="text-xs text-blue-100 mt-0.5">
                            Les Pôles planifient leurs besoins en prévisionnel ; les Agents Techniques valident le réalisé et déclarent leurs interventions terrain.
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                        ${this._canManagePrevisionnel() ? `
                            <button type="button" onclick="CCMVR.App.openPlanPrevisionnelModal()" class="px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-extrabold shadow-md">
                                + Planifier (Prévisionnel)
                            </button>
                        ` : ''}
                        <button type="button" onclick="CCMVR.App.switchTab('tech_saisie')" class="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-extrabold shadow-md">
                            + Saisir du Réalisé
                        </button>
                        ${this._canManageEquipements() ? `
                            <button type="button" onclick="CCMVR.App.openAddEquipementModal()" class="px-3.5 py-2.5 bg-white/15 hover:bg-white/25 text-white border border-white/20 rounded-xl text-xs font-bold">
                                + Équipement / Site
                            </button>
                        ` : ''}
                    </div>
                </div>

                <!-- Barre de filtres & navigation mois -->
                <div class="card-minimal p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div class="flex items-center gap-2">
                        <button type="button" onclick="CCMVR.App.shiftTechAgendaMonth(-1)" class="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 font-bold">◀</button>
                        <span class="font-black text-sm text-slate-900 capitalize min-w-[140px] text-center">${esc(monthLabel)}</span>
                        <button type="button" onclick="CCMVR.App.shiftTechAgendaMonth(1)" class="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 font-bold">▶</button>
                    </div>

                    <div class="flex flex-wrap items-center gap-2">
                        <select onchange="CCMVR.App.setTechAgendaFilter('statut', this.value)" class="input-clean py-1.5 text-xs w-auto font-semibold">
                            <option value="ALL" ${this.techFilterStatut === 'ALL' ? 'selected' : ''}>Tous statuts</option>
                            <option value="PREVISIONNEL" ${this.techFilterStatut === 'PREVISIONNEL' ? 'selected' : ''}>🕒 Prévisionnel</option>
                            <option value="REALISE" ${this.techFilterStatut === 'REALISE' ? 'selected' : ''}>✅ Réalisé</option>
                        </select>
                        <select onchange="CCMVR.App.setTechAgendaFilter('pole', this.value)" class="input-clean py-1.5 text-xs w-auto font-semibold">
                            <option value="ALL" ${this.techFilterPole === 'ALL' ? 'selected' : ''}>Tous pôles</option>
                            ${poles.map(p => `<option value="${esc(p.code)}" ${this.techFilterPole === p.code ? 'selected' : ''}>${esc(p.code)}</option>`).join('')}
                        </select>
                        <select onchange="CCMVR.App.setTechAgendaFilter('commune', this.value)" class="input-clean py-1.5 text-xs w-auto font-semibold">
                            <option value="ALL" ${this.techFilterCommune === 'ALL' ? 'selected' : ''}>Toutes communes</option>
                            ${communes.map(c => `<option value="${esc(c)}" ${this.techFilterCommune === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                        </select>
                        <select onchange="CCMVR.App.setTechAgendaFilter('agent', this.value)" class="input-clean py-1.5 text-xs w-auto font-semibold">
                            <option value="ALL" ${this.techFilterAgent === 'ALL' ? 'selected' : ''}>Tous agents</option>
                            ${agents.map(a => `<option value="${esc(a.id)}" ${this.techFilterAgent === a.id ? 'selected' : ''}>${esc(a.prenom + ' ' + a.nom)}</option>`).join('')}
                        </select>
                        <div class="inline-flex rounded-xl border border-slate-300 overflow-hidden">
                            <button type="button" onclick="CCMVR.App.setTechAgendaView('calendar')" class="px-3 py-1.5 text-xs font-bold tech-touch-btn ${this.techAgendaViewMode === 'calendar' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}">Calendrier</button>
                            <button type="button" onclick="CCMVR.App.setTechAgendaView('list')" class="px-3 py-1.5 text-xs font-bold tech-touch-btn ${this.techAgendaViewMode === 'list' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}">Liste</button>
                        </div>
                    </div>
                </div>

                <!-- Légende -->
                <div class="flex flex-wrap items-center gap-3 text-[11px] font-bold px-1">
                    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300">🕒 Prévisionnel (planifié par Pôle / Chef)</span>
                    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">✅ Réalisé (validé par Agent Technique)</span>
                </div>

                ${this.techAgendaViewMode === 'calendar' ? `
                    <div class="card-minimal p-3 sm:p-4 overflow-x-auto">
                        <div class="min-w-[700px]">
                            <div class="grid grid-cols-7 gap-1.5 text-center text-[11px] font-extrabold text-slate-500 uppercase pb-2">
                                <div>Lun</div><div>Mar</div><div>Mer</div><div>Jeu</div><div>Ven</div><div>Sam</div><div>Dim</div>
                            </div>
                            <div class="grid grid-cols-7 gap-1.5">
                                ${cellsHtml.join('')}
                            </div>
                        </div>
                    </div>
                ` : `
                    <div class="space-y-2.5">
                        ${listRows || '<div class="card-minimal p-8 text-center text-xs text-slate-400">Aucune intervention correspondant aux filtres.</div>'}
                    </div>
                `}
            </div>
        `;
    },

    shiftTechAgendaMonth(delta) {
        const [yrStr, moStr] = (this.techCalendarMonth || new Date().toISOString().slice(0, 7)).split('-');
        const d = new Date(parseInt(yrStr, 10), parseInt(moStr, 10) - 1 + delta, 1);
        this.techCalendarMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        this.renderMainView();
    },

    setTechAgendaFilter(kind, value) {
        if (kind === 'statut') this.techFilterStatut = value;
        else if (kind === 'pole') this.techFilterPole = value;
        else if (kind === 'commune') this.techFilterCommune = value;
        else if (kind === 'agent') this.techFilterAgent = value;
        else if (kind === 'month') this.techFilterMonth = value;
        else if (kind === 'search') this.techFilterSearch = value;
        const active = document.activeElement;
        const isSearchInput = active && active.id === 'tech-journal-search-input';
        const selStart = isSearchInput ? active.selectionStart : null;
        const selEnd = isSearchInput ? active.selectionEnd : null;
        this.renderMainView();
        if (kind === 'search' || isSearchInput) {
            const el = document.getElementById('tech-journal-search-input');
            if (el) {
                el.focus();
                if (typeof selStart === 'number' && typeof selEnd === 'number') {
                    try { el.setSelectionRange(selStart, selEnd); } catch (e) {}
                }
            }
        }
    },

    setTechAgendaView(mode) {
        this.techAgendaViewMode = mode;
        this.renderMainView();
    },

    openPlanPrevisionnelModal(defaultDate = '') {
        const store = window.CCMVR.Store;
        const esc = window.CCMVR.escapeHtml;
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        const catalog = store.getStructuresAndEquipementsCatalog();
        const communes = this._getCommunesList();
        const agents = (store.state.agents_techniques || []).filter(a => a.actif !== false);
        const poles = (store.state.poles || []).filter(p => p.code !== 'CDG');
        const userPole = store.currentUser?.pole_code || 'TECHNIQUE';
        const dDate = defaultDate || new Date().toISOString().slice(0, 10);

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-amber-600 to-orange-600 text-white px-6 py-4 flex items-center justify-between">
                <div>
                    <h3 id="universal-modal-title" class="font-black text-base text-white">📅 Planifier une intervention (Prévisionnel)</h3>
                    <p class="text-[11px] text-amber-100">Visible immédiatement sur l'agenda partagé des Services Techniques</p>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-white/80 hover:text-white font-bold">✕</button>
            </div>
            <form onsubmit="CCMVR.App.handleSavePrevisionnel(event)" class="p-6 space-y-4 text-xs">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Pôle demandeur *</label>
                        <select id="prev-pole" class="input-clean font-bold">
                            ${poles.map(p => `<option value="${esc(p.code)}" ${p.code === userPole ? 'selected' : ''}>${esc(p.libelle)}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Commune *</label>
                        <select id="prev-commune" required class="input-clean font-bold">
                            <option value="">-- Commune --</option>
                            ${communes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
                        </select>
                    </div>
                </div>

                <div>
                    <label class="block font-bold text-slate-700 mb-1">Structure ou Équipement *</label>
                    <select id="prev-target-uid" required onchange="CCMVR.App.onPrevCatalogChange()" class="input-clean font-bold">
                        <option value="">-- Choisir une association ou un équipement --</option>
                        ${catalog.map(c => `<option value="${esc(c.uid)}" data-commune="${esc(c.commune)}">${esc(c.nom)}${c.commune ? ' — ' + esc(c.commune) : ''}</option>`).join('')}
                        <option value="__LIBRE__">✏️ Saisie libre</option>
                    </select>
                </div>

                <div id="prev-libre-box" class="hidden">
                    <label class="block font-bold text-slate-700 mb-1">Nom libre du lieu / structure *</label>
                    <input type="text" id="prev-struct-libre" class="input-clean" placeholder="Ex: Fête de la musique Place du Vallon" />
                </div>

                <div class="grid grid-cols-3 gap-2.5">
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Date prévue *</label>
                        <input type="date" id="prev-date" required value="${esc(dDate)}" class="input-clean font-bold" />
                    </div>
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Arrivée prévue *</label>
                        <input type="time" id="prev-arr" required value="08:30" class="input-clean font-mono-code font-bold" />
                    </div>
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Départ prévu *</label>
                        <input type="time" id="prev-dep" required value="11:30" class="input-clean font-mono-code font-bold" />
                    </div>
                </div>

                <div>
                    <label class="block font-bold text-slate-700 mb-1">Détail du besoin / travaux prévus *</label>
                    <textarea id="prev-detail" required rows="3" placeholder="Ex: Montage podium + installation 20 barrières Vauban..." class="input-clean"></textarea>
                </div>

                <div class="grid grid-cols-2 gap-3">
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Agent pressenti (optionnel)</label>
                        <select id="prev-agent" class="input-clean">
                            <option value="">-- À affecter par les Services Tech --</option>
                            ${agents.map(a => `<option value="${esc(a.id)}">${esc(a.prenom + ' ' + a.nom)}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Nb agents estimé</label>
                        <input type="number" id="prev-nb-agents" min="1" max="15" value="1" class="input-clean font-mono-code font-bold" />
                    </div>
                </div>

                <div class="flex justify-end gap-2 pt-2">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 font-bold text-slate-700">Annuler</button>
                    <button type="submit" class="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold rounded-xl shadow">Inscrire à l'Agenda</button>
                </div>
            </form>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    },

    onPrevCatalogChange() {
        const sel = document.getElementById('prev-target-uid');
        const libre = document.getElementById('prev-libre-box');
        const commSel = document.getElementById('prev-commune');
        if (!sel) return;
        if (libre) libre.classList.toggle('hidden', sel.value !== '__LIBRE__');
        const c = sel.options[sel.selectedIndex]?.dataset?.commune || '';
        if (c && commSel) {
            const match = Array.from(commSel.options).find(o => o.value.toLowerCase() === c.toLowerCase());
            if (match) commSel.value = match.value;
        }
    },

    async handleSavePrevisionnel(e) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        const targetUid = document.getElementById('prev-target-uid')?.value || '';
        const commune = document.getElementById('prev-commune')?.value || '';
        const poleCode = document.getElementById('prev-pole')?.value || 'TECHNIQUE';
        const dateVal = document.getElementById('prev-date')?.value;
        const arr = document.getElementById('prev-arr')?.value;
        const dep = document.getElementById('prev-dep')?.value;
        const detail = document.getElementById('prev-detail')?.value.trim();
        const agentId = document.getElementById('prev-agent')?.value || '';
        const nbAgents = parseInt(document.getElementById('prev-nb-agents')?.value || '1', 10) || 1;

        let structureId = null;
        let equipementId = null;
        let structureNom = '';
        if (targetUid === '__LIBRE__') {
            structureNom = document.getElementById('prev-struct-libre')?.value.trim() || '';
        } else {
            const cat = store.getStructuresAndEquipementsCatalog().find(x => x.uid === targetUid);
            if (cat) {
                structureId = cat.structure_id;
                equipementId = cat.equipement_id;
                structureNom = cat.nom;
            }
        }
        if (!structureNom) {
            this.toast('Veuillez préciser le nom du lieu ou de la structure.', 'error');
            return;
        }

        const ag = (store.state.agents_techniques || []).find(a => a.id === agentId);
        const agentsPresents = ag ? [{ id: ag.id, nom: `${ag.prenom} ${ag.nom}`.trim() }] : [];

        try {
            await store.saveInterventionTechnique({
                statut: 'PREVISIONNEL',
                pole_code: poleCode,
                structure_id: structureId,
                equipement_id: equipementId,
                structure_nom: structureNom,
                commune,
                date_intervention: dateVal,
                heure_arrivee: arr,
                heure_depart: dep,
                detail_intervention: detail,
                agent_declarant_id: ag?.id || null,
                agent_declarant_nom: ag ? `${ag.prenom} ${ag.nom}`.trim() : 'À affecter',
                agents_presents: agentsPresents,
                nb_agents: nbAgents
            });
            this.closeModal();
            this.renderMainView();
            this.toast('Créneau prévisionnel ajouté à l\'agenda partagé !', 'success');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    openTechInterventionDetailModal(interventionId) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml;
        const it = (store.state.interventions_techniques || []).find(x => x.id === interventionId);
        if (!it) return;

        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        const isPrev = it.statut === 'PREVISIONNEL';
        const agentsStr = Array.isArray(it.agents_presents) && it.agents_presents.length > 0
            ? it.agents_presents.map(a => a.nom || a).join(', ')
            : (it.agent_declarant_nom || 'Non affecté');
        const canDelete = this._canManageAgentsAndTarif() || (isPrev && this._canManagePrevisionnel());

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="px-6 py-4 ${isPrev ? 'bg-amber-600' : 'bg-emerald-700'} text-white flex items-center justify-between">
                <div>
                    <span class="text-[10px] font-extrabold uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full">
                        ${isPrev ? '🕒 Prévisionnel' : '✅ Intervention Réalisée'} • ${esc(it.pole_code || 'TECHNIQUE')}
                    </span>
                    <h3 id="universal-modal-title" class="text-base font-black text-white mt-1">${esc(it.structure_nom)}</h3>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-white/80 hover:text-white font-bold">✕</button>
            </div>
            <div class="p-6 space-y-3 text-xs">
                <div class="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div><span class="text-slate-500 block">Commune</span><strong class="text-slate-900">${esc(it.commune)}</strong></div>
                    <div><span class="text-slate-500 block">Date</span><strong class="text-slate-900">${fin.formatDate(it.date_intervention)}</strong></div>
                    <div><span class="text-slate-500 block">Horaires</span><strong class="font-mono-code text-slate-900">${esc(it.heure_arrivee || '--:--')} → ${esc(it.heure_depart || '--:--')} (${Number(it.duree_heures || 0).toFixed(2)} h)</strong></div>
                    <div><span class="text-slate-500 block">Effectif</span><strong class="text-slate-900">${it.nb_agents || 1} agent(s) (${Number(it.heures_agents_total || 0).toFixed(2)} h-agent)</strong></div>
                </div>
                <div>
                    <span class="font-bold text-slate-500 block mb-1">Détail de l'intervention</span>
                    <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 whitespace-pre-line">${esc(it.detail_intervention)}</div>
                </div>
                <div>
                    <span class="font-bold text-slate-500 block mb-1">Agent(s)</span>
                    <div class="font-bold text-slate-900">${esc(agentsStr)}</div>
                </div>
                ${Number(it.achat_materiel_montant || 0) > 0 ? `
                    <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
                        <strong>Achat de matériel :</strong> ${fin.formatCurrency(it.achat_materiel_montant)}
                        ${it.achat_materiel_detail ? `— ${esc(it.achat_materiel_detail)}` : ''}
                    </div>
                ` : ''}
                <div class="p-3.5 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                    <span>Valorisation (${fin.formatCurrency(it.tarif_horaire_applique)}/h)</span>
                    <strong class="text-base font-mono-code text-emerald-400">${fin.formatCurrency(it.cout_total)}</strong>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2 pt-2">
                    ${canDelete ? `
                        <button type="button" onclick="CCMVR.App.handleDeleteTechIntervention('${esc(it.id)}')" class="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-bold">
                            🗑️ Supprimer
                        </button>
                    ` : '<span></span>'}
                    <div class="flex gap-2">
                        ${isPrev ? `
                            <button type="button" onclick="CCMVR.App.closeModal(); CCMVR.App.startConvertPrevisionnel('${esc(it.id)}');" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold">
                                ✅ Déclarer le réalisé
                            </button>
                        ` : ''}
                        <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700">Fermer</button>
                    </div>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    },

    async handleDeleteTechIntervention(id) {
        if (!confirm('Supprimer définitivement cette ligne d\'intervention ?')) return;
        try {
            await window.CCMVR.Store.deleteInterventionTechnique(id);
            this.closeModal(true);
            this.renderMainView();
            this.toast('Intervention supprimée.', 'info');
        } catch (err) {
            this.toast('Erreur suppression intervention : ' + (err.message || err), 'error');
        }
    },

    _filterTechInterventions(annee, onlyMyInterventions = false) {
        const store = window.CCMVR.Store;
        const myAgentId = store.currentUser?.agent_id;
        return (store.state.interventions_techniques || []).filter(it => {
            if (Number(it.annee) !== Number(annee)) return false;
            if (onlyMyInterventions && myAgentId) {
                const isMine = it.agent_declarant_id === myAgentId ||
                    (Array.isArray(it.agents_presents) && it.agents_presents.some(a => a.id === myAgentId));
                if (!isMine) return false;
            }
            if (this.techFilterStatut !== 'ALL' && it.statut !== this.techFilterStatut) return false;
            if (this.techFilterCommune !== 'ALL' && it.commune !== this.techFilterCommune) return false;
            if (this.techFilterAgent !== 'ALL') {
                const matchA = it.agent_declarant_id === this.techFilterAgent ||
                    (Array.isArray(it.agents_presents) && it.agents_presents.some(a => a.id === this.techFilterAgent));
                if (!matchA) return false;
            }
            if (this.techFilterMonth !== 'ALL' && !String(it.date_intervention || '').startsWith(`${annee}-${this.techFilterMonth}`)) return false;
            if (this.techFilterSearch) {
                const q = this.techFilterSearch.toLowerCase();
                const hay = `${it.structure_nom} ${it.commune} ${it.detail_intervention} ${it.agent_declarant_nom} ${it.achat_materiel_detail}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    },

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
        if (navigator.clipboard) {
            navigator.clipboard.writeText(txt).then(() => {
                this.toast(`Identifiant ${identifiant} et lien du portail copiés !`, 'info');
            }).catch(() => {});
        } else {
            prompt('Copiez les informations ci-dessous :', txt);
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
