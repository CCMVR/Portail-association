// ==============================================================================
// MODULE CCMVR: PONT D'INTÉGRATION SPORT 2027
// Relie le Portail Général au module autonome modules/sport/ via postMessage
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.SportBridge = {
    _sportBridgeListenerBound: false,
    _sportActiveMode: 'asso',
    _sportDirty: false,

    initSportBridgeListener() {
        if (this._sportBridgeListenerBound) return;
        this._sportBridgeListenerBound = true;

        window.addEventListener('message', async (event) => {
            if (window.location.origin === 'null' || event.origin !== window.location.origin) return;
            const msg = event.data;
            if (!msg || typeof msg !== 'object') return;

            const store = window.CCMVR.Store;
            const iframe = document.getElementById('sport-module-iframe');
            if (!iframe || !iframe.contentWindow || event.source !== iframe.contentWindow) return;

            if (msg.type === 'CCMVR_SPORT_READY') {
                let accessToken = store.accessToken || null;
                if (store.supabase?.auth) {
                    try {
                        const { data } = await store.supabase.auth.getSession();
                        accessToken = data?.session?.access_token || accessToken;
                    } catch (_) {}
                }
                const user = store.currentUser || {};
                const mode = this._sportActiveMode || (user.role === 'association' ? 'asso' : user.role === 'elu' ? 'elu' : user.role === 'pole_metier' ? 'pole' : 'admin');

                iframe.contentWindow.postMessage({
                    type: 'CCMVR_SPORT_INIT_CONTEXT',
                    access_token: accessToken,
                    role: user.role || 'association',
                    pole_code: user.pole_code || null,
                    structure_id: store.activeStructureId || null,
                    account_tier: store.isSuperAdmin ? 'principal' : (store.currentProfile?.account_tier || user.account_tier || 'principal'),
                    asso_permissions: store.isSuperAdmin ? null : (store.currentProfile?.asso_permissions || user.asso_permissions || null),
                    mode,
                }, window.location.origin);
                return;
            }

            if (msg.type === 'CCMVR_SPORT_HEIGHT') {
                const h = Math.max(760, Math.min(Number(msg.height) || 820, 4800));
                iframe.style.height = `${h}px`;
                return;
            }

            if (msg.type === 'CCMVR_SPORT_DIRTY') {
                this._sportDirty = Boolean(msg.dirty);
                return;
            }

            if (msg.type === 'CCMVR_SPORT_SUBMITTED') {
                this._sportDirty = false;
                try {
                    if (store && typeof store.fetchAllFromSupabase === 'function') {
                        await store.fetchAllFromSupabase();
                    }
                    this.renderHeader?.();
                    this.renderNavigation?.();
                    this.toast?.('✓ Dossier Sport 2027 transmis et synchronisé avec le circuit d’instruction & conventions !', 'success');
                } catch (err) {
                    console.warn('Refresh post-soumission Sport :', err);
                }
                return;
            }

            if (msg.type === 'CCMVR_SPORT_PROPOSITION_APPLIED') {
                try {
                    if (store && typeof store.fetchAllFromSupabase === 'function') {
                        await store.fetchAllFromSupabase();
                    }
                    this.renderHeader?.();
                    this.renderNavigation?.();
                    const mt = Number(msg.montant_propose || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    this.toast?.(`✓ Proposition Sport de ${mt} € reportée sur le dossier Portail (Commission / Conseil) !`, 'success');
                } catch (err) {
                    console.warn('Refresh post-proposition Sport :', err);
                }
            }
        });
    },

    renderAssoSport2027(container) {
        const store = window.CCMVR.Store;
        const s = store.state.structures.find(x => x.id === store.activeStructureId)
            || store.state.structures[0]
            || {};
        if (!s || !s.id) {
            this.switchTab('asso_profil');
            return;
        }
        this._sportActiveMode = 'asso';
        const esc = window.CCMVR.escapeHtml || ((x) => String(x ?? ''));
        const src = `modules/sport/index.html?embedded=1&mode=asso&structure_id=${encodeURIComponent(s.id)}`;

        container.innerHTML = `
            <div class="space-y-4">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                    <div>
                        <div class="flex items-center gap-2">
                            <span class="px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-900 text-[10px] font-extrabold uppercase">Campagne Sport 2027</span>
                            <span class="text-xs font-mono-code text-slate-500">${esc(s.nom_dusage || s.nom_officiel || '')}</span>
                        </div>
                        <h2 class="text-base font-black text-slate-900 mt-1">🏅 Demande de Subvention Sportive 2027 (Grille 7 Volets)</h2>
                        <p class="text-xs text-slate-500">Complétez votre grille d'évaluation, déposez vos justificatifs et transmettez directement au Service Sport.</p>
                    </div>
                    <button type="button" onclick="CCMVR.App.switchTab('asso_conventions')" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-300 shrink-0">
                        Suivre mes Demandes & Conventions →
                    </button>
                </div>
                <div class="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                    <iframe id="sport-module-iframe" src="${src}" class="w-full border-0" style="min-height: 820px; height: 920px;" title="Module Sport 2027"></iframe>
                </div>
            </div>
        `;
    },

    renderSportCampagneBackoffice(container, forceMode = null) {
        const store = window.CCMVR.Store;
        const role = store.currentUser?.role || 'pole_metier';
        const mode = forceMode || (role === 'elu' ? 'elu' : role === 'admin' ? 'admin' : 'pole');
        this._sportActiveMode = mode;
        const src = `modules/sport/index.html?embedded=1&mode=${encodeURIComponent(mode)}`;

        container.innerHTML = `
            <div class="space-y-4">
                <div class="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                    <iframe id="sport-module-iframe" src="${src}" class="w-full border-0" style="min-height: 820px; height: 980px;" title="Campagne Sport 2027"></iframe>
                </div>
            </div>
        `;
    },
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.SportBridge;
}
