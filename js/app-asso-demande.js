// ==============================================================================
// MODULE CCMVR: ASSO DEMANDE (DÉPÔT DE SUBVENTION, BUDGET & BROUILLONS)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.AssoDemande = {
    _demandeHubSelected: false,

    openStandardDemandeFromHub(mode = 'STANDARD') {
        this._demandeHubSelected = true;
        const container = document.getElementById('app-main');
        if (!container) return;
        this.renderAssoDemandeForm(container);
        if (mode === 'NATURE' && typeof this.selectNatureDemande === 'function') {
            this.selectNatureDemande('NATURE');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    returnToDemandeHub() {
        if (this._demandeDirty && !window.confirm('Votre demande en cours contient des saisies non enregistrées. Revenir au choix du type de demande ?')) {
            return;
        }
        this._demandeDirty = false;
        this._demandeHubSelected = false;
        this.currentDraftDossierId = null;
        const container = document.getElementById('app-main');
        if (container) this.renderAssoDemandeForm(container);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    // Formulaire de Dépôt de Demande de Subvention (Zéro Document + Budget Adaptatif Dynamique <23k€ vs ≥23k€ vs ≥50k€),

    renderAssoDemandeForm(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml || ((s) => String(s ?? ''));
        this._demandeDirty = false;
        const s = store.state.structures.find(x => x.id === store.activeStructureId) || store.state.structures[0];
        if (!s || !s.nom_officiel) {
            this.switchTab('asso_profil');
            return;
        }
        const metierPoles = store.state.poles.filter(p => ['SPORT', 'ENFANCE', 'CULTURE', 'TOURISME', 'ECONOMIE', 'CDG'].includes(p.code));
        const hasValidIban = s.iban && fin.validateIBAN(s.iban).valid;
        const draft = this.pendingGrantDraft || null;
        if (this.pendingGrantDraft) {
            this.pendingGrantDraft = null;
            this._demandeHubSelected = true;
        }

        if (!draft && !this._demandeHubSelected) {
            container.innerHTML = `
                <div class="space-y-6">
                    <div class="p-6 rounded-2xl bg-gradient-to-r from-blue-950 via-indigo-950 to-slate-900 text-white shadow-lg">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-500/30 text-blue-200 border border-blue-400/30">
                            Guichet Unique CCMVR • Exercice ${store.activeMillesime}
                        </span>
                        <h1 class="text-xl font-extrabold text-white mt-2">Quel type de demande souhaitez-vous déposer ?</h1>
                        <p class="text-xs text-blue-200 mt-1">
                            Sélectionnez votre secteur ou votre besoin pour accéder directement au formulaire adapté à <strong>${esc(s.nom_officiel)}</strong>.
                        </p>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <button type="button" onclick="CCMVR.App.switchTab('asso_sport_2027')" class="text-left p-5 rounded-2xl bg-white border-2 border-orange-200 hover:border-orange-500 hover:shadow-md transition flex flex-col justify-between gap-3 group">
                            <div class="space-y-2">
                                <div class="flex items-center justify-between">
                                    <span class="px-2.5 py-1 rounded-lg bg-orange-100 text-orange-900 text-[11px] font-extrabold">🏅 Secteur Sport</span>
                                    <span class="text-xs font-extrabold text-orange-600 group-hover:translate-x-0.5 transition">Ouvrir →</span>
                                </div>
                                <h2 class="text-base font-black text-slate-900">Club Sportif — Campagne Sport 2027</h2>
                                <p class="text-xs text-slate-600 leading-relaxed">
                                    Dossier annuel des clubs sportifs : grille officielle en 7 volets (licences, encadrement, labels, manifestations, mixité), budget et pièces club.
                                </p>
                            </div>
                            <span class="text-[11px] font-bold text-orange-800">Module dédié Sport 2027</span>
                        </button>

                        <button type="button" onclick="CCMVR.App.switchTab('asso_enfance_2027')" class="text-left p-5 rounded-2xl bg-white border-2 border-indigo-200 hover:border-indigo-500 hover:shadow-md transition flex flex-col justify-between gap-3 group">
                            <div class="space-y-2">
                                <div class="flex items-center justify-between">
                                    <span class="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-900 text-[11px] font-extrabold">👶 Enfance &amp; Solidarités</span>
                                    <span class="text-xs font-extrabold text-indigo-600 group-hover:translate-x-0.5 transition">Ouvrir →</span>
                                </div>
                                <h2 class="text-base font-black text-slate-900">Enfance, Jeunesse &amp; Solidarités — Campagne 2027</h2>
                                <p class="text-xs text-slate-600 leading-relaxed">
                                    Dossier analytique multi-services par SIREN (crèches, ALSH, périscolaire, ados, RPE, solidarités) avec historique 2024–2025 pré-rempli.
                                </p>
                            </div>
                            <span class="text-[11px] font-bold text-indigo-800">Module analytique Enfance 2027</span>
                        </button>

                        <button type="button" onclick="CCMVR.App.openStandardDemandeFromHub('NATURE')" class="text-left p-5 rounded-2xl bg-white border-2 border-emerald-200 hover:border-emerald-500 hover:shadow-md transition flex flex-col justify-between gap-3 group">
                            <div class="space-y-2">
                                <div class="flex items-center justify-between">
                                    <span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 text-[11px] font-extrabold">🚐 Aides en Nature</span>
                                    <span class="text-xs font-extrabold text-emerald-700 group-hover:translate-x-0.5 transition">Ouvrir →</span>
                                </div>
                                <h2 class="text-base font-black text-slate-900">Concours en Nature Exclusif</h2>
                                <p class="text-xs text-slate-600 leading-relaxed">
                                    Prêt de minibus 9 places, mise à disposition de gymnase/salle, matériel événementiel ou personnel régie (dispense de saisie budgétaire).
                                </p>
                            </div>
                            <span class="text-[11px] font-bold text-emerald-800">0 € monétaire • Valorisation CCMVR</span>
                        </button>

                        <button type="button" onclick="CCMVR.App.openStandardDemandeFromHub('STANDARD')" class="text-left p-5 rounded-2xl bg-white border-2 border-blue-200 hover:border-blue-600 hover:shadow-md transition flex flex-col justify-between gap-3 group">
                            <div class="space-y-2">
                                <div class="flex items-center justify-between">
                                    <span class="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 text-[11px] font-extrabold">📂 Autres Demandes</span>
                                    <span class="text-xs font-extrabold text-blue-700 group-hover:translate-x-0.5 transition">Ouvrir →</span>
                                </div>
                                <h2 class="text-base font-black text-slate-900">Autres Demandes &amp; Subventions Générales</h2>
                                <p class="text-xs text-slate-600 leading-relaxed">
                                    Culture &amp; Patrimoine, Tourisme, Développement Économique, projets ponctuels, demandes mixtes (numéraire + nature) ou Direction / CdG.
                                </p>
                            </div>
                            <span class="text-[11px] font-bold text-blue-800">Formulaire Zéro Document &amp; Budget adaptatif</span>
                        </button>
                    </div>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        const defaultMontant = draft ? draft.montantDem : '';
        const defaultIntitule = draft ? draft.intitule : '';
        const defaultMotivation = draft ? (draft.motivation || draft.description_projet || '') : '';

        container.innerHTML = `
            <div class="space-y-6">
                <!-- Bannière moderne -->
                <div class="p-5 rounded-2xl bg-gradient-to-r from-blue-950 via-indigo-950 to-slate-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-500/30 text-blue-200 border border-blue-400/30">
                            Guichet Unique Zéro Document • Exercice ${store.activeMillesime}
                        </span>
                        <h1 class="text-xl font-extrabold text-white mt-1">Déposer une Demande de Subvention — ${esc(s.nom_officiel)}</h1>
                        <p class="text-xs text-blue-200 mt-0.5">Le formulaire budgétaire se calibre automatiquement selon le cumul annuel sollicité (Simplifié sous 23 000 € • Analytique PCG dès 23 000 € • Audit CAC dès 153 000 €).</p>
                    </div>
                    <button type="button" onclick="CCMVR.App.returnToDemandeHub()" class="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-bold shrink-0 transition">
                        ← Changer de type de demande
                    </button>
                </div>

                ${hasValidIban ? `
                    <div class="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between">
                        <span>✓ <strong>IBAN de versement renseigné sur votre Fiche Tiers :</strong> <span class="font-mono-code font-bold">${s.iban}</span></span>
                        <span class="text-[11px] font-bold text-emerald-700">Enregistré</span>
                    </div>
                ` : `
                    <div class="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span>⚠️ <strong>IBAN requis pour les demandes financières :</strong> Renseignez votre IBAN dans « Mon Identité SIREN, Statuts & CER » (facultatif uniquement pour une demande 100 % en nature).</span>
                        <button type="button" onclick="CCMVR.App.switchTab('asso_profil')" class="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold shrink-0">Compléter mon IBAN</button>
                    </div>
                `}

                ${!store.hasAssoPermission('edit_dossiers') ? `
                    <div class="px-4 py-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-bold">
                        🔒 Votre compte secondaire est en lecture seule pour la saisie et la modification des dossiers de subvention.
                    </div>
                ` : (!store.hasAssoPermission('submit_dossiers') ? `
                    <div class="px-4 py-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold">
                        ℹ️ Compte secondaire : vous pouvez préparer et enregistrer des <b>brouillons</b>, mais seul le compte principal (ou un compte habilité) peut transmettre définitivement une demande.
                    </div>
                ` : '')}

                <!-- Stepper Pas-à-Pas 3 Étapes (Conforme RGAA AA) -->
                <nav class="flex items-center justify-between gap-2 p-2 bg-slate-100 rounded-2xl border border-slate-200" aria-label="Progression du dossier de demande">
                    <button type="button" id="step-indicator-1" onclick="CCMVR.App.goToDemandeStep(1)" class="flex-1 flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs shadow-sm transition" aria-current="step">
                        <span class="w-5 h-5 rounded-full bg-white/20 text-white flex items-center justify-center text-[11px] font-extrabold shrink-0">1</span>
                        <span class="truncate">1. Identité & Nature</span>
                    </button>
                    <div class="h-0.5 w-4 bg-slate-300 hidden sm:block shrink-0"></div>
                    <button type="button" id="step-indicator-2" onclick="CCMVR.App.goToDemandeStep(2)" class="flex-1 flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-white text-slate-600 font-semibold text-xs border border-slate-200 hover:bg-slate-50 transition">
                        <span class="w-5 h-5 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-[11px] font-extrabold shrink-0">2</span>
                        <span class="truncate">2. Budget Prévisionnel</span>
                    </button>
                    <div class="h-0.5 w-4 bg-slate-300 hidden sm:block shrink-0"></div>
                    <button type="button" id="step-indicator-3" onclick="CCMVR.App.goToDemandeStep(3)" class="flex-1 flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-white text-slate-600 font-semibold text-xs border border-slate-200 hover:bg-slate-50 transition">
                        <span class="w-5 h-5 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-[11px] font-extrabold shrink-0">3</span>
                        <span class="truncate">3. CER & Dépôt</span>
                    </button>
                </nav>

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

                <form onsubmit="CCMVR.App.handleSubmitGrantApplication(event)" novalidate class="space-y-6">
                    <!-- ======================================================== -->
                    <!-- ÉTAPE 1 : IDENTITÉ, NATURE & PÉRIMÈTRE DE LA DEMANDE    -->
                    <!-- ======================================================== -->
                    <div id="demande-step-1" class="space-y-6">
                        <div class="card-minimal card-accent-blue p-6 space-y-4">
                            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <h2 class="text-sm font-extrabold uppercase tracking-wider text-blue-900">1. Périmètre de la Demande & Calibrage Automatique du Dossier</h2>
                                <span class="text-[11px] text-slate-500 font-medium">Les champs doivent être renseignés sans pré-remplissage.</span>
                            </div>

                            <!-- 1A. Choix de la Nature de la sollicitation (Monétaire, Nature, Mixte) -->
                            <div class="space-y-2 pt-1 border-b border-slate-100 pb-4">
                                <label id="dem-nature-header" class="block font-bold text-slate-800 text-xs uppercase tracking-wider">
                                    Nature de la Sollicitation auprès de la CCMVR *
                                </label>
                                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <label id="card-nature-monetaire" class="p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition flex flex-col justify-between" onclick="CCMVR.App.selectNatureDemande('MONETAIRE')">
                                        <div class="flex items-center gap-2">
                                            <input type="radio" name="dem-nature" value="MONETAIRE" class="text-blue-600 focus:ring-blue-500"/>
                                            <span class="font-extrabold text-xs text-slate-900">💶 Subvention Monétaire</span>
                                        </div>
                                        <p class="text-[11px] text-slate-600 mt-2">Aide financière en numéraire versée directement par mandat administratif.</p>
                                    </label>

                                    <label id="card-nature-nature" class="p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition flex flex-col justify-between" onclick="CCMVR.App.selectNatureDemande('NATURE')">
                                        <div class="flex items-center gap-2">
                                            <input type="radio" name="dem-nature" value="NATURE" class="text-indigo-600 focus:ring-indigo-500"/>
                                            <span class="font-extrabold text-xs text-slate-900">🚐 Concours en Nature Exclusif</span>
                                        </div>
                                        <p class="text-[11px] text-slate-600 mt-2">Prêt minibus, locaux / gymnase, matériel ou personnel régie (0 € monétaire • valorisation par agent).</p>
                                    </label>

                                    <label id="card-nature-mixte" class="p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition flex flex-col justify-between" onclick="CCMVR.App.selectNatureDemande('MIXTE')">
                                        <div class="flex items-center gap-2">
                                            <input type="radio" name="dem-nature" value="MIXTE" class="text-purple-600 focus:ring-purple-500"/>
                                            <span class="font-extrabold text-xs text-slate-900">🤝 Demande Mixte (Numéraire + Nature)</span>
                                        </div>
                                        <p class="text-[11px] text-slate-600 mt-2">Subvention financière complétée par un accompagnement en nature.</p>
                                    </label>
                                </div>

                                <!-- Bloc de sélection des besoins en nature (affiché si NATURE ou MIXTE) -->
                                <div id="bloc-demande-nature" class="hidden p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3 mt-3">
                                    <div class="flex items-center justify-between">
                                        <span class="text-xs font-extrabold text-indigo-950 uppercase tracking-wide">
                                            🚐 Précisez les Besoins en Concours en Nature sollicités
                                        </span>
                                        <span class="text-[10px] font-bold text-indigo-800 bg-indigo-100 px-2 py-0.5 rounded">
                                            Valorisation officielle Art. L. 2313-1 CGCT
                                        </span>
                                    </div>
                                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                                        <label class="flex items-center gap-2 p-2.5 bg-white rounded-lg border border-indigo-100 hover:border-indigo-400 cursor-pointer transition">
                                            <input type="radio" name="nat-cat-choice" id="nat-cat-minibus" value="MINIBUS" checked class="text-indigo-600 focus:ring-indigo-500"/>
                                            <span class="font-semibold text-slate-800">🚐 Minibus 9 places</span>
                                        </label>
                                        <label class="flex items-center gap-2 p-2.5 bg-white rounded-lg border border-indigo-100 hover:border-indigo-400 cursor-pointer transition">
                                            <input type="radio" name="nat-cat-choice" id="nat-cat-locaux" value="LOCAUX" class="text-indigo-600 focus:ring-indigo-500"/>
                                            <span class="font-semibold text-slate-800">🏟️ Gymnase / Salle</span>
                                        </label>
                                        <label class="flex items-center gap-2 p-2.5 bg-white rounded-lg border border-indigo-100 hover:border-indigo-400 cursor-pointer transition">
                                            <input type="radio" name="nat-cat-choice" id="nat-cat-materiel" value="MATERIEL" class="text-indigo-600 focus:ring-indigo-500"/>
                                            <span class="font-semibold text-slate-800">📦 Matériel événementiel</span>
                                        </label>
                                        <label class="flex items-center gap-2 p-2.5 bg-white rounded-lg border border-indigo-100 hover:border-indigo-400 cursor-pointer transition">
                                            <input type="radio" name="nat-cat-choice" id="nat-cat-personnel" value="PERSONNEL" class="text-indigo-600 focus:ring-indigo-500"/>
                                            <span class="font-semibold text-slate-800">👤 Personnel Régie</span>
                                        </label>
                                    </div>
                                    <div>
                                        <label class="block font-semibold text-indigo-950 text-xs mb-1">
                                            Description des besoins (volumes prévus, kilomètres, dates, créneaux souhaités) :
                                        </label>
                                        <textarea id="dem-nature-details" rows="2" placeholder="Ex: Prêt minibus 9 places pour tournois régionaux jeunes (environ 500 km) + créneau gymnase du samedi matin." class="input-clean text-xs"></textarea>
                                    </div>
                                </div>
                            </div>

                            <!-- 1B. Paramètres du Dossier -->
                            <div class="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                <div>
                                    <label class="block font-semibold text-slate-700 mb-1">Pôle instructeur destinataire *</label>
                                    <select id="dem-pole" required onchange="CCMVR.App.onPoleSelectionChange()" class="input-clean font-bold">
                                        <option value="" disabled ${!draft ? 'selected' : ''} style="background:#fff;color:#64748b;">-- Sélectionnez le pôle instructeur --</option>
                                        <optgroup label="1. Pôles Métiers Instructeurs">
                                            ${metierPoles.filter(p => p.code !== 'CDG').map(p => `<option value="${p.id}" data-code="${p.code}" ${draft && draft.poleId === p.id ? 'selected' : ''} style="background:#fff;color:#0f172a;">${p.libelle}</option>`).join('')}
                                        </optgroup>
                                        <optgroup label="2. Direction & Contrôle de Gestion (Direct CDG)">
                                            ${metierPoles.filter(p => p.code === 'CDG').map(p => `<option value="${p.id}" data-code="${p.code}" ${draft && draft.poleId === p.id ? 'selected' : ''} style="background:#fff;color:#0f172a;">🏛️ Direction & Contrôle de Gestion (Direct CdG)</option>`).join('')}
                                        </optgroup>
                                    </select>
                                </div>
                                <div>
                                    <label class="block font-semibold text-slate-700 mb-1">Intitulé de l'action ou projet soutenu *</label>
                                    <input type="text" id="dem-intitule" required value="${esc(defaultIntitule)}" placeholder="Ex: Projet de développement de l'école de jeunes, stages, matériel..." class="input-clean"/>
                                </div>
                                <div id="box-dem-montant">
                                    <label class="block font-semibold text-slate-700 mb-1">Montant de subvention sollicité (€) *</label>
                                    <input type="number" id="dem-montant" required min="0" step="100" value="${defaultMontant}" placeholder="Ex: 7000" oninput="CCMVR.App.onDemandeMontantChange()" class="input-clean font-mono-code text-base font-extrabold text-blue-700"/>
                                </div>

                                <!-- Sélecteur dynamique de Dispositif / Catégorie du Pôle -->
                                <div id="box-dem-categorie" class="hidden md:col-span-3 p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl space-y-2 shadow-2xs transition-colors">
                                    <div class="flex items-center justify-between">
                                        <label class="block font-extrabold text-rose-950 text-xs flex items-center gap-1.5" id="dem-categorie-label">
                                            <i data-lucide="folder-check" class="w-4 h-4 text-rose-600"></i>
                                            Dispositif / Programme sollicité auprès du Pôle *
                                        </label>
                                        <span id="dem-cat-status-badge" class="text-[10px] font-black text-rose-800 bg-rose-100 px-2 py-0.5 rounded border border-rose-300 flex items-center gap-1">
                                            <i data-lucide="alert-circle" class="w-3 h-3 text-rose-600"></i> Information obligatoire requise
                                        </span>
                                    </div>
                                    <select id="dem-categorie" onchange="CCMVR.App.refreshDynamicCriteriaFields()" class="input-clean font-extrabold text-xs bg-white text-slate-900 border-rose-300 focus:ring-rose-500 w-full">
                                    </select>
                                    <p id="dem-categorie-desc" class="text-[11px] text-rose-900 font-medium"></p>
                                </div>

                                <!-- Bannière orientation Enfance-Jeunesse & Solidarités 2027 -->
                                <div id="box-enfance-2027-redirect" class="hidden md:col-span-3 p-4 bg-indigo-50 border-2 border-indigo-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div class="text-xs text-indigo-950 space-y-0.5">
                                        <div class="font-extrabold">👶 Association Enfance, Jeunesse ou Solidarités (Campagne 2027) ?</div>
                                        <p class="text-[11px] text-indigo-900">
                                            Pour toute demande de subvention de fonctionnement (hors aide en nature exclusive), utilisez le <strong>Dossier Analytique Multi-Services 2027</strong> (historique 2024–2025 pré-rempli, multi-services par SIREN &amp; calculateurs horaires).
                                        </p>
                                    </div>
                                    <button type="button" onclick="CCMVR.App.switchTab('asso_enfance_2027')" class="px-4 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs font-extrabold shadow-sm shrink-0 transition">
                                        Ouvrir le Dossier Enfance-Jeunesse 2027 →
                                    </button>
                                </div>

                                <!-- Bannière orientation Sport 2027 -->
                                <div id="box-sport-2027-redirect" class="hidden md:col-span-3 p-4 bg-orange-50 border-2 border-orange-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div class="text-xs text-orange-950 space-y-0.5">
                                        <div class="font-extrabold">🏅 Club Sportif (Campagne Sport 2027) ?</div>
                                        <p class="text-[11px] text-orange-900">
                                            Pour votre demande annuelle de subvention sportive (hors aide en nature exclusive), utilisez le <strong>Dossier Sport 2027 (Grille 7 Volets)</strong>.
                                        </p>
                                    </div>
                                    <button type="button" onclick="CCMVR.App.switchTab('asso_sport_2027')" class="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-extrabold shadow-sm shrink-0 transition">
                                        Ouvrir le Dossier Sport 2027 →
                                    </button>
                                </div>
                            </div>

                            <!-- 1C. Motivation libre et explications du projet / soutien au fonctionnement / locaux -->
                            <div class="space-y-2 pt-2 border-t border-slate-100">
                                <label class="block font-bold text-slate-900 text-xs uppercase tracking-wider flex flex-wrap items-center justify-between gap-1">
                                    <span class="flex items-center gap-1.5 text-blue-900">
                                        📝 Motivation de la Demande & Présentation Détaillée du Projet *
                                    </span>
                                    <span class="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                        Espace libre d'explication
                                    </span>
                                </label>
                                <p class="text-[11px] text-slate-600 leading-relaxed">
                                    Exposez librement ici les motivations de votre association : s'agit-il d'un soutien au fonctionnement général, d'un projet spécifique ou innovant, d'un besoin de locaux / gymnase, d'équipements ou de minibus ? Précisez les objectifs, le calendrier, les publics bénéficiaires et l'intérêt pour le territoire de la Communauté de Communes :
                                </p>
                                <textarea id="dem-motivation" rows="5" required class="input-clean text-xs leading-relaxed font-sans placeholder:italic" placeholder="Rédigez ici vos explications et motivations détaillées :
- Contexte et besoin de l'association (fonctionnement général, renouvellement d'équipement, création de section, etc.)
- Descriptif précis de l'action ou des activités menées
- Publics ciblés (jeunes, scolaires, seniors, tout public, nombre estimé de participants)
- Sollicitations spécifiques (besoin financier, mise à disposition de locaux / gymnase, minibus, soutien technique)
- Retombées pour les habitants des communes des Marches du Velay-Rochebaron...">${esc(defaultMotivation)}</textarea>
                            </div>
                            <!-- Bannières verbeuses supprimées pour un parcours épuré et direct -->
                        </div>

                        <!-- Critères Métier Dynamiques créés par le Pôle -->
                        <div class="card-minimal card-accent-indigo p-6 space-y-4">
                            <h2 class="text-sm font-extrabold uppercase tracking-wider text-indigo-900">Indicateurs d'Activité Spécifiques au Pôle</h2>
                            <div id="dem-dynamic-criteres" class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs"></div>
                        </div>

                        <!-- Boutons Navigation Étape 1 -->
                        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
                            <button type="button" onclick="CCMVR.App.handleSaveDraftDemande()" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-2 transition">
                                💾 Enregistrer en brouillon (continuer plus tard)
                            </button>
                            <button type="button" onclick="CCMVR.App.goToDemandeStep(2)" class="px-6 py-3 btn-accent text-xs font-extrabold flex items-center gap-2 shadow-sm">
                                Continuer vers l'Étape 2 : Budget Prévisionnel →
                            </button>
                        </div>
                    </div>

                    <!-- ======================================================== -->
                    <!-- ÉTAPE 2 : DONNÉES BUDGÉTAIRES & ANALYSE FINANCIÈRE      -->
                    <!-- ======================================================== -->
                    <div id="demande-step-2" class="space-y-6 hidden">
                        <div class="card-minimal card-accent-emerald p-6 space-y-5">
                            <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
                                <div>
                                    <h2 id="dem-budget-title" class="text-sm font-extrabold uppercase tracking-wider text-slate-900">
                                        2. Données Budgétaires & Éléments de Bilan
                                    </h2>
                                    <p id="dem-budget-subtitle" class="text-xs text-slate-500 mt-0.5"></p>
                                </div>
                                <span id="dem-budget-mode-badge" class="px-3 py-1 rounded-full text-xs font-extrabold"></span>
                            </div>

                            <!-- CONTENEUR 2C : MODE CONCOURS EN NATURE EXCLUSIF (Dispense Budgétaire & Valorisation en Régie) -->
                            <div id="budget-mode-nature" class="hidden p-6 bg-gradient-to-br from-indigo-50/90 to-blue-50/60 rounded-2xl border-2 border-indigo-200 space-y-4">
                                <div class="flex items-center gap-3">
                                    <div class="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-lg shadow-sm">
                                        🚐
                                    </div>
                                    <div>
                                        <h4 class="font-extrabold text-indigo-950 text-base">Demande de Concours en Nature — Dispense Comptable & Exécution en Régie</h4>
                                        <p class="text-xs text-indigo-800">Mise à disposition matérielle ou logistique gratuite de la collectivité (Subvention financière = 0,00 €)</p>
                                    </div>
                                </div>
                                <div class="p-4 bg-white rounded-xl border border-indigo-100 text-xs text-slate-700 space-y-2.5 leading-relaxed">
                                    <p>✓ <strong>Aucune saisie budgétaire financière n'est requise :</strong> S'agissant d'un concours en nature sans versement monétaire, la transmission d'un compte de résultat prévisionnel n'est pas demandée.</p>
                                    <p>✓ <strong>Instruction directe :</strong> Votre sollicitation est instruite sur la disponibilité des véhicules/équipements, les créneaux mentionnés à l'étape 1 et votre attestation d'assurance.</p>
                                    <p>✓ <strong>Valorisation en Régie :</strong> L'évaluation financière officielle (coût d'usage / barème kilométrique) sera calculée lors de la phase d'exécution par le service gestionnaire de la CCMVR.</p>
                                </div>
                            </div>

                            <!-- CONTENEUR 2A : MODE BUDGET SIMPLIFIÉ (< 23 000 €) -->
                            <div id="budget-mode-simplifie" class="hidden space-y-5">
                                <!-- 1. CHOIX OBLIGATOIRE ET BIEN VISIBLE (BLOQUANT EN ROUGE SI NON SÉLECTIONNÉ) -->
                                <div id="box-budget-type-choice" class="p-5 rounded-2xl border-2 border-rose-300 bg-rose-50/60 transition space-y-3 shadow-2xs">
                                    <div class="flex items-center justify-between">
                                        <div class="flex items-center gap-2">
                                            <span class="w-6 h-6 rounded-lg bg-rose-600 text-white flex items-center justify-center text-xs font-bold">1</span>
                                            <span class="text-xs font-black uppercase tracking-wide text-slate-900">Nature du besoin financé par la CCMVR * (Choix obligatoire)</span>
                                        </div>
                                        <span id="badge-choice-status" class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-200 text-rose-900 border border-rose-300">
                                            ⚠️ Sélection obligatoire
                                        </span>
                                    </div>
                                    <p class="text-xs text-slate-600 leading-relaxed">
                                        Précisez obligatoirement si votre demande vise à soutenir l'activité générale de votre structure ou un projet/action spécifique :
                                    </p>
                                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                        <label id="card-choice-global" onclick="CCMVR.App.selectBudgetType('GLOBAL')" class="cursor-pointer p-4 rounded-xl border-2 border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 transition flex flex-col justify-between space-y-2">
                                            <div class="flex items-start gap-2.5">
                                                <input type="radio" name="dem-budget-choice" value="GLOBAL" onchange="CCMVR.App.selectBudgetType('GLOBAL')" class="mt-1 text-blue-600 focus:ring-blue-500"/>
                                                <div>
                                                    <strong class="text-xs font-extrabold text-slate-900 block">🏛️ Activité générale de l'association</strong>
                                                    <span class="text-[11px] text-slate-500">Club, soutien au fonctionnement global régulier, affiliations fédérales, encadrement récurrent.</span>
                                                </div>
                                            </div>
                                        </label>
                                        <label id="card-choice-specific" onclick="CCMVR.App.selectBudgetType('SPECIFIQUE')" class="cursor-pointer p-4 rounded-xl border-2 border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 transition flex flex-col justify-between space-y-2">
                                            <div class="flex items-start gap-2.5">
                                                <input type="radio" name="dem-budget-choice" value="SPECIFIQUE" onchange="CCMVR.App.selectBudgetType('SPECIFIQUE')" class="mt-1 text-blue-600 focus:ring-blue-500"/>
                                                <div>
                                                    <strong class="text-xs font-extrabold text-slate-900 block">🎯 Action / Projet spécifique</strong>
                                                    <span class="text-[11px] text-slate-500">Stage, investissement matériel, manifestation, nouvelle section, déplacement ponctuel.</span>
                                                </div>
                                            </div>
                                        </label>
                                    </div>
                                </div>

                                <!-- 2. PLAN DE FINANCEMENT PRÉVISIONNEL RÉALISTE & DÉTAILLÉ -->
                                <div class="space-y-4">
                                    <!-- A. DÉPENSES / CHARGES PRÉVISIONNELLES -->
                                    <div class="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                                        <div class="flex items-center justify-between border-b border-slate-200 pb-2">
                                            <div class="flex items-center gap-2">
                                                <span class="w-6 h-6 rounded-lg bg-slate-800 text-white flex items-center justify-center text-xs font-bold">2</span>
                                                <span class="text-xs font-extrabold uppercase tracking-wide text-slate-900">Dépenses & Charges Prévisionnelles (€)</span>
                                            </div>
                                            <span class="text-[10px] text-slate-500 font-semibold">Charges de l'exercice ou de l'action</span>
                                        </div>
                                        <div class="text-xs">
                                            <div>
                                                <label id="lbl-action-charges" class="block font-bold text-slate-800 mb-1">Total Dépenses / Charges Prévisionnelles (€) *</label>
                                                <input type="number" id="simp-total-charges" value="" placeholder="Ex : 4000" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code font-bold bg-white text-slate-900 text-sm"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Totalité des charges et dépenses prévues pour le projet soutenu (achats, interventions, déplacements, logistique, assurances...)</span>
                                            </div>
                                        </div>
                                        <div class="pt-2 border-t border-slate-200 flex justify-between items-center text-xs">
                                            <span class="font-bold text-slate-700">Total Dépenses Prévisionnelles :</span>
                                            <strong id="lbl-total-depenses" class="font-mono-code text-sm font-extrabold text-slate-900">0,00 €</strong>
                                        </div>
                                    </div>

                                    <!-- B. RECETTES / FINANCEMENTS PRÉVUS -->
                                    <div class="p-4 bg-blue-50/50 rounded-2xl border border-blue-200 space-y-3">
                                        <div class="flex items-center justify-between border-b border-blue-200 pb-2">
                                            <div class="flex items-center gap-2">
                                                <span class="w-6 h-6 rounded-lg bg-blue-700 text-white flex items-center justify-center text-xs font-bold">3</span>
                                                <span class="text-xs font-extrabold uppercase tracking-wide text-blue-950">Recettes & Financements Prévus (€)</span>
                                            </div>
                                            <span class="text-[10px] text-blue-800 font-semibold">Ventilation des partenaires & cofinancements</span>
                                        </div>
                                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                            <div class="p-3 bg-white rounded-xl border border-blue-200 shadow-2xs">
                                                <div class="flex justify-between items-center mb-1">
                                                    <label class="font-bold text-blue-950">1. Subvention sollicitée CCMVR (€)</label>
                                                    <span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">Étape 1</span>
                                                </div>
                                                <input type="number" id="simp-recette-ccmvr" readonly value="" class="input-clean font-mono-code font-bold bg-slate-50 text-blue-900 cursor-not-allowed"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Part demandée à la Communauté de Communes</span>
                                            </div>
                                            <div class="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                                                <label class="block font-bold text-slate-800 mb-1">2. Autres subventions publiques attendues (€)</label>
                                                <input type="number" id="simp-recette-autres-subv" value="" placeholder="Ex : 800" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white text-slate-900"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Communes membres, Département 43, Région AURA, CAF/État</span>
                                            </div>
                                            <div class="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                                                <label class="block font-bold text-slate-800 mb-1">3. Recettes propres prévues (€)</label>
                                                <input type="number" id="simp-recette-propres" value="" placeholder="Ex : 1200" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white text-slate-900"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Cotisations, billetterie, buvette, stages, sponsoring, mécénat</span>
                                            </div>
                                            <div class="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                                                <label class="block font-bold text-slate-800 mb-1">4. Autofinancement / Apport fonds propres (€)</label>
                                                <input type="number" id="simp-recette-autofin" value="" placeholder="Ex : 500" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white text-slate-900"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Prélèvement prévu sur la trésorerie ou réserves</span>
                                            </div>
                                        </div>
                                        <div class="pt-2 border-t border-blue-200 flex justify-between items-center text-xs">
                                            <span class="font-bold text-blue-950">Total Recettes & Financements :</span>
                                            <strong id="lbl-total-recettes" class="font-mono-code text-sm font-extrabold text-blue-900">0,00 €</strong>
                                        </div>
                                    </div>

                                    <!-- C. BARRE D'ÉQUILIBRE BUDGÉTAIRE TEMPS RÉEL -->
                                    <div id="box-equilibre-budget" class="p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 bg-slate-50 border-slate-200">
                                        <span class="text-slate-500 italic">Renseignez vos charges et financements pour évaluer l'équilibre du projet.</span>
                                    </div>

                                    <!-- D. BILAN & SANTÉ FINANCIÈRE GLOBALE -->
                                    <div class="p-4 bg-emerald-50/50 rounded-2xl border border-emerald-200 space-y-3">
                                        <div class="flex items-center justify-between border-b border-emerald-200 pb-2">
                                            <div class="flex items-center gap-2">
                                                <span class="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center text-xs font-bold">4</span>
                                                <span class="text-xs font-extrabold uppercase tracking-wide text-emerald-950">Trésorerie & Réserves Associatives</span>
                                            </div>
                                            <span class="text-[10px] text-emerald-800 font-semibold">Situation globale en banque</span>
                                        </div>
                                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                            <div>
                                                <label class="block font-bold text-slate-800 mb-1">Trésorerie active disponible en banque (€) *</label>
                                                <input type="number" id="simp-treso" value="" placeholder="Ex: 3800" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code font-bold text-blue-900 bg-white"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Solde compte courant + livrets bancaires au dernier arrêté</span>
                                            </div>
                                            <div>
                                                <label class="block font-bold text-slate-800 mb-1">Fonds propres / Réserves associatives (€)</label>
                                                <input type="number" id="simp-reserves" value="" placeholder="Ex: 4200" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code font-bold text-slate-900 bg-white"/>
                                                <span class="text-[10px] text-slate-500 block mt-0.5">Fonds associatifs cumulés de la structure (comptes 10/11)</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- CONTENEUR 2B : MODE BUDGET ANALYTIQUE COMPLET PCG (≥ 23 000 €) -->
                            <div id="budget-mode-analytique" class="space-y-5">
                                <div class="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 flex items-center gap-2">
                                    <i data-lucide="scale" class="w-4 h-4 text-amber-600 shrink-0"></i>
                                    <span><strong>Seuil légal de conventionnement (≥ 23 000 € — Loi n° 2000-321) :</strong> Ventilation analytique complète selon le Plan Comptable Associatif (ANC n° 2018-06) pour visa obligatoire du Contrôle de Gestion.</span>
                                </div>

                                <div class="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                                    <!-- Colonne 1 : Charges détaillées par nature -->
                                    <div class="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                                        <div class="font-extrabold text-slate-900 uppercase border-b border-slate-200 pb-2 flex items-center justify-between">
                                            <span>Charges par Nature (Classes 6)</span>
                                            <span class="text-[10px] font-mono-code text-slate-400">PCG Asso</span>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">60 — Achats (équipements, fournitures, licences)</label>
                                            <input type="number" id="bud-achats" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">61/62 — Services extérieurs (locations, déplacements, assurances)</label>
                                            <input type="number" id="bud-services-ext" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div class="grid grid-cols-3 gap-2">
                                            <div class="col-span-2">
                                                <label class="block text-slate-700 font-medium mb-1">64 — Charges de personnel (Salaires + URSSAF)</label>
                                                <input type="number" id="bud-personnel" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                            </div>
                                            <div>
                                                <label class="block text-slate-700 font-medium mb-1">Effectif ETP</label>
                                                <input type="number" step="0.1" id="bud-etp" value="" placeholder="0" class="input-clean font-mono-code font-bold text-indigo-700"/>
                                            </div>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">63/65 — Impôts, taxes & Autres charges de gestion</label>
                                            <input type="number" id="bud-autres-charges" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">66/68 — Charges financières & Dotations amortissements</label>
                                            <input type="number" id="bud-dotations" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div class="pt-2.5 border-t border-slate-200 flex justify-between items-center text-xs">
                                            <span class="font-bold text-slate-700">Total Charges (Cl. 6) :</span>
                                            <strong id="lbl-pcg-total-charges" class="font-mono-code text-sm font-extrabold text-slate-900">0,00 €</strong>
                                        </div>
                                    </div>

                                    <!-- Colonne 2 : Produits détaillés par origine -->
                                    <div class="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                                        <div class="font-extrabold text-slate-900 uppercase border-b border-slate-200 pb-2 flex items-center justify-between">
                                            <span>Produits par Origine (Classes 7)</span>
                                            <span class="text-[10px] font-mono-code text-slate-400">PCG Asso</span>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">756 — Cotisations & Licences des adhérents</label>
                                            <input type="number" id="bud-cotisations" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">70 — Recettes activités (billetterie, buvette, stages)</label>
                                            <input type="number" id="bud-recettes" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">754/758 — Sponsoring privé, mécénat & dons</label>
                                            <input type="number" id="bud-sponsoring" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">74-Autres — Subventions (État ANS, Région, Dépt, CAF)</label>
                                            <input type="number" id="bud-subv-autres" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1">76/78 — Produits financiers & Reprises provisions</label>
                                            <input type="number" id="bud-prod-fin" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code"/>
                                        </div>
                                        <div class="pt-2.5 border-t border-slate-200 flex justify-between items-center text-xs">
                                            <span class="font-bold text-blue-950">Total Produits (Cl. 7) :</span>
                                            <strong id="lbl-pcg-total-produits" class="font-mono-code text-sm font-extrabold text-blue-900">0,00 €</strong>
                                        </div>
                                    </div>

                                    <!-- Colonne 3 : Bilan Prudentiel Complet -->
                                    <div class="space-y-3 bg-blue-50/50 p-4 rounded-xl border border-blue-200">
                                        <div class="font-extrabold text-blue-950 uppercase border-b border-blue-200 pb-2 flex items-center justify-between">
                                            <span>Bilan Prudentiel (Actif / Passif)</span>
                                            <span class="text-[10px] font-mono-code text-blue-600">FRNG & BFR</span>
                                        </div>
                                        <div>
                                            <label class="block text-slate-800 font-bold mb-1" title="Soldes disponibles sur comptes bancaires et livrets associatifs">512/53 — Trésorerie active (Banque + Livret A)</label>
                                            <input type="number" id="bud-treso" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code font-bold bg-white"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1" title="Réserves cumulées issues des excédents des exercices précédents">10/11 — Fonds propres & Réserves associatives</label>
                                            <input type="number" id="bud-reserves" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white"/>
                                        </div>
                                        <div class="grid grid-cols-2 gap-2">
                                            <div>
                                                <label class="block text-slate-700 font-medium mb-1" title="Biens durables conservés par l'association (matériel, véhicules, locaux)">20/21 — Actif immobilisé</label>
                                                <input type="number" id="bud-immo" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white"/>
                                            </div>
                                            <div>
                                                <label class="block text-slate-700 font-medium mb-1" title="Sommes dues à l'association (subventions notifiées non encore versées, factures clients)">41 — Créances à recevoir</label>
                                                <input type="number" id="bud-creances" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white"/>
                                            </div>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1" title="Factures fournisseurs, cotisations sociales et salaires restant à payer à moins d'un an">40/42/43 — Dettes à court terme (Fournisseurs, URSSAF)</label>
                                            <input type="number" id="bud-dettes" value="" placeholder="0" oninput="CCMVR.App.recalcLiveFormRatios()" class="input-clean font-mono-code bg-white"/>
                                        </div>
                                        <div>
                                            <label class="block text-slate-700 font-medium mb-1" title="Valorisation indicative des heures de bénévolat ou mises à disposition gratuites (annexe comptable)">86/87 — Valorisation comptable du bénévolat (€)</label>
                                            <input type="number" id="bud-benevolat" value="" placeholder="0" class="input-clean font-mono-code bg-white"/>
                                        </div>
                                    </div>
                                </div>

                                <!-- Volet Stratégique supprimé conformément aux consignes de simplification -->
                            </div>

                            <!-- Bandeau Équilibre & Balance globale en direct PCG (≥ 23 000 €) -->
                            <div id="box-pcg-equilibre-budget" class="p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-slate-50 border-slate-200 text-slate-600 transition">
                                <div class="flex items-center gap-2 font-bold">
                                    <i data-lucide="scale" class="w-4 h-4 text-blue-600"></i>
                                    <span>Renseignez les comptes pour évaluer l'équilibre du projet en temps réel.</span>
                                </div>
                                <span class="font-mono-code text-xs font-bold text-slate-500">0,00 €</span>
                            </div>

                            <!-- Aperçu en direct des indicateurs calculés automatiquement -->
                            <div id="live-ratios-summary" class="p-4 bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-xl grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs shadow-md"></div>
                        </div>

                        <!-- Boutons Navigation Étape 2 -->
                        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
                            <button type="button" onclick="CCMVR.App.goToDemandeStep(1)" class="px-5 py-2.5 btn-secondary text-xs font-bold flex items-center gap-2">
                                ← Revenir à l'Étape 1
                            </button>
                            <div class="flex items-center gap-2">
                                <button type="button" onclick="CCMVR.App.handleSaveDraftDemande()" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-2 transition">
                                    💾 Enregistrer en brouillon
                                </button>
                                <button type="button" onclick="CCMVR.App.goToDemandeStep(3)" class="px-6 py-3 btn-accent text-xs font-extrabold flex items-center gap-2 shadow-sm">
                                    Continuer vers l'Étape 3 : CER & Dépôt →
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- ======================================================== -->
                    <!-- ÉTAPE 3 : ENGAGEMENTS CER & DÉPÔT OFFICIEL               -->
                    <!-- ======================================================== -->
                    <div id="demande-step-3" class="space-y-6 hidden">
                        <!-- Récapitulatif dynamique de la demande -->
                        <div id="demande-step3-summary" class="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"></div>

                        <!-- Rappel du Contrat d'Engagement Républicain (CER) -->
                        <div class="card-minimal p-5 bg-blue-50/50 border border-blue-200 rounded-2xl space-y-3">
                            <div class="flex items-center gap-2">
                                <span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-blue-600 text-white uppercase">Légalité</span>
                                <h3 class="text-xs font-extrabold text-blue-950 uppercase">Contrat d'Engagement Républicain (CER) — Décret n° 2021-1947</h3>
                            </div>
                            <p class="text-xs text-slate-700 leading-relaxed">
                                En sollicitant une subvention auprès de la Communauté de Communes Marches du Velay-Rochebaron, l'association s'engage formellement au respect des 7 engagements de la République :
                            </p>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-700">
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2">
                                    <span class="text-blue-600 font-bold">1.</span>
                                    <span>Respect des lois de la République et refus de toute incitation à la violence</span>
                                </div>
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2">
                                    <span class="text-blue-600 font-bold">2.</span>
                                    <span>Liberté de conscience et respect du pluralisme démocratique</span>
                                </div>
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2">
                                    <span class="text-blue-600 font-bold">3.</span>
                                    <span>Liberté des membres de l'association d'adhérer ou de se retirer librement</span>
                                </div>
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2">
                                    <span class="text-blue-600 font-bold">4.</span>
                                    <span>Égalité et non-discrimination (respect absolu de la parité et diversité)</span>
                                </div>
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2">
                                    <span class="text-blue-600 font-bold">5.</span>
                                    <span>Fraternité et prévention de la haine ou de la stigmatisation</span>
                                </div>
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2">
                                    <span class="text-blue-600 font-bold">6.</span>
                                    <span>Respect de la dignité humaine et des droits fondamentaux</span>
                                </div>
                                <div class="p-2.5 bg-white rounded-lg border border-blue-100 flex items-start gap-2 col-span-1 sm:col-span-2">
                                    <span class="text-blue-600 font-bold">7.</span>
                                    <span>Respect des symboles de la République</span>
                                </div>
                            </div>
                        </div>

                        <!-- Attestation & signature mandatée -->
                        <div class="card-minimal p-5 bg-white border border-slate-200 rounded-2xl space-y-4">
                            <label class="flex items-start gap-3 cursor-pointer text-xs text-slate-800">
                                <input type="checkbox" id="dem-cer-check" required class="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300"/>
                                <span>
                                    <strong>Attestation sur l'honneur & Engagement officiel :</strong> Je soussigné(e), représentant légal ou mandaté de l'association, certifie sincères et véritables les informations saisies et m'engage au respect intégral du Contrat d'Engagement Républicain et des règles de contrôle financier de la CCMVR.
                                </span>
                            </label>

                            <div class="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600">
                                <div class="flex items-center gap-2 flex-wrap">
                                    <label class="font-bold text-slate-800">Signataire mandaté :</label>
                                    <select id="dem-signataire-select" class="input-clean font-bold text-xs py-1 px-2 border-slate-300 bg-white">
                                        ${store.getSignatairesHabilites(s.id).map(sig => `
                                            <option value="${sig.id}" ${sig.est_defaut ? 'selected' : ''}>
                                                ${sig.prenom} ${sig.nom} (${sig.fonction})
                                            </option>
                                        `).join('')}
                                    </select>
                                </div>
                                <span>Date : <strong>${new Date().toLocaleDateString('fr-FR')}</strong></span>
                            </div>
                        </div>

                        <!-- Boutons Navigation Étape 3 -->
                        <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
                            <button type="button" onclick="CCMVR.App.goToDemandeStep(2)" class="px-5 py-2.5 btn-secondary text-xs font-bold flex items-center gap-2">
                                ← Revenir à l'Étape 2
                            </button>
                            <div class="flex flex-wrap items-center gap-2">
                                <button type="button" onclick="CCMVR.App.handleSaveDraftDemande()" ${!store.hasAssoPermission('edit_dossiers') ? 'disabled' : ''} class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-2 transition">
                                    💾 Enregistrer en brouillon
                                </button>
                                <button type="submit" ${(!store.hasAssoPermission('edit_dossiers') || !store.hasAssoPermission('submit_dossiers')) ? 'disabled title="Réservé au compte principal ou compte habilité à soumettre"' : ''} class="px-7 py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-black rounded-xl flex items-center gap-2 shadow-lg">
                                    🚀 Valider et transmettre définitivement au service instructeur
                                </button>
                            </div>
                        </div>
                    </div>
                </form>
            </div>
        `;

        this.currentAssoDemandeStep = 1;
        this.onDemandeMontantChange();
        this.refreshDynamicCriteriaFields();
        this.recalcLiveFormRatios();

        setTimeout(() => {
            if (!store.hasAssoPermission('edit_dossiers')) {
                const formEl = container.querySelector('form');
                if (formEl) {
                    formEl.querySelectorAll('input, select, textarea, button[type="submit"]').forEach(el => {
                        el.disabled = true;
                    });
                }
            }
            this.applyFormVisualFeedback(container);
            if (!container.dataset.feedbackBound) {
                container.addEventListener('input', () => { this._demandeDirty = true; this.applyFormVisualFeedback(container); });
                container.addEventListener('change', () => { this._demandeDirty = true; this.applyFormVisualFeedback(container); });
                container.dataset.feedbackBound = '1';
            }
        }, 10);
    },

    goToDemandeStep(stepNumber) {
        if (stepNumber < 1 || stepNumber > 3) return;

        // Validation avant de passer à l'étape 2 (Identité & Nature)
        if (stepNumber > 1) {
            const nature = document.querySelector('input[name="dem-nature"]:checked')?.value;
            const poleSelect = document.getElementById('dem-pole');
            const poleId = poleSelect?.value;
            const intitule = (document.getElementById('dem-intitule')?.value || '').trim();
            const montant = parseFloat(document.getElementById('dem-montant')?.value);

            if (!nature) {
                this.toast('Veuillez sélectionner la nature de votre sollicitation (Monétaire, Nature ou Mixte).', 'warning');
                return;
            }
            if (!poleId) {
                this.toast('Veuillez sélectionner le pôle instructeur destinataire.', 'warning');
                poleSelect?.focus();
                return;
            }
            if (!intitule) {
                this.toast('Veuillez renseigner un intitulé de projet avant de continuer.', 'warning');
                document.getElementById('dem-intitule')?.focus();
                return;
            }
            if (nature !== 'NATURE' && (isNaN(montant) || montant <= 0)) {
                this.toast('Veuillez saisir un montant de subvention supérieur à 0 €.', 'warning');
                document.getElementById('dem-montant')?.focus();
                return;
            }
        }

        // Préparation du récapitulatif avant l'étape 3
        if (stepNumber === 3) {
            const nature = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
            const montantDem = nature === 'NATURE' ? 0 : (parseFloat(document.getElementById('dem-montant')?.value) || 0);
            const store = window.CCMVR.Store;
            const cumulAnnee = this._getProjectedCumulAnnuel(store, montantDem);
            if (nature !== 'NATURE' && cumulAnnee < 23000) {
                const choice = document.querySelector('input[name="dem-budget-choice"]:checked')?.value;
                if (!choice) {
                    const boxChoice = document.getElementById('box-budget-type-choice');
                    if (boxChoice) {
                        boxChoice.classList.remove('border-slate-200', 'bg-white');
                        boxChoice.classList.add('border-rose-400', 'bg-rose-50');
                        boxChoice.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                    this.toast('Choix obligatoire : veuillez préciser si l’action concerne l’activité générale ou un projet spécifique.', 'warning');
                    return;
                }
            }
            this.updateStep3Summary();
        }

        this.currentAssoDemandeStep = stepNumber;

        // Affichage / masquage des étapes du Wizard
        [1, 2, 3].forEach(step => {
            const panel = document.getElementById(`demande-step-${step}`);
            const indicator = document.getElementById(`step-indicator-${step}`);
            if (panel) {
                if (step === stepNumber) {
                    panel.classList.remove('hidden');
                } else {
                    panel.classList.add('hidden');
                }
            }
            if (indicator) {
                if (step === stepNumber) {
                    indicator.className = 'flex-1 flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs shadow-sm transition';
                    indicator.setAttribute('aria-current', 'step');
                    const badge = indicator.querySelector('span');
                    if (badge) badge.className = 'w-5 h-5 rounded-full bg-white/20 text-white flex items-center justify-center text-[11px] font-extrabold shrink-0';
                } else if (step < stepNumber) {
                    indicator.className = 'flex-1 flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-xs cursor-pointer hover:bg-emerald-100 transition';
                    indicator.removeAttribute('aria-current');
                    const badge = indicator.querySelector('span');
                    if (badge) badge.className = 'w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[11px] font-extrabold shrink-0';
                } else {
                    indicator.className = 'flex-1 flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-white text-slate-500 font-semibold text-xs border border-slate-200 transition';
                    indicator.removeAttribute('aria-current');
                    const badge = indicator.querySelector('span');
                    if (badge) badge.className = 'w-5 h-5 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-[11px] font-extrabold shrink-0';
                }
            }
        });

        this.onDemandeMontantChange();
        this.recalcLiveFormRatios();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => this.applyFormVisualFeedback(), 10);
    },

    _getProjectedCumulAnnuel(store, montantCourant) {
        const sId = store.activeStructureId;
        const annee = Number(store.activeMillesime) || 2027;
        const existingOther = (store.state.dossiers_subventions || [])
            .filter(d => d.structure_id === sId && Number(d.annee) === annee && d.id !== this.currentDraftDossierId && !['REJETE', 'REFUSE', 'ARCHIVE', 'BROUILLON'].includes(d.statut_workflow))
            .reduce((sum, d) => sum + (parseFloat(d.montant_vote || d.montant_propose_pole || d.montant_demande) || 0), 0);
        return existingOther + (parseFloat(montantCourant) || 0);
    },

    updateStep3Summary() {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml || ((s) => String(s ?? ''));
        const s = store.state.structures.find(x => x.id === store.activeStructureId) || store.state.structures[0];
        const summaryEl = document.getElementById('demande-step3-summary');
        if (!summaryEl || !s) return;

        const intitule = (document.getElementById('dem-intitule')?.value || '').trim();
        const poleEl = document.getElementById('dem-pole');
        const poleLibelle = poleEl?.options[poleEl.selectedIndex]?.text || 'Pôle Métier';
        const nature = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
        const rawMontant = nature === 'NATURE' ? 0 : (parseFloat(document.getElementById('dem-montant')?.value) || 0);
        const cumulAnnee = this._getProjectedCumulAnnuel(store, rawMontant);

        let palierBadge = '';
        let conventionType = '';
        if (cumulAnnee >= 153000) {
            palierBadge = '<span class="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-extrabold text-[10px]">Palier 4 • Seuil CAC (≥ 153k€)</span>';
            conventionType = 'CPOM Pluriannuelle + Commissaire aux Comptes (Art. L. 612-4 C. com.)';
        } else if (cumulAnnee >= 23000) {
            palierBadge = '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-extrabold text-[10px]">Palier 3 • Conventionnement Légal (≥ 23k€ cumulés)</span>';
            conventionType = 'Convention d\'objectifs et de moyens obligatoire (Loi n° 2000-321)';
        } else {
            palierBadge = '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold text-[10px]">Palier 1/2 • Procédure Simplifiée (&lt; 23k€)</span>';
            conventionType = 'Arrêté attributif simple / Convention annuelle';
        }

        const natureLabel = nature === 'MONETAIRE' ? '💶 Subvention Monétaire' : (nature === 'NATURE' ? '🚐 Concours en Nature Exclusif' : '🤝 Demande Mixte');

        summaryEl.innerHTML = `
            <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Récapitulatif de votre demande</span>
                    <h3 class="text-sm font-extrabold text-slate-900">${esc(intitule || 'Projet associatif')}</h3>
                </div>
                ${palierBadge}
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs pt-1">
                <div class="p-3 bg-white rounded-xl border border-slate-200">
                    <span class="text-[10px] text-slate-400 block font-bold uppercase">Association</span>
                    <strong class="text-slate-900 block truncate">${esc(s.nom_officiel)}</strong>
                    <span class="font-mono-code text-[11px] text-slate-500">SIREN : ${esc(s.siren)}</span>
                </div>
                <div class="p-3 bg-white rounded-xl border border-slate-200">
                    <span class="text-[10px] text-slate-400 block font-bold uppercase">Pôle & Nature</span>
                    <strong class="text-slate-900 block truncate">${esc(poleLibelle)}</strong>
                    <span class="text-[11px] text-blue-600 font-semibold">${natureLabel}</span>
                </div>
                <div class="p-3 bg-white rounded-xl border border-slate-200">
                    <span class="text-[10px] text-slate-400 block font-bold uppercase">Montant Sollicité</span>
                    <strong class="text-blue-700 text-sm font-extrabold block font-mono-code">${nature === 'NATURE' ? '0,00 € (Nature)' : fin.formatCurrency(rawMontant)}</strong>
                    <span class="text-[10px] text-slate-500">Exercice ${store.activeMillesime}</span>
                </div>
                <div class="p-3 bg-white rounded-xl border border-slate-200">
                    <span class="text-[10px] text-slate-400 block font-bold uppercase">Régime Juridique</span>
                    <strong class="text-slate-800 text-[11px] block leading-tight">${esc(conventionType)}</strong>
                </div>
            </div>
        `;
    },

    selectNatureDemande(nature) {
        const radio = document.querySelector(`input[name="dem-nature"][value="${nature}"]`);
        if (radio) radio.checked = true;

        const cardMonetaire = document.getElementById('card-nature-monetaire');
        const cardNature = document.getElementById('card-nature-nature');
        const cardMixte = document.getElementById('card-nature-mixte');
        const blocNature = document.getElementById('bloc-demande-nature');
        const montantInput = document.getElementById('dem-montant');

        [cardMonetaire, cardNature, cardMixte].forEach(c => {
            if (c) c.className = 'p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition flex flex-col justify-between';
        });

        if (nature === 'NATURE') {
            if (cardNature) cardNature.className = 'p-3.5 rounded-xl border-2 border-indigo-600 bg-indigo-50/60 cursor-pointer transition flex flex-col justify-between shadow-2xs';
            if (blocNature) blocNature.classList.remove('hidden');
            if (montantInput) {
                montantInput.value = 0;
                montantInput.disabled = true;
                montantInput.classList.add('bg-slate-100', 'text-slate-400');
            }
        } else if (nature === 'MIXTE') {
            if (cardMixte) cardMixte.className = 'p-3.5 rounded-xl border-2 border-purple-600 bg-purple-50/60 cursor-pointer transition flex flex-col justify-between shadow-2xs';
            if (blocNature) blocNature.classList.remove('hidden');
            if (montantInput) {
                montantInput.disabled = false;
                montantInput.classList.remove('bg-slate-100', 'text-slate-400');
            }
        } else {
            if (cardMonetaire) cardMonetaire.className = 'p-3.5 rounded-xl border-2 border-blue-600 bg-blue-50/60 cursor-pointer transition flex flex-col justify-between shadow-2xs';
            if (blocNature) blocNature.classList.add('hidden');
            if (montantInput) {
                montantInput.disabled = false;
                montantInput.classList.remove('bg-slate-100', 'text-slate-400');
            }
        }

        if (window.lucide) window.lucide.createIcons();
        const enfanceRedirect = document.getElementById('box-enfance-2027-redirect');
        const sportRedirect = document.getElementById('box-sport-2027-redirect');
        const poleSel = document.getElementById('dem-pole');
        const poleCode = poleSel?.selectedOptions?.[0]?.getAttribute('data-code') || '';
        if (enfanceRedirect) {
            enfanceRedirect.classList.toggle('hidden', !(poleCode === 'ENFANCE' && nature !== 'NATURE'));
        }
        if (sportRedirect) {
            sportRedirect.classList.toggle('hidden', !(poleCode === 'SPORT' && nature !== 'NATURE'));
        }
        this.onDemandeMontantChange();
    },

    onDemandeMontantChange() {
        const store = window.CCMVR.Store;
        const nature = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
        const montant = nature === 'NATURE' ? 0 : (parseFloat(document.getElementById('dem-montant')?.value) || 0);
        const cumulAnnee = this._getProjectedCumulAnnuel(store, montant);

        // Bascule visuelle sobre et minimaliste entre Mode Simplifié (<23k€ cumulés ou Nature) et Mode Analytique (≥23k€)
        const boxSimplifie = document.getElementById('budget-mode-simplifie');
        const boxAnalytique = document.getElementById('budget-mode-analytique');
        const boxPcgEq = document.getElementById('box-pcg-equilibre-budget');
        const boxRatios = document.getElementById('live-ratios-summary');
        const modeBadge = document.getElementById('dem-budget-mode-badge');
        const subTitle = document.getElementById('dem-budget-subtitle');

        const boxNature = document.getElementById('budget-mode-nature');
        if (nature === 'NATURE') {
            if (boxSimplifie) boxSimplifie.classList.add('hidden');
            if (boxAnalytique) boxAnalytique.classList.add('hidden');
            if (boxPcgEq) boxPcgEq.classList.add('hidden');
            if (boxRatios) boxRatios.classList.add('hidden');
            if (boxNature) boxNature.classList.remove('hidden');
            if (modeBadge) {
                modeBadge.className = 'px-3 py-1 rounded-full text-xs font-extrabold bg-indigo-100 text-indigo-900 border border-indigo-300';
                modeBadge.textContent = '🚐 Mode Concours en Nature (Dispense Budgétaire)';
            }
            if (subTitle) subTitle.textContent = 'Mise à disposition gratuite : aucune saisie budgétaire financière requise.';
        } else if (cumulAnnee < 23000) {
            if (boxNature) boxNature.classList.add('hidden');
            if (boxSimplifie) boxSimplifie.classList.remove('hidden');
            if (boxAnalytique) boxAnalytique.classList.add('hidden');
            if (boxPcgEq) boxPcgEq.classList.add('hidden');
            if (boxRatios) boxRatios.classList.remove('hidden');
            if (modeBadge) {
                modeBadge.className = 'px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300';
                modeBadge.textContent = '✓ Formulaire Budgétaire Simplifié (< 23 000 €)';
            }
            if (subTitle) subTitle.textContent = 'Budget de l\'association, budget spécifique de l\'action soutenue et situation de trésorerie.';
        } else {
            if (boxNature) boxNature.classList.add('hidden');
            if (boxSimplifie) boxSimplifie.classList.add('hidden');
            if (boxAnalytique) boxAnalytique.classList.remove('hidden');
            if (boxPcgEq) boxPcgEq.classList.remove('hidden');
            if (boxRatios) boxRatios.classList.remove('hidden');
            if (modeBadge) {
                modeBadge.className = 'px-3 py-1 rounded-full text-xs font-extrabold bg-blue-100 text-blue-900 border border-blue-300';
                modeBadge.textContent = cumulAnnee > montant
                    ? '⚖️ Formulaire Budgétaire Analytique (Cumul annuel ≥ 23 000 €)'
                    : '⚖️ Formulaire Budgétaire Analytique (≥ 23 000 €)';
            }
            if (subTitle) subTitle.textContent = 'Ventilation analytique par nature de charges et de produits, et situation bilancielle.';
        }

        if (window.lucide) window.lucide.createIcons();
        this.recalcLiveFormRatios();
        this.applyFormVisualFeedback();
    },

    toggleActionIsGlobal(isGlobal) {
        const box = document.getElementById('box-action-specific');
        if (box) {
            if (isGlobal) {
                box.classList.add('hidden');
            } else {
                box.classList.remove('hidden');
            }
        }
        this.recalcLiveFormRatios();
    },

    confirmDocUnchanged(docId, structKey) {
        const activeYear = window.CCMVR.Store.activeMillesime || 2027;
        let overrides = {};
        try {
            overrides = JSON.parse(localStorage.getItem(`ccmvr_doc_overrides_${structKey}`)) || {};
        } catch (_) {}

        overrides[docId] = {
            validatedUnchanged: true,
            validite: `${activeYear} (Inchangé)`,
            dateCharge: new Date().toLocaleDateString('fr-FR')
        };

        localStorage.setItem(`ccmvr_doc_overrides_${structKey}`, JSON.stringify(overrides));
        this.toast('✓ Document certifié toujours valable pour l\'exercice. La ligne passe en vert clair.', 'success');
        this.renderMainView();
    },

    async handleDocFileUpload(inputEl, docId, structKey) {
        const file = inputEl.files && inputEl.files[0];
        if (!file) return;
        const store = window.CCMVR.Store;
        const activeYear = store.activeMillesime || 2027;

        try {
            let overrides = {};
            try {
                overrides = JSON.parse(localStorage.getItem(`ccmvr_doc_overrides_${structKey}`)) || {};
            } catch (_) {}

            if (store.supabase && store.supabase.storage) {
                const uploaded = await store.uploadJustificatifFile(file, {
                    dossierId: 'compte_asso',
                    structureId: structKey,
                    voletId: docId
                });
                overrides[docId] = {
                    uploaded: true,
                    nomFichier: file.name,
                    dateCharge: new Date().toLocaleDateString('fr-FR'),
                    validite: String(activeYear),
                    storage_path: uploaded.storage_path,
                    url: uploaded.url
                };
            } else {
                const dataUrl = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = (e) => resolve(e.target.result);
                    reader.onerror = reject;
                    reader.readAsDataURL(file);
                });
                overrides[docId] = {
                    uploaded: true,
                    nomFichier: file.name,
                    dateCharge: new Date().toLocaleDateString('fr-FR'),
                    validite: String(activeYear),
                    url: dataUrl
                };
            }

            try {
                localStorage.setItem(`ccmvr_doc_overrides_${structKey}`, JSON.stringify(overrides));
            } catch (err) {
                console.warn('[Doc Override] LocalStorage quota:', err);
            }

            this.toast(`✓ Document "${file.name}" téléversé avec succès. Statut conforme (vert clair).`, 'success');
            this.renderMainView();
        } catch (err) {
            this.toast('Erreur téléversement document : ' + (err.message || err), 'error');
        }
    },

    updateCategoryBoxStyle(hasSelected) {
        const boxCat = document.getElementById('box-dem-categorie');
        const badge = document.getElementById('dem-cat-status-badge');
        const label = document.getElementById('dem-categorie-label');
        const catSelect = document.getElementById('dem-categorie');
        const catDesc = document.getElementById('dem-categorie-desc');
        if (!boxCat) return;

        if (hasSelected) {
            boxCat.className = 'md:col-span-3 p-4 bg-emerald-50/70 border border-emerald-300 rounded-2xl space-y-2 shadow-2xs transition-colors';
            if (badge) {
                badge.className = 'text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300 flex items-center gap-1';
                badge.innerHTML = '<i data-lucide="check" class="w-3 h-3 text-emerald-600"></i> Dispositif sélectionné';
            }
            if (label) {
                label.className = 'block font-extrabold text-emerald-950 text-xs flex items-center gap-1.5';
                const icon = label.querySelector('i');
                if (icon) icon.className = 'w-4 h-4 text-emerald-600';
            }
            if (catSelect) {
                catSelect.className = 'input-clean font-extrabold text-xs bg-white text-slate-900 border-emerald-300 focus:ring-emerald-500 w-full';
            }
            if (catDesc) {
                catDesc.className = 'text-[11px] text-emerald-900 font-medium';
            }
        } else {
            boxCat.className = 'md:col-span-3 p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl space-y-2 shadow-2xs transition-colors';
            if (badge) {
                badge.className = 'text-[10px] font-black text-rose-800 bg-rose-100 px-2 py-0.5 rounded border border-rose-300 flex items-center gap-1 animate-pulse';
                badge.innerHTML = '<i data-lucide="alert-circle" class="w-3 h-3 text-rose-600"></i> Information obligatoire requise';
            }
            if (label) {
                label.className = 'block font-extrabold text-rose-950 text-xs flex items-center gap-1.5';
                const icon = label.querySelector('i');
                if (icon) icon.className = 'w-4 h-4 text-rose-600';
            }
            if (catSelect) {
                catSelect.className = 'input-clean font-extrabold text-xs bg-white text-slate-900 border-rose-300 focus:ring-rose-500 w-full';
            }
            if (catDesc) {
                catDesc.className = 'text-[11px] text-rose-900 font-medium';
                catDesc.textContent = "Veuillez choisir obligatoirement le dispositif correspondant à votre projet.";
            }
        }
        if (window.lucide) window.lucide.createIcons();
    },

    onPoleSelectionChange() {
        const store = window.CCMVR.Store;
        const poleSelect = document.getElementById('dem-pole');
        const boxCat = document.getElementById('box-dem-categorie');
        const catSelect = document.getElementById('dem-categorie');
        const catDesc = document.getElementById('dem-categorie-desc');

        if (!poleSelect) return;
        const poleId = poleSelect.value;
        const poleObj = store.state.poles.find(p => p.id === poleId);
        const poleCode = poleObj ? poleObj.code : '';

        const categories = store.getPoleCategories(poleCode);

        if (categories && categories.length > 0) {
            if (boxCat) boxCat.classList.remove('hidden');
            if (catSelect) {
                catSelect.innerHTML = `
                    <option value="" disabled selected style="background:#fff;color:#64748b;">-- Sélectionnez obligatoirement un dispositif / programme --</option>
                    ${categories.map(c => `<option value="${c.id}" style="background:#fff;color:#0f172a;">${c.nom}</option>`).join('')}
                `;
                catSelect.value = '';
            }
            this.updateCategoryBoxStyle(false);
        } else {
            if (boxCat) boxCat.classList.add('hidden');
            if (catSelect) catSelect.innerHTML = '';
            if (catDesc) catDesc.textContent = '';
        }

        if (window.lucide) window.lucide.createIcons();
        const enfanceRedirect = document.getElementById('box-enfance-2027-redirect');
        const sportRedirect = document.getElementById('box-sport-2027-redirect');
        const natureSelected = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
        if (enfanceRedirect) {
            enfanceRedirect.classList.toggle('hidden', !(poleCode === 'ENFANCE' && natureSelected !== 'NATURE'));
        }
        if (sportRedirect) {
            sportRedirect.classList.toggle('hidden', !(poleCode === 'SPORT' && natureSelected !== 'NATURE'));
        }
        this.refreshDynamicCriteriaFields();
    },

    refreshDynamicCriteriaFields() {
        const poleSelect = document.getElementById('dem-pole');
        const target = document.getElementById('dem-dynamic-criteres');
        const boxCat = document.getElementById('box-dem-categorie');
        const catSelect = document.getElementById('dem-categorie');
        const catDesc = document.getElementById('dem-categorie-desc');
        if (!poleSelect || !target) return;
        const poleId = poleSelect.value;

        if (!poleId) {
            target.innerHTML = `<div class="col-span-full text-center text-slate-400 py-3 italic">Sélectionnez d'abord un pôle instructeur destinataire ci-dessus pour afficher ses critères spécifiques.</div>`;
            return;
        }

        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const poleObj = store.state.poles.find(p => p.id === poleId);
        const poleCode = poleObj ? poleObj.code : '';

        const categories = store.getPoleCategories(poleCode);

        // CAS AVEC CATÉGORIES / DISPOSITIFS CONFIGURÉS
        if (categories && categories.length > 0) {
            if (boxCat) boxCat.classList.remove('hidden');
            const selectedCatId = catSelect ? catSelect.value : '';

            if (!selectedCatId || !categories.some(c => c.id === selectedCatId)) {
                this.updateCategoryBoxStyle(false);
                target.innerHTML = `
                    <div class="col-span-full p-4 rounded-xl bg-rose-50 border-2 border-rose-200 text-rose-900 text-xs flex items-center gap-3">
                        <i data-lucide="alert-circle" class="w-5 h-5 text-rose-600 shrink-0"></i>
                        <div>
                            <strong class="font-extrabold block">Sélection obligatoire requise ci-dessus</strong>
                            <span class="text-rose-800 text-[11px]">Veuillez sélectionner le dispositif ou programme sollicité dans l'encart rouge ci-dessus pour afficher la grille de critères correspondante.</span>
                        </div>
                    </div>
                `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            this.updateCategoryBoxStyle(true);
            const activeCat = categories.find(c => c.id === selectedCatId) || categories[0];
            if (catDesc) catDesc.textContent = activeCat.description || '';

            // Si le dispositif est en mode sans calcul ou sans volets
            if (activeCat.mode_calcul === 'SANS_CALCUL' || !activeCat.volets || activeCat.volets.length === 0) {
                target.innerHTML = `
                    <div class="col-span-full p-4 rounded-xl bg-orange-50/60 border border-orange-200 text-slate-700 text-xs space-y-1">
                        <div class="font-extrabold text-orange-950 flex items-center gap-1.5">
                            <i data-lucide="info" class="w-4 h-4 text-orange-600"></i>
                            Dispositif : ${activeCat.nom}
                        </div>
                        <p class="text-[11px] text-slate-600">Ce dispositif ne requiert aucun indicateur d'activité chiffré préalable. Renseignez simplement l'intitulé et la motivation détaillée de votre projet ci-dessus.</p>
                    </div>
                `;
                if (window.lucide) window.lucide.createIcons();
                return;
            }

            // Affichage des volets et critères de la catégorie sélectionnée
            const draftJustifs = store.getJustificatifsForDossier(this.currentDraftDossierId || 'draft');
            const voletsHtml = activeCat.volets.map(v => {
                const justifForVolet = draftJustifs.find(j => j.volet_id === v.id);

                const criteresHtml = (v.criteres || []).map(c => {
                    let inputEl = '';
                    if (c.type === 'select') {
                        const opts = c.options || [];
                        inputEl = `
                            <select data-crit-code="${c.code}" data-crit-id="${c.id || c.code}" data-crit-type="select" onchange="CCMVR.App.recalcAssoScoringGrid()" class="input-clean dyn-crit-input font-semibold text-xs">
                                ${opts.map(o => `<option value="${o.value}" style="background:#fff;color:#0f172a;">${o.label}</option>`).join('')}
                            </select>
                        `;
                    } else if (c.type === 'boolean') {
                        inputEl = `
                            <div class="flex items-center gap-2 pt-1">
                                <label class="relative inline-flex items-center cursor-pointer">
                                    <input type="checkbox" data-crit-code="${c.code}" data-crit-id="${c.id || c.code}" data-crit-type="boolean" onchange="CCMVR.App.recalcAssoScoringGrid()" class="sr-only peer dyn-crit-input">
                                    <div class="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-orange-600"></div>
                                    <span class="ml-2 text-xs font-bold text-slate-700">OUI (${c.points !== undefined ? c.points : 10} pts)</span>
                                </label>
                            </div>
                        `;
                    } else if (c.type === 'currency') {
                        inputEl = `
                            <div class="flex items-center gap-2">
                                <input type="number" step="10" min="0" data-crit-code="${c.code}" data-crit-id="${c.id || c.code}" data-crit-type="currency" value="" placeholder="0" oninput="CCMVR.App.recalcAssoScoringGrid()" class="input-clean font-mono-code text-xs font-bold text-indigo-700 dyn-crit-input"/>
                                <span class="text-xs font-extrabold text-slate-600">€ TTC</span>
                            </div>
                        `;
                    } else {
                        const maxAttr = c.plafond ? `max="${c.plafond}"` : '';
                        const minAttr = c.plancher ? `min="0"` : `min="0"`;
                        inputEl = `
                            <div class="flex items-center gap-2">
                                <input type="number" ${minAttr} ${maxAttr} data-crit-code="${c.code}" data-crit-id="${c.id || c.code}" data-crit-type="number" value="" placeholder="0" oninput="CCMVR.App.recalcAssoScoringGrid()" class="input-clean font-mono-code text-xs font-bold text-slate-900 dyn-crit-input"/>
                                ${c.unite ? `<span class="text-[11px] font-semibold text-slate-500 whitespace-nowrap">${c.unite}</span>` : ''}
                            </div>
                        `;
                    }

                    return `
                        <div class="p-3 bg-white rounded-xl border border-slate-200 hover:border-orange-200 transition space-y-1 shadow-2xs">
                            <div class="flex items-baseline justify-between gap-2">
                                <label class="block font-extrabold text-slate-900 text-xs leading-snug">${c.libelle}</label>
                                ${c.points !== undefined && c.type !== 'boolean' ? `<span class="text-[10px] font-black uppercase text-orange-600 bg-orange-50 px-2 py-0.5 rounded border border-orange-200 shrink-0">${c.points} pt${c.points > 1 ? 's' : ''}</span>` : ''}
                            </div>
                            ${inputEl}
                            <div class="text-[10px] text-slate-500 italic">${c.aide || ''}</div>
                        </div>
                    `;
                }).join('');

                const justifHtml = v.justificatif_requis ? `
                    <div class="p-3.5 bg-gradient-to-r from-amber-50/70 to-orange-50/70 border border-amber-200/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div class="space-y-0.5">
                            <div class="flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                                <i data-lucide="paperclip" class="w-3.5 h-3.5 text-amber-700"></i>
                                Justificatif requis pour ce volet :
                            </div>
                            <div class="text-[11px] text-amber-900 font-medium">${v.justificatif_label}</div>
                        </div>
                        <div id="box-justif-${v.id}" class="shrink-0">
                            ${justifForVolet ? `
                                <div class="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-emerald-300 shadow-2xs">
                                    <span class="text-xs font-bold text-emerald-800 flex items-center gap-1">
                                        <i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-600"></i>
                                        ${window.CCMVR.escapeHtml(justifForVolet.nom_fichier)}
                                    </span>
                                    <button type="button" onclick="CCMVR.App.openDocumentPreviewModal({ title: '${window.CCMVR.escapeHtml(justifForVolet.nom_fichier).replace(/'/g, "\\'")}', url: '${(justifForVolet.url || '').replace(/'/g, "\\'")}', storagePath: '${(justifForVolet.storage_path || '').replace(/'/g, "\\'")}', date: '${new Date(justifForVolet.date_depot).toLocaleDateString()}', type: 'Justificatif Volet', source: 'Dépôt Association' })" class="p-1 text-slate-500 hover:text-blue-600" title="Aperçu">
                                        <i data-lucide="eye" class="w-3.5 h-3.5"></i>
                                    </button>
                                    <button type="button" onclick="CCMVR.App.handleRemoveJustificatif('${justifForVolet.id}', '${v.id}')" class="p-1 text-slate-400 hover:text-rose-600" title="Remplacer la pièce">
                                        <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                    </button>
                                </div>
                            ` : `
                                <label class="cursor-pointer px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition shadow-2xs">
                                    <i data-lucide="upload-cloud" class="w-4 h-4"></i>
                                    <span>Déposer le justificatif (PDF ou photo)</span>
                                    <input type="file" accept=".pdf,.jpg,.jpeg,.png" class="hidden" onchange="CCMVR.App.handleJustificatifUpload(this, '${v.id}', '${v.numero}')"/>
                                </label>
                            `}
                        </div>
                    </div>
                ` : '';

                return `
                    <div class="col-span-full border border-orange-200 rounded-2xl bg-orange-50/20 overflow-hidden shadow-2xs space-y-3 p-4">
                        <div class="flex items-center justify-between border-b border-orange-200 pb-2 flex-wrap gap-2">
                            <div>
                                <span class="text-[10px] font-black uppercase text-orange-700 bg-orange-100 px-2 py-0.5 rounded">Volet ${v.numero}</span>
                                <h3 class="text-xs font-black text-slate-900 inline ml-2">${v.titre}</h3>
                                ${v.description ? `<p class="text-[11px] text-slate-500 mt-0.5">${v.description}</p>` : ''}
                            </div>
                            <span id="subtotal-badge-${v.id}" class="text-xs font-mono-code font-bold text-orange-700 bg-white px-2.5 py-1 rounded-lg border border-orange-200">0 pt</span>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            ${criteresHtml}
                        </div>
                        ${justifHtml}
                    </div>
                `;
            }).join('');

            target.innerHTML = `
                <div class="col-span-full space-y-4">
                    <div class="p-4 bg-gradient-to-r from-orange-950 via-slate-900 to-slate-900 text-white rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
                        <div>
                            <span class="text-[10px] font-extrabold uppercase tracking-wider text-orange-300">
                                Dispositif sélectionné : ${activeCat.nom}
                            </span>
                            <h3 class="text-sm font-black text-white mt-0.5">Grille d'Évaluation & Barème du Dispositif</h3>
                            <p class="text-[11px] text-orange-200">Renseignez les indicateurs demandés pour ce dispositif.</p>
                        </div>
                        <div class="flex items-center gap-3 shrink-0">
                            <div class="text-right">
                                <span class="text-[10px] text-orange-200 block">Aide théorique :</span>
                                <span id="score-live-total" class="font-mono-code text-lg font-black text-orange-400">0,00 €</span>
                            </div>
                            <button type="button" onclick="CCMVR.App.applyCalculatedSubventionToDemand()" class="px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-xs rounded-xl transition shadow-sm flex items-center gap-1.5" title="Reporter le calcul officiel">
                                <i data-lucide="check" class="w-4 h-4"></i> Reporter au montant
                            </button>
                        </div>
                    </div>
                    ${voletsHtml}
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            this.recalcAssoScoringGrid();
            return;
        }

        // Si AUCUNE catégorie configurée pour ce pôle
        if (boxCat) boxCat.classList.add('hidden');
        const criteres = store.state.criteres_metiers.filter(c => c.pole_id === poleId);
        if (criteres.length === 0) {
            target.innerHTML = `<div class="col-span-full p-4 text-center text-slate-400 italic bg-white rounded-xl border border-slate-200 text-xs">Aucun indicateur d'activité spécifique requis pour ce pôle. Vous pouvez passer directement à l'étape suivante.</div>`;
            return;
        }

        target.innerHTML = criteres.map(c => `
            <div class="p-3.5 bg-white rounded-xl border border-slate-200 space-y-1">
                <label class="block font-bold text-slate-800 text-xs">${c.libelle}</label>
                <input type="number" min="0" data-crit-id="${c.id}" data-crit-type="number" class="input-clean font-mono-code text-xs font-bold text-slate-900 dyn-crit-input" placeholder="0"/>
                <div class="text-[10px] text-slate-500">${c.aide_saisie || ''}</div>
            </div>
        `).join('');
        if (window.lucide) window.lucide.createIcons();
    },

    recalcAssoScoringGrid() {
        const fin = window.CCMVR.FinanceEngine;
        const store = window.CCMVR.Store;
        const poleSelect = document.getElementById('dem-pole');
        const poleId = poleSelect?.value;
        const poleObj = store.state.poles.find(p => p.id === poleId);
        const poleCode = poleObj ? poleObj.code : '';
        const catSelect = document.getElementById('dem-categorie');
        const catId = catSelect && !document.getElementById('box-dem-categorie')?.classList.contains('hidden') ? catSelect.value : null;
        const activeCategory = store.getPoleCategory(poleCode, catId);

        const inputs = document.querySelectorAll('.dyn-crit-input');
        const answers = {};
        inputs.forEach(inp => {
            const code = inp.getAttribute('data-crit-code');
            const type = inp.getAttribute('data-crit-type');
            if (!code) return;
            if (type === 'boolean') {
                answers[code] = inp.checked || inp.value === 'true';
            } else if (type === 'number' || type === 'currency') {
                answers[code] = parseFloat(inp.value) || 0;
            } else {
                answers[code] = inp.value;
            }
        });

        const res = fin.evaluatePoleDossier(poleCode, answers, activeCategory);

        // Mise à jour des sous-totaux par volet
        if (res.volets_breakdown) {
            res.volets_breakdown.forEach(v => {
                const badge = document.getElementById(`subtotal-badge-${v.id}`);
                if (badge) {
                    let txt = `${v.points} pt${v.points > 1 ? 's' : ''}`;
                    if (v.aides_euros > 0) txt += ` + ${fin.formatCurrency(v.aides_euros)}`;
                    badge.textContent = txt;
                }
            });
        }

        // Mise à jour du bandeau flottant
        const ptsEl = document.getElementById('score-live-points');
        const aidesEl = document.getElementById('score-live-aides');
        const totEl = document.getElementById('score-live-total');

        if (ptsEl) ptsEl.textContent = res.total_points;
        if (aidesEl) aidesEl.textContent = `(+ ${fin.formatCurrency(res.total_aides_directes_euros)} d'aides directes)`;
        if (totEl) totEl.textContent = fin.formatCurrency(res.subvention_totale);

        window.CCMVR._lastCalculatedSubvention = res;
    },

    // Reporter automatiquement le montant calculé dans la case de demande officielle
    applyCalculatedSubventionToDemand() {
        const last = window.CCMVR._lastCalculatedSubvention;
        const montantInput = document.getElementById('dem-montant');
        if (last && montantInput) {
            montantInput.value = Math.round(last.subvention_totale);
            this.onDemandeMontantChange();
            this.toast(`Montant de ${window.CCMVR.FinanceEngine.formatCurrency(last.subvention_totale)} reporté dans votre demande !`);
            document.getElementById('dem-montant')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    },

    _captureCriteriaValues() {
        const saved = {};
        document.querySelectorAll('.dyn-crit-input').forEach(inp => {
            const key = inp.getAttribute('data-crit-code') || inp.getAttribute('data-crit-id');
            if (!key) return;
            saved[key] = inp.type === 'checkbox' ? { checked: inp.checked } : { value: inp.value };
        });
        return saved;
    },

    _restoreCriteriaValues(saved) {
        if (!saved) return;
        document.querySelectorAll('.dyn-crit-input').forEach(inp => {
            const key = inp.getAttribute('data-crit-code') || inp.getAttribute('data-crit-id');
            if (!key || !(key in saved)) return;
            if (inp.type === 'checkbox') inp.checked = Boolean(saved[key].checked);
            else if (saved[key].value !== undefined) inp.value = saved[key].value;
        });
    },

    // Téléversement d'un justificatif pour un volet de la grille
    async handleJustificatifUpload(inputEl, voletId, voletNumero) {
        const file = inputEl.files && inputEl.files[0];
        if (!file) return;

        const store = window.CCMVR.Store;
        const savedCriteria = this._captureCriteriaValues();
        try {
            await store.uploadJustificatifFile(file, {
                dossierId: this.currentDraftDossierId || 'draft',
                structureId: store.activeStructureId,
                voletId: voletId
            });

            this.toast(`Justificatif "${file.name}" téléversé avec succès !`);
            this.refreshDynamicCriteriaFields();
            this._restoreCriteriaValues(savedCriteria);
            this.recalcAssoScoringGrid();
        } catch(err) {
            this.toast('Erreur téléversement : ' + err.message, 'error');
        }
    },

    // Suppression / Remplacement d'un justificatif
    async handleRemoveJustificatif(justifId, voletId) {
        const savedCriteria = this._captureCriteriaValues();
        await window.CCMVR.Store.deleteJustificatifFile(justifId);
        this.toast('Justificatif retiré.');
        this.refreshDynamicCriteriaFields();
        this._restoreCriteriaValues(savedCriteria);
        this.recalcAssoScoringGrid();
    },

    getActiveFormBudgetPayload() {
        const store = window.CCMVR.Store;
        const nature = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
        const montantDem = nature === 'NATURE' ? 0 : (parseFloat(document.getElementById('dem-montant')?.value) || 0);
        const cumulAnnee = this._getProjectedCumulAnnuel(store, montantDem);

        if (nature === 'NATURE') {
            return {
                budget_type_choice: 'NATURE',
                is_action_global: true,
                subvention_ccmvr_demandee: 0,
                total_charges: 0,
                total_produits: 0,
                total_charges_association: 0,
                total_produits_association: 0,
                tresorerie_banque: 0,
                tresorerie_active: 0,
                fonds_propres_reserves: 0,
                reserves_associatives: 0
            };
        }

        if (cumulAnnee < 23000) {
            const choice = document.querySelector('input[name="dem-budget-choice"]:checked')?.value || 'GLOBAL';
            const isActionGlobal = choice === 'GLOBAL';
            const totalCharges = parseFloat(document.getElementById('simp-total-charges')?.value) || (parseFloat(document.getElementById('simp-action-charges')?.value) || 0) + (parseFloat(document.getElementById('simp-structure-charges')?.value) || 0);
            const actionCharges = totalCharges;
            const structureCharges = 0;

            const ccmvrSubv = montantDem;
            const autresSubv = parseFloat(document.getElementById('simp-recette-autres-subv')?.value) || 0;
            const recettesPropres = parseFloat(document.getElementById('simp-recette-propres')?.value) || 0;
            const autofin = parseFloat(document.getElementById('simp-recette-autofin')?.value) || 0;
            // PCG ANC 2018-06 : l'apport sur réserves n'est pas un produit d'exploitation classe 7
            const totalProduitsClasse7 = ccmvrSubv + autresSubv + recettesPropres;

            const tresoSimp = parseFloat(document.getElementById('simp-treso')?.value) || 0;
            const reservesSimp = parseFloat(document.getElementById('simp-reserves')?.value) || 0;

            return {
                budget_type_choice: choice,
                is_action_global: isActionGlobal,
                action_charges_specifiques: actionCharges,
                charges_structure_generales: structureCharges,
                total_charges_association: totalCharges,
                total_charges: totalCharges,
                achats_charges_externes: totalCharges,
                charges_personnel: 0,
                autres_charges: structureCharges,
                dotations_amortissements: 0,
                subvention_ccmvr_demandee: ccmvrSubv,
                subventions_autres: autresSubv,
                cotisations: 0,
                recettes_activites: recettesPropres,
                apport_fonds_propres: autofin,
                total_produits_association: totalProduitsClasse7,
                total_produits: totalProduitsClasse7,
                tresorerie_banque: tresoSimp,
                tresorerie_active: tresoSimp,
                fonds_propres_reserves: reservesSimp,
                reserves_associatives: reservesSimp,
                dettes_court_terme: 0,
                actif_immobilise: 0,
                creances_recevoir: autresSubv
            };
        }

        const achats = (parseFloat(document.getElementById('bud-achats')?.value) || 0) + (parseFloat(document.getElementById('bud-services-ext')?.value) || 0);
        const personnel = parseFloat(document.getElementById('bud-personnel')?.value) || 0;
        const etp = parseFloat(document.getElementById('bud-etp')?.value) || 0;
        const autresCharges = parseFloat(document.getElementById('bud-autres-charges')?.value) || 0;
        const dotations = parseFloat(document.getElementById('bud-dotations')?.value) || 0;
        const cotisations = parseFloat(document.getElementById('bud-cotisations')?.value) || 0;
        const recettes = (parseFloat(document.getElementById('bud-recettes')?.value) || 0)
            + (parseFloat(document.getElementById('bud-sponsoring')?.value) || 0)
            + (parseFloat(document.getElementById('bud-prod-fin')?.value) || 0);
        const subvAutres = parseFloat(document.getElementById('bud-subv-autres')?.value) || 0;
        const treso = parseFloat(document.getElementById('bud-treso')?.value) || 0;
        const reserves = parseFloat(document.getElementById('bud-reserves')?.value) || 0;
        const dettes = parseFloat(document.getElementById('bud-dettes')?.value) || 0;
        const immo = parseFloat(document.getElementById('bud-immo')?.value) || 0;
        const creances = parseFloat(document.getElementById('bud-creances')?.value) || 0;
        const benevolat = parseFloat(document.getElementById('bud-benevolat')?.value) || 0;

        return {
            achats_charges_externes: achats,
            charges_personnel: personnel,
            effectif_etp: etp,
            autres_charges: autresCharges,
            dotations_amortissements: dotations,
            cotisations,
            recettes_activites: recettes,
            subventions_autres: subvAutres,
            subvention_ccmvr_demandee: montantDem,
            tresorerie_banque: treso,
            fonds_propres_reserves: reserves,
            dettes_court_terme: dettes,
            actif_immobilise: immo,
            actif_circulant: treso + creances,
            valorisation_benevolat: benevolat
        };
    },

    recalcLiveFormRatios() {
        const fin = window.CCMVR.FinanceEngine;
        const payload = this.getActiveFormBudgetPayload();
        const r = fin.calculateFinancialRatios(payload);

        // Mise à jour des totaux dynamiques du Plan de Financement (< 23 000 €)
        const montantDem = parseFloat(document.getElementById('dem-montant')?.value) || 0;
        const ccmvrInp = document.getElementById('simp-recette-ccmvr');
        if (ccmvrInp && ccmvrInp.value != montantDem) ccmvrInp.value = montantDem;

        const totDep = parseFloat(document.getElementById('simp-total-charges')?.value) || (parseFloat(document.getElementById('simp-action-charges')?.value) || 0) + (parseFloat(document.getElementById('simp-structure-charges')?.value) || 0);
        const lblDep = document.getElementById('lbl-total-depenses');
        if (lblDep) lblDep.textContent = fin.formatCurrency(totDep);

        const autresSubv = parseFloat(document.getElementById('simp-recette-autres-subv')?.value) || 0;
        const recPropres = parseFloat(document.getElementById('simp-recette-propres')?.value) || 0;
        const autoFin = parseFloat(document.getElementById('simp-recette-autofin')?.value) || 0;
        const totRec = montantDem + autresSubv + recPropres + autoFin;
        const lblRec = document.getElementById('lbl-total-recettes');
        if (lblRec) lblRec.textContent = fin.formatCurrency(totRec);

        const boxEq = document.getElementById('box-equilibre-budget');
        if (boxEq) {
            const diff = totRec - totDep;
            if (totDep > 0 && Math.abs(diff) < 0.01) {
                boxEq.className = 'p-3 rounded-xl border text-xs flex items-center justify-between bg-emerald-50 border-emerald-200 text-emerald-900';
                boxEq.innerHTML = `
                    <div class="flex items-center gap-2 font-bold">
                        <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
                        <span>✓ Plan de financement rigoureusement équilibré (Solde : 0,00 €)</span>
                    </div>
                    <span class="font-mono-code font-extrabold text-xs text-emerald-700">${fin.formatCurrency(totRec)}</span>
                `;
            } else if (totDep > 0 || totRec > 0) {
                boxEq.className = 'p-3 rounded-xl border text-xs flex items-center justify-between bg-amber-50 border-amber-200 text-amber-900';
                boxEq.innerHTML = `
                    <div class="flex items-center gap-2 font-bold">
                        <i data-lucide="scale" class="w-4 h-4 text-amber-600"></i>
                        <span>Écart prévisionnel : ${diff > 0 ? 'Excédent de +' + fin.formatCurrency(diff) : 'Déficit de ' + fin.formatCurrency(diff)} (Dépenses : ${fin.formatCurrency(totDep)} • Financements : ${fin.formatCurrency(totRec)})</span>
                    </div>
                    <span class="text-[10px] font-bold text-amber-800">Ajustez les charges ou cofinancements</span>
                `;
            } else {
                boxEq.className = 'p-3 rounded-xl border text-xs flex items-center justify-between bg-slate-50 border-slate-200 text-slate-500';
                boxEq.innerHTML = `
                    <span class="italic">Renseignez les dépenses et financements pour évaluer l'équilibre du projet.</span>
                `;
            }
            if (window.lucide) window.lucide.createIcons();
        }

        // Calcul et affichage de la balance globale PCG (≥ 23 000 €)
        const pcgAchats = (parseFloat(document.getElementById('bud-achats')?.value) || 0) + (parseFloat(document.getElementById('bud-services-ext')?.value) || 0);
        const pcgPersonnel = parseFloat(document.getElementById('bud-personnel')?.value) || 0;
        const pcgAutresCh = parseFloat(document.getElementById('bud-autres-charges')?.value) || 0;
        const pcgDotations = parseFloat(document.getElementById('bud-dotations')?.value) || 0;
        const pcgTotalCharges = pcgAchats + pcgPersonnel + pcgAutresCh + pcgDotations;

        const pcgCotis = parseFloat(document.getElementById('bud-cotisations')?.value) || 0;
        const pcgRecettes = parseFloat(document.getElementById('bud-recettes')?.value) || 0;
        const pcgSponsoring = parseFloat(document.getElementById('bud-sponsoring')?.value) || 0;
        const pcgSubvAutres = parseFloat(document.getElementById('bud-subv-autres')?.value) || 0;
        const pcgProdFin = parseFloat(document.getElementById('bud-prod-fin')?.value) || 0;
        const pcgTotalProduits = montantDem + pcgCotis + pcgRecettes + pcgSponsoring + pcgSubvAutres + pcgProdFin;

        const lblPcgCh = document.getElementById('lbl-pcg-total-charges');
        if (lblPcgCh) lblPcgCh.textContent = fin.formatCurrency(pcgTotalCharges);
        const lblPcgPr = document.getElementById('lbl-pcg-total-produits');
        if (lblPcgPr) lblPcgPr.textContent = fin.formatCurrency(pcgTotalProduits);

        const boxPcgEq = document.getElementById('box-pcg-equilibre-budget');
        if (boxPcgEq) {
            const diffPcg = pcgTotalProduits - pcgTotalCharges;
            if (pcgTotalCharges > 0 && Math.abs(diffPcg) < 0.01) {
                boxPcgEq.className = 'p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-emerald-50 border-emerald-300 text-emerald-900';
                boxPcgEq.innerHTML = `
                    <div class="flex items-center gap-2 font-bold">
                        <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
                        <span>✓ Budget PCG Asso rigoureusement équilibré (Solde : 0,00 €)</span>
                    </div>
                    <span class="font-mono-code font-extrabold text-xs text-emerald-700">${fin.formatCurrency(pcgTotalProduits)}</span>
                `;
            } else if (pcgTotalCharges > 0 || pcgTotalProduits > 0) {
                boxPcgEq.className = 'p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-amber-50 border-amber-300 text-amber-900';
                boxPcgEq.innerHTML = `
                    <div class="flex items-center gap-2 font-bold">
                        <i data-lucide="scale" class="w-4 h-4 text-amber-600"></i>
                        <span>Balance d'exploitation PCG : ${diffPcg > 0 ? 'Excédent de +' + fin.formatCurrency(diffPcg) : 'Déficit de ' + fin.formatCurrency(diffPcg)} (Charges : ${fin.formatCurrency(pcgTotalCharges)} • Produits : ${fin.formatCurrency(pcgTotalProduits)})</span>
                    </div>
                    <span class="text-[10px] font-bold text-amber-800">${diffPcg > 0 ? 'Excédent prévisionnel' : 'Déficit à équilibrer'}</span>
                `;
            } else {
                boxPcgEq.className = 'p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-slate-50 border-slate-200 text-slate-500';
                boxPcgEq.innerHTML = `<span class="italic">Renseignez les comptes pour évaluer l'équilibre du projet en temps réel.</span>`;
            }
        }

        const box = document.getElementById('live-ratios-summary');
        if (!box) return;
        box.innerHTML = `
            <div>
                <span class="text-slate-400 block text-[11px]">Total Budget Charges / Produits</span>
                <strong class="font-mono-code text-sm">${fin.formatCurrency(r.total_charges)} / ${fin.formatCurrency(r.total_produits)}</strong>
            </div>
            <div>
                <span class="text-slate-400 block text-[11px]">Fonds de Roulement (FRNG)</span>
                <strong class="font-mono-code text-sm text-emerald-400">${fin.formatCurrency(r.frng_calcule)}</strong>
            </div>
            <div>
                <span class="text-slate-400 block text-[11px]">Autonomie Trésorerie</span>
                <strong class="font-mono-code text-sm ${r.tresorerie_mois_charges >= 12 ? 'text-amber-400' : 'text-blue-300'}">${r.tresorerie_mois_charges.toFixed(1)} mois de charges</strong>
            </div>
            <div>
                <span class="text-slate-400 block text-[11px]">Capacité Autofinancement (CAF)</span>
                <strong class="font-mono-code text-sm">${fin.formatCurrency(r.caf_calculee)}</strong>
            </div>
            <div>
                <span class="text-slate-400 block text-[11px]">Taux Dépendance CCMVR</span>
                <strong class="font-mono-code text-sm ${r.taux_dependance_ccmvr >= 70 ? 'text-amber-400' : 'text-white'}">${r.taux_dependance_ccmvr.toFixed(1)} %</strong>
            </div>
        `;
        this.applyFormVisualFeedback();
    },

    async handleSubmitGrantApplication(e, isDraft = false) {
        if (e && e.preventDefault) e.preventDefault();
        const store = window.CCMVR.Store;
        if (!store.hasAssoPermission('edit_dossiers')) {
            this.toast('Votre compte secondaire est en lecture seule pour la saisie des demandes.', 'warning');
            return;
        }
        if (!isDraft && !store.hasAssoPermission('submit_dossiers')) {
            this.toast('Seul le compte principal (ou un compte habilité) peut transmettre définitivement la demande. Enregistrez-la en brouillon.', 'warning');
            return;
        }
        const fin = window.CCMVR.FinanceEngine;
        const poleSelect = document.getElementById('dem-pole');
        const poleId = poleSelect?.value || null;
        if (!poleId) {
            this.toast('Veuillez sélectionner le pôle instructeur destinataire (même pour enregistrer un brouillon).', 'warning');
            this.goToDemandeStep(1);
            poleSelect?.focus();
            return;
        }
        let intitule = (document.getElementById('dem-intitule')?.value || '').trim();
        if (isDraft && !intitule) intitule = 'Brouillon de demande en cours';
        const natureDemande = document.querySelector('input[name="dem-nature"]:checked')?.value || 'MONETAIRE';
        const selectedNatureCat = document.querySelector('input[name="nat-cat-choice"]:checked')?.value || 'MINIBUS';
        const natureCats = [selectedNatureCat];
        const natureDetails = (document.getElementById('dem-nature-details')?.value || '').trim();
        const motivation = (document.getElementById('dem-motivation')?.value || '').trim();
        const montantDem = natureDemande === 'NATURE' ? 0 : (parseFloat(document.getElementById('dem-montant')?.value) || 0);

        // Validation stricte uniquement si transmission définitive (non brouillon)
        if (!isDraft) {
            if (!poleId) {
                this.toast('Veuillez sélectionner le pôle instructeur destinataire.', 'warning');
                this.goToDemandeStep(1);
                poleSelect?.focus();
                return;
            }
            if (!intitule) {
                this.toast('Veuillez renseigner un intitulé de projet avant de continuer.', 'warning');
                this.goToDemandeStep(1);
                document.getElementById('dem-intitule')?.focus();
                return;
            }
            if (natureDemande !== 'NATURE' && (isNaN(montantDem) || montantDem <= 0)) {
                this.toast('Veuillez saisir un montant de subvention supérieur à 0 €.', 'warning');
                this.goToDemandeStep(1);
                document.getElementById('dem-montant')?.focus();
                return;
            }

            const cerCheck = document.getElementById('dem-cer-check');
            if (cerCheck && !cerCheck.checked) {
                this.toast('Veuillez certifier sur l’honneur le respect du Contrat d’Engagement Républicain (CER) pour déposer votre demande.', 'warning');
                this.goToDemandeStep(3);
                cerCheck.focus();
                return;
            }
        }

        // Obligation stricte d'IBAN valide pour toute demande financière définitive (hors 100% nature et hors brouillon)
        if (!isDraft && natureDemande !== 'NATURE') {
            const curStruct = store.getCurrentStructure();
            const ibanCheck = curStruct?.iban ? fin.validateIBAN(curStruct.iban) : { valid: false };
            if (!ibanCheck.valid) {
                this.toast('Un IBAN valide est obligatoire sur votre Fiche Tiers pour déposer une demande de subvention financière.', 'error');
                return;
            }
        }

        const catSelect = document.getElementById('dem-categorie');
        const boxCat = document.getElementById('box-dem-categorie');
        if (!isDraft && boxCat && !boxCat.classList.contains('hidden')) {
            if (!catSelect || !catSelect.value) {
                this.toast('Veuillez obligatoirement sélectionner le dispositif ou programme sollicité auprès du Pôle.', 'warning');
                this.goToDemandeStep(1);
                catSelect?.focus();
                return;
            }
        }
        const categorieId = (catSelect && boxCat && !boxCat.classList.contains('hidden')) ? catSelect.value : null;
        const categorieNom = (catSelect && boxCat && !boxCat.classList.contains('hidden')) ? (catSelect.options[catSelect.selectedIndex]?.text || null) : null;

        const critInputs = document.querySelectorAll('.dyn-crit-input');
        const critValues = Array.from(critInputs).map(inp => {
            const cCode = inp.getAttribute('data-crit-code') || inp.getAttribute('data-crit-id');
            const cId = inp.getAttribute('data-crit-id') || cCode;
            const cType = inp.getAttribute('data-crit-type');
            return {
                critere_id: cId,
                critere_code: cCode,
                code_variable: cCode,
                valeur_numerique: (cType === 'number' || cType === 'currency') ? (parseFloat(inp.value) || 0) : (cType === 'select' && !isNaN(parseFloat(inp.value)) ? parseFloat(inp.value) : null),
                valeur_booleenne: cType === 'boolean' ? Boolean(inp.checked) : null,
                valeur_texte: (cType === 'text' || (cType === 'select' && isNaN(parseFloat(inp.value)))) ? inp.value : (inp.value || null)
            };
        });

        const budgetPayload = this.getActiveFormBudgetPayload();

        const selectedSigId = document.getElementById('dem-signataire-select')?.value;
        const signataires = store.getSignatairesHabilites(store.activeStructureId);
        const selectedSig = signataires.find(s => s.id === selectedSigId) || signataires[0];

        try {
            const saved = await store.submitGrantApplication({
                dossierPayload: {
                    id: this.currentDraftDossierId || null,
                    structure_id: store.activeStructureId,
                    pole_id: poleId,
                    annee: store.activeMillesime,
                    intitule_projet: intitule,
                    nature_demande: natureDemande,
                    nature_categories: natureCats,
                    nature_details: natureDetails,
                    montant_demande: montantDem,
                    statut_workflow: isDraft ? 'BROUILLON' : 'DEPOSE',
                    description_projet: motivation,
                    motivation_demande: motivation,
                    categorie_id: categorieId,
                    categorie_nom: categorieNom,
                    signataire_nom: selectedSig ? `${selectedSig.prenom} ${selectedSig.nom}` : '',
                    signataire_fonction: selectedSig ? selectedSig.fonction : ''
                },
                budgetPayload,
                criteresValues: critValues
            });
            this.currentDraftDossierId = null;
            this._demandeDirty = false;

            // Rattachement des justificatifs déposés en brouillon au nouveau dossier
            try {
                const allJustifs = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
                let updatedJustifs = false;
                allJustifs.forEach(j => {
                    if (j.dossier_id === 'draft') {
                        j.dossier_id = saved.id;
                        updatedJustifs = true;
                    }
                });
                if (updatedJustifs) {
                    localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(allJustifs));
                }
            } catch(e){}

            if (isDraft) {
                this.toast('Demande enregistrée en brouillon. Vous pourrez la reprendre à tout moment.', 'success');
            } else {
                this.toast(`Demande #${saved.code_hex} (${natureDemande === 'NATURE' ? 'Concours en Nature' : (natureDemande === 'MIXTE' ? 'Demande Mixte' : 'Subvention Monétaire')}) transmise définitivement au pôle instructeur !`, 'success');
            }
            this.switchTab('asso_conventions');
        } catch (err) {
            this.toast('Erreur dépôt : ' + err.message, 'error');
        }
    },

    // ==========================================================================
    // CHOIX BUDGET & GESTION DES BROUILLONS
    // ==========================================================================

    selectBudgetType(type) {
        const radio = document.querySelector(`input[name="dem-budget-choice"][value="${type}"]`);
        if (radio) radio.checked = true;

        const cardGlobal = document.getElementById('card-choice-global');
        const cardSpecific = document.getElementById('card-choice-specific');
        const boxChoice = document.getElementById('box-budget-type-choice');
        const badgeStatus = document.getElementById('badge-choice-status');
        const lblCharges = document.getElementById('lbl-action-charges');

        if (boxChoice) {
            boxChoice.classList.remove('border-rose-300', 'bg-rose-50/60');
            boxChoice.classList.add('border-emerald-300', 'bg-emerald-50/20');
        }
        if (badgeStatus) {
            badgeStatus.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300';
            badgeStatus.textContent = '✓ Choix validé';
        }

        if (type === 'GLOBAL') {
            if (cardGlobal) cardGlobal.className = 'cursor-pointer p-4 rounded-xl border-2 border-blue-600 bg-blue-50/60 ring-2 ring-blue-500 shadow-sm transition flex flex-col justify-between space-y-2';
            if (cardSpecific) cardSpecific.className = 'cursor-pointer p-4 rounded-xl border-2 border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 transition flex flex-col justify-between space-y-2 opacity-70';
            if (lblCharges) lblCharges.textContent = "Charges directes de fonctionnement global de l'association (€) *";
        } else {
            if (cardSpecific) cardSpecific.className = 'cursor-pointer p-4 rounded-xl border-2 border-blue-600 bg-blue-50/60 ring-2 ring-blue-500 shadow-sm transition flex flex-col justify-between space-y-2';
            if (cardGlobal) cardGlobal.className = 'cursor-pointer p-4 rounded-xl border-2 border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 transition flex flex-col justify-between space-y-2 opacity-70';
            if (lblCharges) lblCharges.textContent = "Charges prévisionnelles affectées à cette action / ce projet (€) *";
        }

        this.recalcLiveFormRatios();
        this.applyFormVisualFeedback();
    },

    handleSaveDraftDemande() {
        this.handleSubmitGrantApplication(null, true);
    },

    resumeDraftDemande(dossierId) {
        const store = window.CCMVR.Store;
        const d = store.getEnrichedDossiers().find(x => x.id === dossierId) || store.state.dossiers_subventions.find(x => x.id === dossierId);
        if (!d) return;

        this.currentDraftDossierId = dossierId;
        this.switchTab('asso_demande', { preserveDraft: true, force: true });

        setTimeout(() => {
            if (d.nature_demande) {
                this.selectNatureDemande(d.nature_demande);
            }
            if (Array.isArray(d.nature_categories) && d.nature_categories.length > 0) {
                const natCatRadio = document.querySelector(`input[name="nat-cat-choice"][value="${d.nature_categories[0]}"]`);
                if (natCatRadio) natCatRadio.checked = true;
            }
            if (d.nature_details) {
                const natDetEl = document.getElementById('dem-nature-details');
                if (natDetEl) natDetEl.value = d.nature_details;
            }
            if (d.pole_id) {
                const poleSelect = document.getElementById('dem-pole');
                if (poleSelect) {
                    poleSelect.value = d.pole_id;
                    this.onPoleSelectionChange();
                }
            }
            if (d.categorie_id) {
                const catSelect = document.getElementById('dem-categorie');
                if (catSelect) {
                    catSelect.value = d.categorie_id;
                    this.refreshDynamicCriteriaFields();
                }
            }
            if (d.valeurs && Array.isArray(d.valeurs)) {
                d.valeurs.forEach(v => {
                    const code = v.critere_code || v.code_variable || '';
                    const cid = v.critere_id || '';
                    const inputEl = (code ? document.querySelector(`.dyn-crit-input[data-crit-code="${code}"]`) : null)
                        || (cid ? document.querySelector(`.dyn-crit-input[data-crit-id="${cid}"]`) : null)
                        || document.getElementById(`crit-${code || cid}`);
                    if (inputEl) {
                        if (inputEl.type === 'checkbox') inputEl.checked = Boolean(v.valeur_booleenne);
                        else inputEl.value = v.valeur_numerique ?? v.valeur_texte ?? '';
                    }
                });
                this.recalcAssoScoringGrid();
            }
            if (d.intitule_projet) {
                const intituleEl = document.getElementById('dem-intitule');
                if (intituleEl) intituleEl.value = d.intitule_projet;
            }
            if (d.montant_demande !== undefined) {
                const montantEl = document.getElementById('dem-montant');
                if (montantEl) montantEl.value = d.montant_demande;
                this.onDemandeMontantChange();
            }
            if (d.description_projet || d.motivation_demande) {
                const motEl = document.getElementById('dem-motivation');
                if (motEl) motEl.value = d.description_projet || d.motivation_demande;
            }
            const b = d.budget || {};
            if (b.budget_type_choice) {
                this.selectBudgetType(b.budget_type_choice);
            }
            const setVal = (id, val) => {
                if (val === undefined || val === null) return;
                const el = document.getElementById(id);
                if (el) el.value = val;
            };
            setVal('simp-total-charges', b.total_charges || b.action_charges_specifiques);
            setVal('simp-action-charges', b.action_charges_specifiques);
            setVal('simp-structure-charges', b.charges_structure_generales);
            setVal('simp-recette-autres-subv', b.subventions_autres);
            setVal('simp-recette-propres', b.recettes_activites || b.cotisations);
            setVal('simp-recette-autofin', b.apport_fonds_propres);
            setVal('simp-treso', b.tresorerie_banque || b.tresorerie_active);
            setVal('simp-reserves', b.fonds_propres_reserves || b.reserves_associatives);
            // Restauration du budget analytique (>= 23 000 €)
            setVal('bud-achats', b.achats_charges_externes);
            setVal('bud-services-ext', b.services_exterieurs || 0);
            setVal('bud-personnel', b.charges_personnel);
            setVal('bud-etp', b.effectif_etp);
            setVal('bud-autres-charges', b.autres_charges);
            setVal('bud-dotations', b.dotations_amortissements);
            setVal('bud-cotisations', b.cotisations);
            setVal('bud-recettes', b.recettes_activites);
            setVal('bud-sponsoring', b.sponsoring || 0);
            setVal('bud-subv-autres', b.subventions_autres ?? b.subventions_publiques_total);
            setVal('bud-prod-fin', b.produits_financiers || 0);
            setVal('bud-treso', b.tresorerie_banque);
            setVal('bud-reserves', b.fonds_propres_reserves);
            setVal('bud-immo', b.actif_immobilise);
            setVal('bud-creances', b.actif_circulant ? Math.max(0, (b.actif_circulant || 0) - (b.tresorerie_banque || 0)) : b.creances_recevoir);
            setVal('bud-dettes', b.dettes_court_terme);
            setVal('bud-benevolat', b.valorisation_benevolat);

            this.recalcLiveFormRatios();
            this.toast(`Brouillon #${d.code_hex || ''} chargé. Vous pouvez poursuivre et finaliser votre demande.`, 'info');
        }, 50);
    },

    async deleteDraftDemande(dossierId) {
        if (!confirm('Voulez-vous vraiment supprimer ce brouillon de demande ? Cette action est irréversible.')) return;
        try {
            await window.CCMVR.Store.deleteDossierAndRelatedData(dossierId);
            this.toast('Brouillon supprimé avec succès.', 'success');
            this.renderMainView();
        } catch (err) {
            this.toast('Erreur lors de la suppression : ' + err.message, 'error');
        }
    },
};

// Export ES6 si utilisé via bundler/modules natifs
if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.AssoDemande;
}
