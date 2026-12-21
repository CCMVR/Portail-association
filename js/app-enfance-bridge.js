// ==============================================================================
// MODULE CCMVR: PONT D'INTÉGRATION ENFANCE-JEUNESSE & SOLIDARITÉS 2027
// Relie le Portail Général au module analytique modules/enfance/ via postMessage
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.EnfanceBridge = {
    _enfanceBridgeListenerBound: false,
    _enfanceFocusSiren: null,
    _enfanceActiveMode: 'asso',
    _enfanceDirty: false,

    initEnfanceBridgeListener() {
        if (this._enfanceBridgeListenerBound) return;
        this._enfanceBridgeListenerBound = true;

        window.addEventListener('message', async (event) => {
            if (window.location.origin === 'null' || event.origin !== window.location.origin) return;
            const msg = event.data;
            if (!msg || typeof msg !== 'object') return;

            const store = window.CCMVR.Store;
            const iframe = document.getElementById('enfance-module-iframe');
            if (!iframe || !iframe.contentWindow || event.source !== iframe.contentWindow) return;

            if (msg.type === 'CCMVR_ENFANCE_READY') {
                if (!iframe || !iframe.contentWindow) return;
                let accessToken = store.accessToken || null;
                if (store.supabase?.auth) {
                    try {
                        const { data } = await store.supabase.auth.getSession();
                        accessToken = data?.session?.access_token || accessToken;
                    } catch (_) {}
                }
                const user = store.currentUser || {};
                const mode = this._enfanceActiveMode || (user.role === 'association' ? 'asso' : user.role === 'elu' ? 'elu' : user.role === 'pole_metier' ? 'pole' : 'admin');
                const focusSiren = this._enfanceFocusSiren || null;
                this._enfanceFocusSiren = null;

                iframe.contentWindow.postMessage({
                    type: 'CCMVR_INIT_CONTEXT',
                    access_token: accessToken,
                    role: user.role || 'association',
                    pole_code: user.pole_code || null,
                    structure_id: store.activeStructureId || null,
                    account_tier: store.isSuperAdmin ? 'principal' : (store.currentProfile?.account_tier || user.account_tier || 'principal'),
                    asso_permissions: store.isSuperAdmin ? null : (store.currentProfile?.asso_permissions || user.asso_permissions || null),
                    mode,
                    focus_siren: focusSiren,
                }, window.location.origin);
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_HEIGHT') {
                const h = Math.max(760, Math.min(Number(msg.height) || 820, 4800));
                iframe.style.height = `${h}px`;
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_SCROLL_TOP') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_TOAST') {
                const kindMap = { ok: 'success', err: 'error', warn: 'warning', info: 'info' };
                this.toast?.(msg.msg || '', kindMap[msg.kind] || 'info');
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_DIRTY') {
                this._enfanceDirty = Boolean(msg.dirty);
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_STATUS_UPDATED') {
                try {
                    if (store && typeof store.fetchAllFromSupabase === 'function') {
                        await store.fetchAllFromSupabase();
                    }
                    this.renderHeader?.();
                    this.renderNavigation?.();
                } catch (err) {
                    console.warn('Refresh post-statut Enfance :', err);
                }
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_SUBMITTED') {
                this._enfanceDirty = false;
                try {
                    if (store && typeof store.fetchAllFromSupabase === 'function') {
                        await store.fetchAllFromSupabase();
                    }
                    this.renderHeader?.();
                    this.renderNavigation?.();
                    this.toast?.('✓ Dossier Enfance-Jeunesse 2027 transmis et synchronisé avec le circuit d’instruction !', 'success');
                } catch (err) {
                    console.warn('Refresh post-soumission Enfance :', err);
                }
                return;
            }

            if (msg.type === 'CCMVR_OPEN_STORAGE_DOC') {
                let handled = false;
                let localPath = null;
                if (store && typeof store.openDesktopLocalFileIfAvailable === 'function' && msg.storage_path) {
                    const res = await store.openDesktopLocalFileIfAvailable(msg.storage_path, msg.bucket || 'demandesub2027_docs');
                    handled = Boolean(res?.opened);
                    localPath = res?.local_path || null;
                }
                iframe.contentWindow.postMessage({
                    type: 'CCMVR_OPEN_STORAGE_DOC_RESULT',
                    request_id: msg.request_id || null,
                    handled,
                    local_path: localPath,
                }, window.location.origin);
                return;
            }

            if (msg.type === 'CCMVR_ENFANCE_PROPOSITION_APPLIED') {
                try {
                    if (store && typeof store.fetchAllFromSupabase === 'function') {
                        await store.fetchAllFromSupabase();
                    }
                    this.renderHeader?.();
                    this.renderNavigation?.();
                    const mt = Number(msg.montant_propose || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    this.toast?.(`✓ Proposition de ${mt} € reportée sur le dossier du Portail Général !`, 'success');
                } catch (err) {
                    console.warn('Refresh post-proposition Enfance :', err);
                }
            }
        });
    },

    renderAssoEnfance2027(container) {
        const store = window.CCMVR.Store;
        const s = store.state.structures.find(x => x.id === store.activeStructureId)
            || store.state.structures[0]
            || {};
        if (!s || !s.id) {
            this.switchTab('asso_profil');
            return;
        }
        this._enfanceActiveMode = 'asso';
        this.initEnfanceBridgeListener();

        const iframeSrc = `modules/enfance/index.html?embedded=1&mode=asso&structure_id=${encodeURIComponent(s.id)}`;

        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-gradient-to-r from-indigo-950 via-blue-950 to-slate-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                            Campagne 2027 • Pôle Enfance, Jeunesse &amp; Solidarités
                        </span>
                        <h1 class="text-lg font-extrabold text-white mt-1">
                            Dossier Analytique Multi-Services 2027 — ${this.escapeHtml(s.nom_officiel || 'Mon Association')}
                        </h1>
                        <p class="text-xs text-blue-200 mt-0.5">
                            Historique 2024–2025 pré-rempli, saisie multi-services par SIREN, bilan comptable et synchronisation automatique vers vos conventions.
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                        <button type="button" onclick="CCMVR.App.switchTab('asso_demande')" class="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-bold transition">
                            ← Autres types de demandes
                        </button>
                        <button type="button" onclick="CCMVR.App.switchTab('asso_conventions')" class="px-4 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-bold flex items-center gap-1.5 transition">
                            <i data-lucide="clipboard-list" class="w-4 h-4"></i>
                            <span>Suivre mes demandes &amp; conventions</span>
                        </button>
                    </div>
                </div>

                <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <iframe
                        id="enfance-module-iframe"
                        src="${iframeSrc}"
                        title="Formulaire Enfance-Jeunesse 2027"
                        class="w-full border-0 block"
                        style="height: calc(100vh - 190px); min-height: 780px;"
                    ></iframe>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    renderEnfanceCampagneBackoffice(container, forcedMode = null) {
        const store = window.CCMVR.Store;
        const user = store.currentUser || {};
        const mode = forcedMode || (user.role === 'elu' ? 'elu' : (user.role === 'pole_metier' ? 'pole' : 'admin'));
        this._enfanceActiveMode = mode;
        this.initEnfanceBridgeListener();

        const sirenParam = this._enfanceFocusSiren ? `&siren=${encodeURIComponent(this._enfanceFocusSiren)}` : '';
        const iframeSrc = `modules/enfance/index.html?embedded=1&mode=${encodeURIComponent(mode)}${sirenParam}`;

        const badgeLabel = mode === 'elu'
            ? 'Consultation Séance Commission (Lecture seule)'
            : mode === 'pole'
                ? 'Instruction & Simulateur Pôle Enfance-Jeunesse'
                : 'Pilotage 360° & Simulateur Référentiel 2027';

        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                            ${badgeLabel}
                        </span>
                        <h1 class="text-lg font-extrabold text-white mt-1">
                            Campagne Enfance, Jeunesse &amp; Solidarités — Exercice 2027
                        </h1>
                        <p class="text-xs text-slate-300 mt-0.5">
                            Dossiers multi-services, ratios officiels (trésorerie 150 j), simulateur des barèmes 2027 et exports Excel.
                        </p>
                    </div>
                    ${mode !== 'elu' ? `
                        <button type="button" onclick="CCMVR.App.switchTab('${user.role === 'admin' ? 'cdg_dashboard' : 'pole_instruction'}')" class="px-4 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition">
                            <i data-lucide="arrow-left" class="w-4 h-4"></i>
                            <span>Retour au circuit d'instruction Portail</span>
                        </button>
                    ` : ''}
                </div>

                <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <iframe
                        id="enfance-module-iframe"
                        src="${iframeSrc}"
                        title="Back-Office Enfance-Jeunesse 2027"
                        class="w-full border-0 block"
                        style="height: calc(100vh - 180px); min-height: 800px;"
                    ></iframe>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    openEnfanceAnalyseForSiren(siren) {
        const clean = String(siren || '').replace(/\D/g, '').slice(0, 9);
        this._enfanceFocusSiren = clean || null;
        this.closeModal?.();
        const role = window.CCMVR.Store.currentUser?.role;
        this.switchTab(role === 'elu' ? 'elu_enfance_2027' : 'enfance_campagne_2027');
    },

    renderEnfanceDossierBridgeCard(dossier) {
        if (!dossier || dossier.pole?.code !== 'ENFANCE') return '';
        const siret = dossier.structure?.siret || '';
        const siren = String(siret).replace(/\D/g, '').slice(0, 9);
        const role = window.CCMVR.Store.currentUser?.role;
        if (!['admin', 'pole_metier', 'elu'].includes(role)) return '';

        return `
            <div class="p-4 rounded-2xl bg-gradient-to-r from-indigo-50 via-blue-50 to-violet-50 border-2 border-indigo-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-2xs">
                <div class="space-y-1">
                    <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-black uppercase">Module Analytique Enfance 2027</span>
                        <span class="text-xs font-extrabold text-indigo-950">Détail Multi-Services, Ratios 150 j &amp; Simulateur Référentiel</span>
                    </div>
                    <p class="text-[11px] text-indigo-900">
                        Consultez les tableaux 4 exercices (2024–2027), le bilan Actif/Passif, les calculateurs horaires et le calcul théorique des barèmes 2027 pour cette structure.
                    </p>
                </div>
                <button type="button" onclick="CCMVR.App.openEnfanceAnalyseForSiren('${siren}')" class="px-4 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-xs font-extrabold flex items-center gap-2 shadow-sm shrink-0 transition">
                    <span>📊 Ouvrir l'Analyse Financière &amp; Simulateur 2027</span>
                </button>
            </div>
        `;
    },
};
