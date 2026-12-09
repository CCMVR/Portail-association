// ==============================================================================
// MODULE CCMVR: POLE CONFIG (CRITÈRES, BARÈMES & DISPOSITIFS / VOLETS)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.PoleConfig = {
    // ==========================================================================
    // 3. CONFIGURATEUR VISUEL DE CRITÈRES & BARÈME SANS CODE DU PÔLE MÉTIER
    // ==========================================================================,

    renderPoleCriteresConfig(container) {
        container = container || document.getElementById('app-main');
        if (!container) return;
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const poleObj = store.state.poles.find(p => p.code === poleCode) || store.state.poles[0] || { code: poleCode, libelle: 'Pôle ' + poleCode };
        const criteres = store.state.criteres_metiers.filter(c => c.pole_id === poleObj.id);
        const formulaObj = store.getPoleFormula(poleCode);
        const weights = formulaObj.weights || {};
        const forfaitSocle = Number(formulaObj.forfait_socle) || 0;

        const categories = store.getPoleCategories(poleCode);

        // Si le pôle dispose de catégories configurées (Multi-Dispositifs)
        if (categories && categories.length > 0) {
            if (!this.currentPoleCategory || !categories.some(c => c.id === this.currentPoleCategory)) {
                this.currentPoleCategory = categories[0].id;
            }
            const activeCategory = categories.find(c => c.id === this.currentPoleCategory) || categories[0];
            const valeurPoint = activeCategory.valeur_point || 5.25;
            const modeCalcul = activeCategory.mode_calcul || 'POINTS';

            const categoryTabsHtml = `
                <div class="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200">
                    <span class="text-xs font-black text-slate-500 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
                        <i data-lucide="layers" class="w-3.5 h-3.5 text-orange-600"></i> Dispositifs du Pôle (${categories.length}) :
                    </span>
                    ${categories.map(c => `
                        <button type="button" onclick="CCMVR.App.selectPoleCategory('${c.id}')"
                            class="px-4 py-2 rounded-xl text-xs font-extrabold transition flex items-center gap-2 shrink-0 ${c.id === activeCategory.id ? 'bg-orange-600 text-white shadow-md' : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'}">
                            <i data-lucide="folder" class="w-3.5 h-3.5"></i>
                            <span>${c.nom}</span>
                            <span class="px-1.5 py-0.5 rounded text-[10px] ${c.id === activeCategory.id ? 'bg-orange-700 text-white' : 'bg-slate-100 text-slate-600'}">${(c.volets || []).length} volet${(c.volets || []).length > 1 ? 's' : ''}</span>
                        </button>
                    `).join('')}
                    <button type="button" onclick="CCMVR.App.openEditCategoryModal()" class="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition flex items-center gap-1.5 shrink-0" title="Ajouter une nouvelle catégorie / dispositif pour ce pôle">
                        <i data-lucide="plus-circle" class="w-3.5 h-3.5 text-orange-600"></i> + Nouveau Dispositif
                    </button>
                </div>
            `;

            const voletsListHtml = (activeCategory.volets || []).map(v => {
                const critsHtml = (v.criteres || []).map(c => {
                    let modeBadge = '';
                    if (c.mode_val === 'POURCENTAGE_DIRECT') {
                        modeBadge = `<span class="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono-code font-bold text-xs">${Math.round((c.taux || 0.25) * 100)} % ${c.plafond_montant ? '(max ' + c.plafond_montant + ' €)' : ''}</span>`;
                    } else if (c.mode_val === 'EUROS_DIRECT') {
                        modeBadge = `<span class="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono-code font-bold text-xs">Forfait direct €</span>`;
                    } else {
                        modeBadge = `<span class="px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-700 font-mono-code font-black text-xs">${c.points !== undefined ? c.points : 10} pt${(c.points || 10) > 1 ? 's' : ''}</span>`;
                    }

                    let limitsBadge = '';
                    if (c.plafond) {
                        limitsBadge += `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">Max : ${c.plafond} ${c.unite || ''}</span>`;
                    }
                    if (c.plancher) {
                        limitsBadge += `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">Min requis : ${c.plancher}</span>`;
                    }

                    return `
                        <div class="p-3 bg-white border border-slate-200 rounded-xl hover:border-orange-300 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                            <div class="space-y-1 flex-1">
                                <div class="flex items-center gap-2 flex-wrap">
                                    <span class="text-xs font-bold text-slate-900">${c.libelle}</span>
                                    ${modeBadge}
                                    ${limitsBadge}
                                </div>
                                <div class="text-[11px] text-slate-500">${c.aide || ''}</div>
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                <button type="button" onclick="CCMVR.App.openEditCritereModal('${v.id}', '${c.code}')" class="px-2.5 py-1.5 text-xs font-bold text-orange-700 bg-orange-50 hover:bg-orange-100 rounded-lg transition border border-orange-200 flex items-center gap-1">
                                    <i data-lucide="edit-3" class="w-3.5 h-3.5"></i> Modifier
                                </button>
                                <button type="button" onclick="CCMVR.App.handleDeleteCritere('${v.id}', '${c.code}')" class="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition" title="Supprimer ce critère">
                                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                                </button>
                            </div>
                        </div>
                    `;
                }).join('');

                return `
                    <div class="border border-slate-200 rounded-2xl bg-white overflow-hidden shadow-2xs">
                        <div class="p-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div class="space-y-0.5">
                                <div class="flex items-center gap-2 flex-wrap">
                                    <span class="text-[10px] font-black uppercase tracking-wider text-orange-700 bg-orange-100 px-2 py-0.5 rounded">Volet ${v.numero}</span>
                                    <h3 class="text-xs font-black text-slate-900">${v.titre}</h3>
                                    ${v.justificatif_requis ? `
                                        <span class="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 flex items-center gap-1">
                                            <i data-lucide="paperclip" class="w-3 h-3 text-amber-600"></i> ${v.justificatif_label || 'Justificatif requis'}
                                        </span>
                                    ` : ''}
                                </div>
                                ${v.description ? `<p class="text-[11px] text-slate-500">${v.description}</p>` : ''}
                            </div>
                            <div class="flex items-center gap-2 shrink-0">
                                <button type="button" onclick="CCMVR.App.openEditCritereModal('${v.id}')" class="px-3 py-1.5 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 shadow-2xs">
                                    <i data-lucide="plus-circle" class="w-3.5 h-3.5"></i> + Ajouter Critère
                                </button>
                                <button type="button" onclick="CCMVR.App.openEditVoletModal('${v.id}')" class="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200 transition" title="Paramètres du volet">
                                    <i data-lucide="settings" class="w-4 h-4"></i>
                                </button>
                                ${(activeCategory.volets || []).length > 1 ? `
                                    <button type="button" onclick="CCMVR.App.handleDeleteVolet('${v.id}')" class="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition" title="Supprimer ce volet">
                                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                                    </button>
                                ` : ''}
                            </div>
                        </div>
                        <div class="p-4 space-y-2.5 bg-slate-50/30">
                            ${critsHtml || '<div class="text-xs text-slate-400 italic py-2 text-center">Aucun critère dans ce volet. Cliquez sur "+ Ajouter Critère".</div>'}
                        </div>
                    </div>
                `;
            }).join('');

            container.innerHTML = `
                <div class="space-y-6">
                    <!-- Barre de navigation des Catégories / Dispositifs -->
                    ${categoryTabsHtml}

                    <!-- Bannière Catégorie Active -->
                    <div class="p-6 rounded-2xl bg-gradient-to-r from-orange-950 via-slate-900 to-slate-900 text-white shadow-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div>
                            <div class="flex items-center gap-2 flex-wrap">
                                <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-orange-500/30 text-orange-200 border border-orange-400/30">
                                    ${poleObj.libelle} • Dispositif actif
                                </span>
                                <span class="text-xs font-bold text-orange-300">#${activeCategory.id}</span>
                            </div>
                            <h1 class="text-xl font-extrabold text-white mt-1">${activeCategory.nom}</h1>
                            <p class="text-xs text-orange-200 mt-0.5">${activeCategory.description || 'Dispositif d’aide et de subvention du pôle'}</p>
                        </div>
                        <div class="flex items-center gap-2 flex-wrap">
                            <button type="button" onclick="CCMVR.App.openEditCategoryModal('${activeCategory.id}')" class="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl transition border border-white/20 flex items-center gap-1.5">
                                <i data-lucide="edit-3" class="w-3.5 h-3.5"></i> Renommer / Paramètres
                            </button>
                            <button type="button" onclick="CCMVR.App.openEditVoletModal()" class="px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center gap-1.5">
                                <i data-lucide="folder-plus" class="w-4 h-4"></i> + Nouveau Volet
                            </button>
                            ${categories.length > 1 ? `
                                <button type="button" onclick="CCMVR.App.handleDeleteCategory('${activeCategory.id}')" class="p-2 bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 rounded-xl transition border border-rose-500/30" title="Supprimer ce dispositif">
                                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                                </button>
                            ` : ''}
                        </div>
                    </div>

                    ${(!categories || categories.length === 0) ? emptyDispositifCard : ''}
                <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <!-- Colonne Gauche : Mode, Valeur du point & Simulateur -->
                        <div class="space-y-6">
                            <!-- Carte Mode de calcul & Valeur du Point -->
                            <div class="card-minimal card-accent-orange p-5 space-y-4">
                                <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                    <i data-lucide="calculator" class="w-4 h-4 text-orange-600"></i>
                                    1. Mode de Valorisation du Dispositif
                                </h2>
                                
                                <div class="space-y-2">
                                    <label class="block text-xs font-bold text-slate-700">Méthode de calcul retenue :</label>
                                    <div class="grid grid-cols-1 gap-2">
                                        <button type="button" onclick="CCMVR.App.handleToggleSportMode('POINTS')" class="p-3 rounded-xl border text-left transition flex items-center justify-between ${modeCalcul === 'POINTS' ? 'bg-orange-50 border-orange-500 text-orange-950 font-bold' : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'}">
                                            <div>
                                                <div class="text-xs font-bold">Système à Points (Grille barémée)</div>
                                                <div class="text-[10px] text-slate-500">Pondération selon critères et valeur du point</div>
                                            </div>
                                            ${modeCalcul === 'POINTS' ? '<i data-lucide="check-circle" class="w-4 h-4 text-orange-600"></i>' : ''}
                                        </button>
                                        <button type="button" onclick="CCMVR.App.handleToggleSportMode('EUROS')" class="p-3 rounded-xl border text-left transition flex items-center justify-between ${modeCalcul === 'EUROS' ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold' : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'}">
                                            <div>
                                                <div class="text-xs font-bold">Forfait Direct en Euros (€)</div>
                                                <div class="text-[10px] text-slate-500">Somme des aides directes et pourcentages</div>
                                            </div>
                                            ${modeCalcul === 'EUROS' ? '<i data-lucide="check-circle" class="w-4 h-4 text-emerald-600"></i>' : ''}
                                        </button>
                                        <button type="button" onclick="CCMVR.App.handleToggleSportMode('SANS_CALCUL')" class="p-3 rounded-xl border text-left transition flex items-center justify-between ${modeCalcul === 'SANS_CALCUL' ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold' : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'}">
                                            <div>
                                                <div class="text-xs font-bold">Sans Barème Automatique</div>
                                                <div class="text-[10px] text-slate-500">Montant libre fixé par arbitrage de commission</div>
                                            </div>
                                            ${modeCalcul === 'SANS_CALCUL' ? '<i data-lucide="check-circle" class="w-4 h-4 text-blue-600"></i>' : ''}
                                        </button>
                                    </div>
                                </div>

                                ${modeCalcul === 'POINTS' ? `
                                    <div class="p-4 bg-orange-50/70 border border-orange-200 rounded-xl space-y-2">
                                        <label class="block text-xs font-extrabold text-orange-950">
                                            Valeur Officielle du Point (€ / pt) :
                                        </label>
                                        <div class="flex items-center gap-2">
                                            <input type="number" id="pole-sport-point-valeur" step="0.05" min="0.1" value="${valeurPoint}" class="input-clean font-mono-code text-base font-extrabold text-orange-700 w-32 text-right bg-white"/>
                                            <span class="text-xs font-bold text-orange-900">€ / pt</span>
                                            <button type="button" onclick="CCMVR.App.handleSaveSportPointValue()" class="px-3 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 shadow-2xs">
                                                <i data-lucide="save" class="w-3.5 h-3.5"></i> Appliquer
                                            </button>
                                        </div>
                                    </div>
                                ` : ''}
                            </div>
                        </div>

                        <!-- Colonne Droite : Liste des Volets et Critères -->
                        <div class="lg:col-span-2 space-y-4">
                            <div class="flex items-center justify-between">
                                <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                    <i data-lucide="list-checks" class="w-4 h-4 text-orange-600"></i>
                                    Volets & Critères du Dispositif (${(activeCategory.volets || []).length} Volets)
                                </h2>
                                <span class="text-xs text-orange-700 bg-orange-50 px-2.5 py-1 rounded-lg border border-orange-200 font-bold">100% Modifiable</span>
                            </div>
                            <div class="space-y-4">
                                ${voletsListHtml || '<div class="p-8 text-center text-slate-400 bg-white rounded-2xl border border-slate-200 italic text-xs">Aucun volet pour ce dispositif. Cliquez sur "+ Nouveau Volet" pour commencer.</div>'}
                            </div>
                        </div>
                    </div>
                </div>
            `;
            lucide?.createIcons?.();
            return;
        }

        // Si AUCUNE catégorie n'est configurée pour ce pôle
        const emptyDispositifCard = `
            <div class="p-8 rounded-2xl bg-white border border-slate-200 text-center space-y-4 shadow-sm mb-6">
                <div class="w-14 h-14 rounded-2xl bg-orange-50 text-orange-600 mx-auto flex items-center justify-center font-bold">
                    <i data-lucide="folder-plus" class="w-7 h-7"></i>
                </div>
                <div class="max-w-md mx-auto space-y-1">
                    <h3 class="text-base font-extrabold text-slate-900">Aucun dispositif spécifique configuré pour le ${poleObj.libelle}</h3>
                    <p class="text-xs text-slate-500">Par défaut, les associations peuvent déposer des demandes générales sans formulaire d'indicateurs obligatoire. Vous pouvez créer un premier dispositif (ex: « Fonctionnement global », « Appel à projet ») pour lui associer des volets et des critères personnalisés.</p>
                </div>
                <button type="button" onclick="CCMVR.App.openEditCategoryModal()" class="px-5 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs shadow-md inline-flex items-center gap-2">
                    <i data-lucide="plus-circle" class="w-4 h-4"></i> + Créer un 1er Dispositif / Catégorie
                </button>
            </div>
        `;

        // Construction des lignes du Barème Visuel Sans Code
        const baremeRowsHtml = criteres.map(c => {
            const isBool = c.type_donnee === 'boolean';
            const isText = c.type_donnee === 'text';
            const defaultWeight = weights[c.code_variable] !== undefined
                ? weights[c.code_variable]
                : (isBool ? 500 : (c.type_donnee === 'number' ? 15 : 0));

            return `
                <div class="p-4 bg-white border border-slate-200 rounded-xl hover:border-indigo-300 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
                    <div class="space-y-1 flex-1">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                                isBool ? 'bg-purple-100 text-purple-800' : (isText ? 'bg-slate-100 text-slate-600' : 'bg-blue-100 text-blue-800')
                            }">
                                ${isBool ? 'Case Oui / Non' : (isText ? 'Texte informatif' : 'Nombre / Quantité')}
                            </span>
                            <span class="text-xs font-extrabold text-slate-900">${c.libelle}</span>
                        </div>
                        <div class="text-[11px] text-slate-500">${c.aide_saisie || 'Renseigné par l\'association lors du dépôt de dossier'}</div>
                    </div>

                    <!-- Règle de calcul en français ultra-simple -->
                    <div class="flex items-center gap-3 shrink-0">
                        ${isText ? `
                            <span class="text-[11px] italic text-slate-400 px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">Critère qualitatif (0 €)</span>
                        ` : `
                            <div class="flex items-center gap-2 bg-indigo-50/70 px-3 py-2 rounded-xl border border-indigo-200">
                                <span class="text-xs font-bold text-indigo-950">
                                    ${isBool ? 'Bonus si OUI :' : 'Multiplier par :'}
                                </span>
                                <input type="number" step="0.5" min="0"
                                    data-bareme-var="${c.code_variable}"
                                    data-bareme-type="${c.type_donnee}"
                                    data-bareme-label="${c.libelle.replace(/"/g, '&quot;')}"
                                    value="${defaultWeight}"
                                    oninput="CCMVR.App.recalcVisualBareme('${poleCode}')"
                                    class="w-24 px-2.5 py-1 text-right font-mono-code text-xs font-extrabold text-indigo-700 bg-white border border-indigo-300 rounded-lg focus:ring-2 focus:ring-indigo-500"/>
                                <span class="text-xs font-extrabold text-indigo-800">
                                    ${isBool ? '€ forfaitaire' : '€ / unité'}
                                </span>
                            </div>
                        `}
                        <button onclick="CCMVR.App.handleDeleteCritere('${c.id}')" class="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition" title="Supprimer ce critère">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        // Construction des champs du simulateur en direct
        const simFieldsHtml = criteres.filter(c => c.type_donnee !== 'text').map(c => {
            const isBool = c.type_donnee === 'boolean';
            return `
                <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-800/80">
                    <span class="text-xs text-slate-300 truncate">${c.libelle}</span>
                    ${isBool ? `
                        <select data-sim-var="${c.code_variable}" onchange="CCMVR.App.recalcVisualBareme('${poleCode}')" class="bg-slate-800 text-white text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-700">
                            <option value="1" style="background:#0f172a;color:#fff;" selected>OUI</option>
                            <option value="0" style="background:#0f172a;color:#fff;">NON</option>
                        </select>
                    ` : `
                        <input type="number" data-sim-var="${c.code_variable}" value="50" min="0"
                            oninput="CCMVR.App.recalcVisualBareme('${poleCode}')"
                            class="w-20 px-2 py-1 text-right font-mono-code text-xs font-bold bg-slate-800 text-white border border-slate-700 rounded-lg"/>
                    `}
                </div>
            `;
        }).join('');

        container.innerHTML = `
            <div class="space-y-6">
                <!-- Bannière colorée moderne -->
                <div class="p-5 rounded-2xl bg-gradient-to-r from-indigo-900 via-blue-900 to-slate-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-500/30 text-blue-200 border border-blue-400/30">
                            Constructeur Visuel Sans Code • ${poleObj.code}
                        </span>
                        <h1 class="text-xl font-extrabold text-white mt-1">Critères & Barème Automatique — ${poleObj.libelle}</h1>
                        <p class="text-xs text-blue-200 mt-0.5">Aucune formule mathématique à taper : indiquez simplement le montant en Euros (€) attribué pour chaque critère.</p>
                    </div>
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <!-- Colonne Gauche : Ajout ultra-simple d'une question + simulateur en direct -->
                    <div class="space-y-6">
                        <div class="card-minimal card-accent-indigo p-5 space-y-4">
                            <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                <div class="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                                    <i data-lucide="plus-circle" class="w-4 h-4"></i>
                                </div>
                                1. Créer une Nouvelle Question
                            </h2>
                            <form onsubmit="CCMVR.App.handleAddCritere(event, '${poleObj.id}', '${poleCode}')" class="space-y-3 text-xs">
                                <div>
                                    <label class="block font-bold text-slate-700 mb-1">Question posée à l'association *</label>
                                    <input type="text" id="new-crit-libelle" required placeholder="Ex: Nombre d'éducateurs diplômés" class="input-clean"/>
                                </div>
                                <div>
                                    <label class="block font-bold text-slate-700 mb-1">Type de réponse attendue *</label>
                                    <select id="new-crit-type" onchange="CCMVR.App.onNewCritTypeChange(this.value)" class="input-clean font-semibold">
                                        <option value="number">Nombre (licenciés, heures, élèves, séances...)</option>
                                        <option value="boolean">Question Oui / Non (Label, agrément, charte...)</option>
                                        <option value="currency">Montant en Euros (€)</option>
                                        <option value="text">Texte libre (informatif)</option>
                                    </select>
                                </div>
                                <div id="new-crit-weight-box" class="p-3 bg-indigo-50 rounded-xl border border-indigo-200 space-y-1">
                                    <label id="new-crit-weight-label" class="block font-bold text-indigo-950">Montant attribué par unité (€) :</label>
                                    <div class="flex items-center gap-2">
                                        <input type="number" step="0.5" min="0" id="new-crit-weight" value="20" class="input-clean font-mono-code font-extrabold text-indigo-700 bg-white"/>
                                        <span class="font-bold text-indigo-800 whitespace-nowrap">€</span>
                                    </div>
                                    <p class="text-[10px] text-indigo-600">S'ajoutera automatiquement au calcul de la subvention.</p>
                                </div>
                                <div>
                                    <label class="block font-semibold text-slate-600 mb-1">Précision ou consigne (facultatif)</label>
                                    <input type="text" id="new-crit-aide" placeholder="Ex: Selon attestation fédérale de l'année" class="input-clean"/>
                                </div>
                                <button type="submit" class="w-full py-2.5 btn-accent text-xs font-bold flex items-center justify-center gap-1.5">
                                    <i data-lucide="plus" class="w-4 h-4"></i> Ajouter ce critère au barème
                                </button>
                            </form>
                        </div>

                        <!-- Simulateur de test en direct pour l'agent -->
                        <div class="bg-slate-900 text-white rounded-2xl p-5 shadow-xl border border-slate-800 space-y-3">
                            <div class="flex items-center justify-between">
                                <span class="text-xs font-extrabold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                                    <i data-lucide="sparkles" class="w-4 h-4"></i> Simulateur de Test en Direct
                                </span>
                                <span class="text-[10px] text-slate-400">Vérifiez votre barème</span>
                            </div>
                            <p class="text-[11px] text-slate-400">Modifiez les valeurs d'exemple ci-dessous pour tester instantanément le montant que l'application proposera :</p>
                            <div class="space-y-1">
                                ${simFieldsHtml || '<div class="text-xs text-slate-500">Ajoutez un critère pour tester</div>'}
                            </div>
                            <div class="pt-3 flex items-center justify-between border-t border-slate-800">
                                <span class="text-xs font-bold text-slate-300">Subvention calculée :</span>
                                <span id="bareme-sim-total" class="text-xl font-black font-mono-code text-emerald-400">— €</span>
                            </div>
                        </div>
                    </div>

                    <!-- Colonne Droite (2/3) : Tableau Visuel du Barème en Euros (Zéro Code) -->
                    <div class="lg:col-span-2 space-y-6">
                        <div class="card-minimal card-accent-blue p-6 space-y-5">
                            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                                <div>
                                    <h2 class="text-base font-extrabold text-slate-900 flex items-center gap-2">
                                        <i data-lucide="sliders" class="w-5 h-5 text-blue-600"></i>
                                        2. Réglage Visuel du Calcul Automatique (${criteres.length} critères)
                                    </h2>
                                    <p class="text-xs text-slate-500 mt-0.5">Changez simplement les montants en Euros dans les cases ci-dessous : l'application additionne tout automatiquement.</p>
                                </div>
                                <button onclick="CCMVR.App.handleSavePoleFormula('${poleCode}')" class="px-5 py-2.5 btn-accent text-xs font-extrabold flex items-center gap-2 shrink-0">
                                    <i data-lucide="save" class="w-4 h-4"></i> Enregistrer ce Barème
                                </button>
                            </div>

                            <!-- Forfait de base fixe du pôle -->
                            <div class="p-4 bg-gradient-to-r from-slate-50 to-indigo-50/50 border border-indigo-200/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                    <div class="text-xs font-extrabold text-slate-900">Dotation Socle Fixe (Montant de base garanti avant critères)</div>
                                    <div class="text-[11px] text-slate-500">Mettez 0 € si le calcul dépend uniquement des critères d'activité ci-dessous.</div>
                                </div>
                                <div class="flex items-center gap-2 shrink-0">
                                    <span class="text-xs font-bold text-slate-700">Socle fixe :</span>
                                    <input type="number" step="50" min="0" id="bareme-forfait-socle" value="${forfaitSocle}"
                                        oninput="CCMVR.App.recalcVisualBareme('${poleCode}')"
                                        class="w-28 px-3 py-1.5 text-right font-mono-code text-xs font-extrabold text-slate-900 bg-white border border-slate-300 rounded-lg"/>
                                    <span class="text-xs font-extrabold text-slate-700">€</span>
                                </div>
                            </div>

                            <!-- Liste interactive des critères avec leur tarif en € -->
                            <div class="space-y-3">
                                ${baremeRowsHtml || '<div class="text-xs text-slate-400 py-6 text-center">Aucun critère configuré pour ce pôle. Utilisez le formulaire à gauche pour en ajouter.</div>'}
                            </div>

                            <!-- Résumé Visuel Clair en Français (sans code) -->
                            <div class="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                                <div class="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                                    <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
                                    Règle de calcul active (traduite automatiquement en français pour la Commission)
                                </div>
                                <div id="bareme-human-summary" class="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-emerald-950"></div>
                                <input type="hidden" id="pole-formula-expr" value="${formulaObj.expression}"/>
                                <input type="hidden" id="pole-formula-desc" value="${formulaObj.description}"/>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        this.recalcVisualBareme(poleCode);
    },

    onNewCritTypeChange(typeVal) {
        const box = document.getElementById('new-crit-weight-box');
        const lbl = document.getElementById('new-crit-weight-label');
        const inp = document.getElementById('new-crit-weight');
        if (!box || !lbl || !inp) return;
        if (typeVal === 'text') {
            box.classList.add('hidden');
            inp.value = 0;
        } else {
            box.classList.remove('hidden');
            if (typeVal === 'boolean') {
                lbl.textContent = 'Bonus forfaitaire attribué si l\'association coche OUI (€) :';
                inp.value = 500;
            } else {
                lbl.textContent = 'Montant attribué par unité saisie (€ / unité) :';
                inp.value = 20;
            }
        }
    },

    recalcVisualBareme(poleCode) {
        const fin = window.CCMVR.FinanceEngine;
        const socle = parseFloat(document.getElementById('bareme-forfait-socle')?.value) || 0;
        const inputs = Array.from(document.querySelectorAll('[data-bareme-var]'));

        const exprParts = [];
        const descParts = [];
        const badgeHtmlParts = [];
        const weights = {};

        if (socle > 0) {
            exprParts.push(`${socle}`);
            descParts.push(`Socle fixe de ${socle} €`);
            badgeHtmlParts.push(`<span class="px-2.5 py-1 bg-white rounded-lg border border-emerald-300 shadow-2xs">Socle fixe : <strong>${fin.formatCurrency(socle)}</strong></span>`);
        }

        inputs.forEach(inp => {
            const varName = inp.getAttribute('data-bareme-var');
            const varType = inp.getAttribute('data-bareme-type');
            const label = inp.getAttribute('data-bareme-label');
            const val = parseFloat(inp.value) || 0;
            weights[varName] = val;

            if (val > 0) {
                if (varType === 'boolean') {
                    exprParts.push(`(${varName} ? ${val} : 0)`);
                    descParts.push(`+${val} € si ${label}`);
                    badgeHtmlParts.push(`<span class="px-2.5 py-1 bg-white rounded-lg border border-emerald-300 shadow-2xs"><strong>+${val} €</strong> si <em>${label}</em> = OUI</span>`);
                } else {
                    exprParts.push(`(${varName} * ${val})`);
                    descParts.push(`${val} € × ${label}`);
                    badgeHtmlParts.push(`<span class="px-2.5 py-1 bg-white rounded-lg border border-emerald-300 shadow-2xs"><strong>${val} €</strong> × <em>${label}</em></span>`);
                }
            }
        });

        const finalExpr = exprParts.length > 0 ? exprParts.join(' + ') : '0';
        const finalDesc = descParts.length > 0 ? descParts.join(' + ') : 'Barème personnalisé du pôle';

        const exprEl = document.getElementById('pole-formula-expr');
        const descEl = document.getElementById('pole-formula-desc');
        const summaryEl = document.getElementById('bareme-human-summary');
        if (exprEl) exprEl.value = finalExpr;
        if (descEl) descEl.value = finalDesc;
        if (summaryEl) {
            summaryEl.innerHTML = badgeHtmlParts.length > 0
                ? badgeHtmlParts.join('<span class="text-emerald-600 font-black px-1">+</span>')
                : '<span class="text-slate-500">Tous les coefficients sont à 0 €</span>';
        }

        // Calcul du simulateur de test en direct
        const simVars = {};
        document.querySelectorAll('[data-sim-var]').forEach(el => {
            const vName = el.getAttribute('data-sim-var');
            simVars[vName] = parseFloat(el.value) || 0;
        });
        const simResult = fin.evaluatePoleFormula(finalExpr, simVars);
        const simTotalEl = document.getElementById('bareme-sim-total');
        if (simTotalEl) simTotalEl.textContent = fin.formatCurrency(simResult);

        return { finalExpr, finalDesc, socle, weights };
    },

    async handleAddCritere(e, poleId, poleCode) {
        e.preventDefault();
        const libelle = document.getElementById('new-crit-libelle').value.trim();
        // Génération automatique du nom de variable sans que l'agent ait à le saisir
        const autoVar = libelle
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 35) || ('critere_' + Date.now());
        const typeDonnee = document.getElementById('new-crit-type').value;
        const weightVal = parseFloat(document.getElementById('new-crit-weight')?.value) || 0;
        const aide = document.getElementById('new-crit-aide').value.trim();

        try {
            await window.CCMVR.Store.addCritereMetier({
                pole_id: poleId,
                annee_millesime: window.CCMVR.Store.activeMillesime,
                libelle,
                code_variable: autoVar,
                type_donnee: typeDonnee,
                aide_saisie: aide,
                est_obligatoire: true,
                ordre_affichage: window.CCMVR.Store.state.criteres_metiers.length + 1
            });

            // Sauvegarde immédiate du poids en € associé à ce nouveau critère
            const currentFormula = window.CCMVR.Store.getPoleFormula(poleCode || window.CCMVR.Store.currentUser.pole_code);
            const newWeights = { ...(currentFormula.weights || {}), [autoVar]: weightVal };
            window.CCMVR.Store.savePoleFormula(
                poleCode || window.CCMVR.Store.currentUser.pole_code,
                currentFormula.expression,
                currentFormula.description,
                currentFormula.forfait_socle,
                newWeights
            );

            this.renderMainView();
            this.handleSavePoleFormula(poleCode || window.CCMVR.Store.currentUser.pole_code, true);
            this.toast(`Critère "${libelle}" ajouté avec succès au barème !`);
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    handleSavePoleFormula(poleCode, silent = false) {
        const calc = this.recalcVisualBareme(poleCode);
        window.CCMVR.Store.savePoleFormula(poleCode, calc.finalExpr, calc.finalDesc, calc.socle, calc.weights);
        if (!silent) {
            this.toast('Barème de calcul automatique enregistré avec succès !');
        }
    },


    // ==========================================================================
    // 7. GESTION DYNAMIQUE & FLEXIBLE DES CATÉGORIES / DISPOSITIFS ET VOLETS TOUS PÔLES
    // ==========================================================================

    openEditCategoryModal(categoryId = null) {
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const cat = categoryId ? store.getPoleCategory(poleCode, categoryId) : null;
        const isNew = !cat;

        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-orange-900 via-slate-900 to-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-orange-500/20 text-orange-300 flex items-center justify-center font-bold">
                        <i data-lucide="tag" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 class="font-extrabold text-white text-base">${isNew ? 'Nouveau Dispositif / Catégorie' : 'Modifier le Dispositif'}</h3>
                        <p class="text-[11px] text-orange-200">Paramétrage du programme de subvention pour le pôle ${poleCode}</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-white p-1 rounded-md transition">✕</button>
            </div>

            <form onsubmit="CCMVR.App.handleSaveCategory(event, '${cat ? cat.id : ''}')" class="p-6 space-y-4 text-xs">
                <div>
                    <label class="block font-bold text-slate-800 mb-1">Nom du dispositif / catégorie *</label>
                    <input type="text" id="cat-nom" required value="${cat ? (cat.nom || '').replace(/"/g, '&quot;') : ''}" placeholder="Ex: Fonctionnement global club, Appel à projet territorial..." class="input-clean font-bold text-xs w-full"/>
                    <p class="text-[10px] text-slate-500 mt-1">Ce libellé apparaîtra dans le menu déroulant proposé aux associations lors de leur dépôt.</p>
                </div>

                <div>
                    <label class="block font-bold text-slate-800 mb-1">Description / Objet du dispositif</label>
                    <textarea id="cat-description" rows="2" class="input-clean text-xs w-full" placeholder="Ex: Soutien au fonctionnement régulier ou projets exceptionnels...">${cat ? (cat.description || '') : ''}</textarea>
                </div>

                <div>
                    <label class="block font-bold text-slate-800 mb-1">Mode de valorisation initial</label>
                    <select id="cat-mode" class="input-clean font-semibold text-xs w-full">
                        <option value="POINTS" ${!cat || cat.mode_calcul === 'POINTS' ? 'selected' : ''}>Système à Points avec Barème (pondération chiffrée)</option>
                        <option value="EUROS" ${cat && cat.mode_calcul === 'EUROS' ? 'selected' : ''}>Forfait direct en Euros (€) ou Pourcentage</option>
                        <option value="SANS_CALCUL" ${cat && cat.mode_calcul === 'SANS_CALCUL' ? 'selected' : ''}>Sans barème automatique (Montant libre / Arbitrage Commission)</option>
                    </select>
                </div>

                <div class="p-4 bg-slate-50 border-t border-slate-200 -mx-6 -mb-6 flex items-center justify-between gap-2">
                    ${!isNew ? `
                        <button type="button" onclick="CCMVR.App.handleDeleteCategory('${cat.id}')" class="px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl font-bold transition flex items-center gap-1.5">
                            <i data-lucide="trash-2" class="w-4 h-4"></i> Supprimer ce dispositif
                        </button>
                    ` : '<div></div>'}
                    <div class="flex items-center gap-2">
                        <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700 hover:bg-slate-100 transition">Annuler</button>
                        <button type="submit" class="px-5 py-2 btn-accent font-bold shadow-md flex items-center gap-1.5">
                            <i data-lucide="check" class="w-4 h-4"></i> Enregistrer
                        </button>
                    </div>
                </div>
            </form>
        `;

        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    async handleSaveCategory(e, categoryId = null) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const nom = document.getElementById('cat-nom')?.value?.trim();
        const description = document.getElementById('cat-description')?.value?.trim();
        const modeCalcul = document.getElementById('cat-mode')?.value || 'POINTS';

        if (!nom) return;

        let cat = categoryId ? store.getPoleCategory(poleCode, categoryId) : null;
        if (cat) {
            cat.nom = nom;
            cat.description = description;
            cat.mode_calcul = modeCalcul;
        } else {
            const catId = 'cat_' + Date.now();
            cat = {
                id: catId,
                nom: nom,
                description: description,
                mode_calcul: modeCalcul,
                valeur_point: 5.25,
                forfait_socle: 0,
                volets: [
                    {
                        id: 'volet_1',
                        numero: 1,
                        titre: '1. VOLET GÉNÉRAL',
                        description: 'Critères d’appréciation du dispositif',
                        justificatif_requis: false,
                        criteres: []
                    }
                ]
            };
        }

        try {
            await store.savePoleCategory(poleCode, cat);
            this.currentPoleCategory = cat.id;
            this.closeModal();
            this.toast(`Dispositif « ${nom} » enregistré avec succès !`, 'success');
            this.renderPoleCriteresConfig();
        } catch (err) {
            this.toast('Erreur sauvegarde dispositif : ' + (err.message || err), 'error');
        }
    },

    async handleDeleteCategory(categoryId) {
        if (!categoryId) return;
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const cat = store.getPoleCategory(poleCode, categoryId);
        if (!cat) return;

        if (!confirm(`Confirmez-vous la suppression définitive du dispositif « ${cat.nom} » et de tous ses volets ?`)) return;

        try {
            await store.deletePoleCategory(poleCode, categoryId);
            this.currentPoleCategory = null;
            this.closeModal();
            this.toast(`Dispositif « ${cat.nom} » supprimé.`, 'info');
            this.renderPoleCriteresConfig();
        } catch (err) {
            this.toast('Erreur suppression dispositif : ' + (err.message || err), 'error');
        }
    },

    selectPoleCategory(categoryId) {
        this.currentPoleCategory = categoryId;
        this.renderPoleCriteresConfig();
    },

    async handleSaveSportPointValue() {
        const input = document.getElementById('pole-sport-point-valeur');
        if (!input) return;
        const val = parseFloat(input.value) || 5.25;
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (category) {
            category.valeur_point = val;
            try {
                await store.savePoleCategory(poleCode, category);
                this.toast(`Valeur du point mise à jour à ${val.toFixed(2)} € pour « ${category.nom} » !`, 'success');
            } catch (err) {
                this.toast('Erreur sauvegarde valeur point : ' + (err.message || err), 'error');
            }
        }
        this.renderPoleCriteresConfig();
    },

    async handleToggleSportMode(mode) {
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (category) {
            category.mode_calcul = mode;
            try {
                await store.savePoleCategory(poleCode, category);
                this.toast(`Mode de valorisation basculé en : ${mode === 'POINTS' ? 'Système à Points' : (mode === 'EUROS' ? 'Forfait Direct (€)' : 'Sans barème automatique')}`, 'info');
            } catch (err) {
                this.toast('Erreur sauvegarde mode : ' + (err.message || err), 'error');
            }
        }
        this.renderPoleCriteresConfig();
    },

    async handleResetSportGrid() {
        if (!confirm('Réinitialiser la catégorie Sport aux paramètres officiels par défaut (7 volets, point à 5,25 €) ?')) return;
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const defGrid = window.CCMVR.CONFIG.GRILLES_POLES?.SPORT?.categories?.[0];
        if (defGrid) {
            try {
                await store.savePoleCategory(poleCode, JSON.parse(JSON.stringify(defGrid)));
            } catch (err) {
                this.toast('Erreur réinitialisation : ' + (err.message || err), 'error');
                return;
            }
        }
        this.toast('Dispositif réinitialisé aux normes officielles CCMVR.', 'info');
        this.renderPoleCriteresConfig();
    },

    openEditCritereModal(voletId, critereCode = null) {
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (!category) return;
        const volet = (category.volets || []).find(v => v.id === voletId) || (category.volets && category.volets[0]);
        if (!volet) return;

        const crit = critereCode ? (volet.criteres || []).find(c => c.code === critereCode) : null;
        const isNew = !crit;

        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-orange-900 via-slate-900 to-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-orange-500/20 text-orange-300 flex items-center justify-center font-bold">
                        <i data-lucide="${isNew ? 'plus-circle' : 'edit-3'}" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 class="font-extrabold text-white text-base">${isNew ? 'Ajouter un Critère' : 'Modifier le Critère'}</h3>
                        <p class="text-[11px] text-orange-200">${category.nom} • ${volet.titre}</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-white p-1 rounded-md transition">✕</button>
            </div>

            <form onsubmit="CCMVR.App.handleSaveCritere(event, '${volet.id}', '${crit ? crit.code : ''}')" class="p-6 space-y-4 text-xs">
                <div>
                    <label class="block font-bold text-slate-800 mb-1">Intitulé du critère *</label>
                    <input type="text" id="crit-libelle" required value="${crit ? (crit.libelle || '').replace(/"/g, '&quot;') : ''}" placeholder="Ex: Licenciés jeunes, Brevet d'État, Stage..." class="input-clean font-bold text-xs w-full"/>
                </div>

                <div>
                    <label class="block font-bold text-slate-800 mb-1">Aide à la saisie (pour l'association)</label>
                    <input type="text" id="crit-aide" value="${crit ? (crit.aide || '').replace(/"/g, '&quot;') : ''}" placeholder="Ex: 6 points / licencié compétition né entre 2008 et 2018" class="input-clean text-xs w-full"/>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label class="block font-bold text-slate-800 mb-1">Format de saisie de l'association *</label>
                        <select id="crit-type" onchange="CCMVR.App.onCritereTypeChange()" class="input-clean font-semibold text-xs w-full">
                            <option value="number" ${!crit || crit.type === 'number' ? 'selected' : ''}>Nombre / Quantité</option>
                            <option value="boolean" ${crit && crit.type === 'boolean' ? 'selected' : ''}>Case Oui / Non</option>
                            <option value="currency" ${crit && crit.type === 'currency' ? 'selected' : ''}>Montant en € (ex: Dépense TTC)</option>
                            <option value="text" ${crit && crit.type === 'text' ? 'selected' : ''}>Texte libre (qualitatif)</option>
                        </select>
                    </div>

                    <div>
                        <label class="block font-bold text-slate-800 mb-1">Mode de valorisation financière *</label>
                        <select id="crit-mode-val" onchange="CCMVR.App.onCritereModeValChange()" class="input-clean font-semibold text-xs w-full">
                            <option value="POINTS" ${!crit || crit.mode_val === 'POINTS' || !crit.mode_val ? 'selected' : ''}>Attribution de Points (selon valeur du pt)</option>
                            <option value="POURCENTAGE_DIRECT" ${crit && crit.mode_val === 'POURCENTAGE_DIRECT' ? 'selected' : ''}>Pourcentage direct sur le montant (€)</option>
                            <option value="EUROS_DIRECT" ${crit && crit.mode_val === 'EUROS_DIRECT' ? 'selected' : ''}>Forfait direct en Euros (€)</option>
                        </select>
                    </div>
                </div>

                <div id="crit-box-points" class="p-3.5 bg-orange-50/70 border border-orange-200 rounded-xl space-y-2">
                    <label class="block font-extrabold text-orange-950">Nombre de points attribués par unité :</label>
                    <div class="flex items-center gap-2">
                        <input type="number" id="crit-points" step="0.5" min="0" value="${crit && crit.points !== undefined ? crit.points : 10}" class="input-clean font-mono-code text-sm font-extrabold text-orange-700 w-28 bg-white"/>
                        <span class="text-xs font-bold text-orange-900">point(s) par unité</span>
                    </div>
                </div>

                <div id="crit-box-pourcentage" class="hidden p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
                    <div class="grid grid-cols-2 gap-3">
                        <div>
                            <label class="block font-extrabold text-indigo-950 mb-1">Taux pris en charge (%) :</label>
                            <input type="number" id="crit-taux" min="1" max="100" value="${crit && crit.taux ? Math.round(crit.taux * 100) : 25}" class="input-clean font-mono-code text-sm font-extrabold text-indigo-700 w-full bg-white"/>
                        </div>
                        <div>
                            <label class="block font-extrabold text-indigo-950 mb-1">Plafond max (€) :</label>
                            <input type="number" id="crit-plafond-montant" min="0" placeholder="Optionnel" value="${crit && crit.plafond_montant ? crit.plafond_montant : ''}" class="input-clean font-mono-code text-sm font-bold text-indigo-700 w-full bg-white"/>
                        </div>
                    </div>
                </div>

                <div id="crit-box-euros" class="hidden p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                    <label class="block font-extrabold text-emerald-950">Montant forfaitaire fixe (€) :</label>
                    <input type="number" id="crit-montant-fixe" min="0" placeholder="Ex: 500" value="${crit && crit.montant_fixe ? crit.montant_fixe : ''}" class="input-clean font-mono-code text-sm font-extrabold text-emerald-700 w-36 bg-white"/>
                </div>

                <div class="grid grid-cols-3 gap-3 pt-1">
                    <div>
                        <label class="block font-semibold text-slate-700 mb-1">Plafond d'unités</label>
                        <input type="number" id="crit-plafond" min="0" placeholder="Ex: 25" value="${crit && crit.plafond ? crit.plafond : ''}" class="input-clean text-xs w-full"/>
                    </div>
                    <div>
                        <label class="block font-semibold text-slate-700 mb-1">Plancher minimum</label>
                        <input type="number" id="crit-plancher" min="0" placeholder="Ex: 2" value="${crit && crit.plancher ? crit.plancher : ''}" class="input-clean text-xs w-full"/>
                    </div>
                    <div>
                        <label class="block font-semibold text-slate-700 mb-1">Unité affichée</label>
                        <input type="text" id="crit-unite" placeholder="Ex: licencié(s), heure(s)..." value="${crit && crit.unite ? crit.unite : ''}" class="input-clean text-xs w-full"/>
                    </div>
                </div>

                <div class="p-4 bg-slate-50 border-t border-slate-200 -mx-6 -mb-6 flex items-center justify-between gap-2">
                    ${!isNew ? `
                        <button type="button" onclick="CCMVR.App.handleDeleteCritere('${volet.id}', '${crit.code}')" class="px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl font-bold transition flex items-center gap-1.5">
                            <i data-lucide="trash-2" class="w-4 h-4"></i> Supprimer
                        </button>
                    ` : '<div></div>'}
                    <div class="flex items-center gap-2">
                        <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700 hover:bg-slate-100 transition">Annuler</button>
                        <button type="submit" class="px-5 py-2 btn-accent font-bold shadow-md flex items-center gap-1.5">
                            <i data-lucide="check" class="w-4 h-4"></i> Enregistrer
                        </button>
                    </div>
                </div>
            </form>
        `;

        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
        this.onCritereModeValChange();
    },

    onCritereModeValChange() {
        const mode = document.getElementById('crit-mode-val')?.value;
        const boxPts = document.getElementById('crit-box-points');
        const boxPct = document.getElementById('crit-box-pourcentage');
        const boxEur = document.getElementById('crit-box-euros');

        if (boxPts) boxPts.classList.toggle('hidden', mode !== 'POINTS');
        if (boxPct) boxPct.classList.toggle('hidden', mode !== 'POURCENTAGE_DIRECT');
        if (boxEur) boxEur.classList.toggle('hidden', mode !== 'EUROS_DIRECT');
    },

    onCritereTypeChange() {
        const type = document.getElementById('crit-type')?.value;
        const modeSelect = document.getElementById('crit-mode-val');
        if (type === 'currency' && modeSelect) {
            modeSelect.value = 'POURCENTAGE_DIRECT';
            this.onCritereModeValChange();
        }
    },

    async handleSaveCritere(e, voletId, critereCode) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (!category) return;
        const volet = (category.volets || []).find(v => v.id === voletId);
        if (!volet) return;

        const libelle = document.getElementById('crit-libelle')?.value?.trim();
        const aide = document.getElementById('crit-aide')?.value?.trim();
        const type = document.getElementById('crit-type')?.value || 'number';
        const mode_val = document.getElementById('crit-mode-val')?.value || 'POINTS';

        const points = parseFloat(document.getElementById('crit-points')?.value) || 0;
        const taux = (parseFloat(document.getElementById('crit-taux')?.value) || 25) / 100;
        const plafond_montant = parseFloat(document.getElementById('crit-plafond-montant')?.value) || null;
        const montant_fixe = parseFloat(document.getElementById('crit-montant-fixe')?.value) || null;

        const plafond = parseFloat(document.getElementById('crit-plafond')?.value) || null;
        const plancher = parseFloat(document.getElementById('crit-plancher')?.value) || null;
        const unite = document.getElementById('crit-unite')?.value?.trim() || '';

        const code = critereCode || ('crit_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 4));

        volet.criteres = volet.criteres || [];
        const existingIdx = volet.criteres.findIndex(c => c.code === code);

        const newCrit = {
            code,
            libelle,
            aide,
            type,
            mode_val,
            points: mode_val === 'POINTS' ? points : undefined,
            taux: mode_val === 'POURCENTAGE_DIRECT' ? taux : undefined,
            plafond_montant: mode_val === 'POURCENTAGE_DIRECT' ? plafond_montant : undefined,
            montant_fixe: mode_val === 'EUROS_DIRECT' ? montant_fixe : undefined,
            plafond: plafond !== null ? plafond : undefined,
            plancher: plancher !== null ? plancher : undefined,
            unite: unite || undefined
        };

        if (existingIdx >= 0) {
            volet.criteres[existingIdx] = { ...volet.criteres[existingIdx], ...newCrit };
        } else {
            volet.criteres.push(newCrit);
        }

        try {
            await store.savePoleCategory(poleCode, category);
            this.closeModal();
            this.toast(`Critère « ${libelle} » sauvegardé avec succès !`, 'success');
            this.renderPoleCriteresConfig();
        } catch (err) {
            this.toast('Erreur sauvegarde critère : ' + (err.message || err), 'error');
        }
    },

    async handleDeleteCritere(arg1, arg2) {
        if (arg2) {
            const voletId = arg1;
            const critereCode = arg2;
            const store = window.CCMVR.Store;
            const poleCode = store.currentUser?.pole_code || 'SPORT';
            const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
            if (!category) return;
            const volet = (category.volets || []).find(v => v.id === voletId);
            if (!volet) return;

            const crit = (volet.criteres || []).find(c => c.code === critereCode);
            const name = crit ? crit.libelle : critereCode;

            if (!confirm(`Confirmez-vous la suppression du critère « ${name} » ?`)) return;

            volet.criteres = (volet.criteres || []).filter(c => c.code !== critereCode);
            try {
                await store.savePoleCategory(poleCode, category);
                this.closeModal();
                this.toast(`Critère supprimé du dispositif.`, 'info');
                this.renderPoleCriteresConfig();
            } catch (err) {
                this.toast('Erreur suppression critère : ' + (err.message || err), 'error');
            }
        } else {
            const critId = arg1;
            try {
                await window.CCMVR.Store.deleteCritereMetier(critId);
                this.renderMainView();
                this.toast('Critère supprimé du barème.');
            } catch (err) {
                this.toast('Erreur suppression : ' + err.message, 'error');
            }
        }
    },

    openEditVoletModal(voletId = null) {
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (!category) return;
        const volet = voletId ? (category.volets || []).find(v => v.id === voletId) : null;
        const isNew = !volet;
        const nextNum = (category.volets || []).length + 1;

        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-orange-900 via-slate-900 to-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-orange-500/20 text-orange-300 flex items-center justify-center font-bold">
                        <i data-lucide="layers" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 class="font-extrabold text-white text-base">${isNew ? 'Créer un nouveau Volet' : 'Modifier le Volet ' + volet.numero}</h3>
                        <p class="text-[11px] text-orange-200">${category.nom} • Organisation des critères</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-white p-1 rounded-md transition">✕</button>
            </div>

            <form onsubmit="CCMVR.App.handleSaveVolet(event, '${volet ? volet.id : ''}')" class="p-6 space-y-4 text-xs">
                <div>
                    <label class="block font-bold text-slate-800 mb-1">Titre du volet *</label>
                    <input type="text" id="volet-titre" required value="${volet ? (volet.titre || '').replace(/"/g, '&quot;') : (nextNum + '. NOUVEAU VOLET')}" placeholder="Ex: ${nextNum}. ANIMATION LOCALE" class="input-clean font-bold text-xs w-full"/>
                </div>

                <div>
                    <label class="block font-bold text-slate-800 mb-1">Description / Objectif</label>
                    <textarea id="volet-description" rows="2" class="input-clean text-xs w-full" placeholder="Consignes générales pour ce volet">${volet ? (volet.description || '') : ''}</textarea>
                </div>

                <div class="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                    <label class="flex items-center gap-2 cursor-pointer font-bold text-amber-950">
                        <input type="checkbox" id="volet-justif-requis" ${volet && volet.justificatif_requis ? 'checked' : ''} onchange="document.getElementById('volet-justif-box').classList.toggle('hidden', !this.checked)" class="rounded text-orange-600 focus:ring-orange-500"/>
                        <span>Exiger un justificatif obligatoire pour ce volet</span>
                    </label>
                    <div id="volet-justif-box" class="${volet && volet.justificatif_requis ? '' : 'hidden'} pt-2">
                        <label class="block text-[11px] font-bold text-amber-900 mb-1">Nom / Nature du justificatif attendu :</label>
                        <input type="text" id="volet-justif-label" value="${volet ? (volet.justificatif_label || '') : 'Attestation ou facture justificative'}" placeholder="Ex: Facture certifiée ou attestation fédérale" class="input-clean text-xs w-full"/>
                    </div>
                </div>

                <div class="p-4 bg-slate-50 border-t border-slate-200 -mx-6 -mb-6 flex items-center justify-between gap-2">
                    ${!isNew && (category.volets || []).length > 1 ? `
                        <button type="button" onclick="CCMVR.App.handleDeleteVolet('${volet.id}')" class="px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl font-bold transition flex items-center gap-1.5">
                            <i data-lucide="trash-2" class="w-4 h-4"></i> Supprimer ce volet
                        </button>
                    ` : '<div></div>'}
                    <div class="flex items-center gap-2">
                        <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-700 hover:bg-slate-100 transition">Annuler</button>
                        <button type="submit" class="px-5 py-2 btn-accent font-bold shadow-md flex items-center gap-1.5">
                            <i data-lucide="check" class="w-4 h-4"></i> Enregistrer
                        </button>
                    </div>
                </div>
            </form>
        `;

        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    async handleSaveVolet(e, voletId) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (!category) return;
        category.volets = category.volets || [];

        const titre = document.getElementById('volet-titre')?.value?.trim();
        const description = document.getElementById('volet-description')?.value?.trim();
        const justifRequis = document.getElementById('volet-justif-requis')?.checked === true;
        const justifLabel = document.getElementById('volet-justif-label')?.value?.trim() || 'Justificatif requis';

        if (voletId) {
            const v = category.volets.find(x => x.id === voletId);
            if (v) {
                v.titre = titre;
                v.description = description;
                v.justificatif_requis = justifRequis;
                v.justificatif_label = justifLabel;
            }
        } else {
            const newId = 'volet_' + (category.volets.length + 1);
            category.volets.push({
                id: newId,
                numero: category.volets.length + 1,
                titre: titre,
                description: description,
                justificatif_requis: justifRequis,
                justificatif_label: justifLabel,
                criteres: []
            });
        }

        store.savePoleCategory(poleCode, category);
        this.closeModal();
        this.toast(`Volet « ${titre} » enregistré avec succès !`, 'success');
        this.renderPoleCriteresConfig();
    },

    async handleDeleteVolet(voletId) {
        const store = window.CCMVR.Store;
        const poleCode = store.currentUser?.pole_code || 'SPORT';
        const category = store.getPoleCategory(poleCode, this.currentPoleCategory);
        if (!category) return;
        const volet = (category.volets || []).find(v => v.id === voletId);
        if (!volet) return;

        if (!confirm(`Confirmez-vous la suppression complète du volet « ${volet.titre} » et de tous ses critères ?`)) return;

        category.volets = (category.volets || []).filter(v => v.id !== voletId);
        category.volets.forEach((v, idx) => {
            v.numero = idx + 1;
        });

        try {
            await store.savePoleCategory(poleCode, category);
            this.closeModal();
            this.toast(`Volet supprimé.`, 'info');
            this.renderPoleCriteresConfig();
        } catch (err) {
            this.toast('Erreur suppression volet : ' + (err.message || err), 'error');
        }
    },
};

// Export ES6 si utilisé via bundler/modules natifs
if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.PoleConfig;
}
