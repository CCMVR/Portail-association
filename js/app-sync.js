// ==============================================================================
// MODULE CCMVR: SYNCHRONISATION AUTOMATIQUE DE DOSSIER (DESKTOP & WEB)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.SyncDossier = {
    _syncUiBusy: false,

    _hasDesktopBridge() {
        return Boolean(window.pywebview && window.pywebview.api);
    },

    async renderCdgSyncDossier(container) {
        const esc = window.CCMVR.escapeHtml;
        const store = window.CCMVR.Store;
        const userRole = store.currentUser?.role || '';
        const userPole = store.currentUser?.pole_code || '';
        const scopeLabel = userRole === 'admin'
            ? 'Contrôle de Gestion / Admin : tous les pôles et justificatifs'
            : `Pôle ${userPole || 'Métier'} : dossiers et justificatifs du pôle uniquement`;
        const isDesktop = this._hasDesktopBridge();
        let cfg = {
            target_dir: '',
            layout_mode: 'ANNEE_POLE',
            auto_sync_enabled: true,
            purge_storage_after_sync: false,
            interval_minutes: 5,
            last_sync_at: null,
            last_sync_summary: null
        };
        let status = { is_syncing: false, last_error: null, authenticated: false };

        if (isDesktop) {
            try {
                if (store._syncDesktopBridgeAuth) store._syncDesktopBridgeAuth();
                status = await window.pywebview.api.get_sync_status();
                if (status && status.config) cfg = status.config;
            } catch (_) {}
        }

        const summary = isDesktop ? cfg.last_sync_summary : null;

        container.innerHTML = `
            <div class="space-y-6">
                <!-- Bannière -->
                <div class="p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-white/15 text-blue-200 border border-white/20">
                            ${isDesktop ? '🖥️ Logiciel Desktop Windows Actif (Synchro Native)' : '🌐 Mode Navigateur Web (File System Access)'}
                        </span>
                        <h1 class="text-xl font-black text-white mt-1">Dossier Automatique & Classement Anti-Conflits</h1>
                        <p class="text-xs text-blue-100 mt-0.5">
                            Classement automatique des dossiers, conventions, attestations L. 2313-1 et interventions techniques. Vos fichiers personnels ajoutés à côté ne sont jamais supprimés.
                        </p>
                        <div class="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/50 border border-white/15 text-[11px] font-bold text-emerald-200">
                            <span>🔐 Périmètre actif : ${esc(scopeLabel)}</span>
                        </div>
                    </div>
                    <div class="flex flex-wrap gap-2 shrink-0">
                        ${isDesktop ? `
                            <button type="button" onclick="CCMVR.App.runDesktopSyncNow()" ${this._syncUiBusy ? 'disabled' : ''} class="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-black shadow-md">
                                ${this._syncUiBusy ? '⏳ Synchronisation...' : '🔄 Synchroniser maintenant'}
                            </button>
                            ${cfg.target_dir ? `
                                <button type="button" onclick="CCMVR.App.openDesktopTargetFolder()" class="px-3.5 py-2.5 bg-white/15 hover:bg-white/25 text-white rounded-xl text-xs font-bold border border-white/20">
                                    📂 Ouvrir le dossier
                                </button>
                            ` : ''}
                        ` : ''}
                    </div>
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <!-- Configuration du classement -->
                    <div class="lg:col-span-2 card-minimal p-6 space-y-5 text-xs">
                        <h2 class="text-sm font-black text-slate-900 uppercase tracking-wide">Paramètres du Classement Automatique</h2>

                        ${isDesktop ? `
                            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                                <label class="block font-bold text-slate-700">Dossier cible (local ou lecteur réseau partagé)</label>
                                <div class="flex flex-col sm:flex-row gap-2">
                                    <input type="text" readonly value="${esc(cfg.target_dir || 'Aucun dossier sélectionné')}" class="input-clean font-mono-code font-bold bg-white flex-1" />
                                    <button type="button" onclick="CCMVR.App.chooseDesktopSyncFolder()" class="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold shrink-0">
                                        📁 Parcourir...
                                    </button>
                                </div>
                            </div>
                        ` : `
                            <div class="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-1.5">
                                <div class="font-extrabold">🖥️ Fonctionnalité réservée à l'application Desktop Windows</div>
                                <p>
                                    La synchronisation automatique vers un dossier local ou un partage réseau (avec téléchargement des PDF, verrou anti-conflits multi-postes et purge cloud SHA-256) est disponible uniquement depuis le logiciel <strong>CCMVR_Portail_Desktop.exe</strong>.
                                </p>
                            </div>
                        `}

                        <!-- Mode d'arborescence -->
                        <div class="space-y-2">
                            <label class="block font-bold text-slate-800">Organisation des sous-dossiers</label>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label class="p-3.5 rounded-xl border-2 cursor-pointer transition ${cfg.layout_mode === 'ANNEE_POLE' ? 'border-blue-600 bg-blue-50/70' : 'border-slate-200 bg-white'}">
                                    <input type="radio" name="sync-layout" value="ANNEE_POLE" ${cfg.layout_mode === 'ANNEE_POLE' ? 'checked' : ''} onchange="CCMVR.App.changeSyncLayoutMode('ANNEE_POLE')" class="mr-2"/>
                                    <strong class="text-slate-900">Année / Pôle / Association</strong>
                                    <div class="text-[11px] text-slate-500 mt-1 font-mono-code">2027 / SPORT / USM_Foot_77AD2 /</div>
                                    <div class="text-[10px] text-blue-700 font-bold mt-1">Recommandé (norme comptable & archives)</div>
                                </label>
                                <label class="p-3.5 rounded-xl border-2 cursor-pointer transition ${cfg.layout_mode === 'POLE_ANNEE' ? 'border-blue-600 bg-blue-50/70' : 'border-slate-200 bg-white'}">
                                    <input type="radio" name="sync-layout" value="POLE_ANNEE" ${cfg.layout_mode === 'POLE_ANNEE' ? 'checked' : ''} onchange="CCMVR.App.changeSyncLayoutMode('POLE_ANNEE')" class="mr-2"/>
                                    <strong class="text-slate-900">Pôle / Année / Association</strong>
                                    <div class="text-[11px] text-slate-500 mt-1 font-mono-code">SPORT / 2027 / USM_Foot_77AD2 /</div>
                                    <div class="text-[10px] text-slate-600 font-semibold mt-1">Pratique pour un accès par pôle métier</div>
                                </label>
                            </div>
                        </div>

                        ${isDesktop ? `
                            <div class="space-y-3 pt-3 border-t border-slate-100">
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <label class="flex items-center gap-2.5 font-bold text-slate-800 cursor-pointer">
                                        <input type="checkbox" id="sync-auto-enabled" ${cfg.auto_sync_enabled ? 'checked' : ''} onchange="CCMVR.App.saveDesktopSyncPrefs()" class="rounded text-blue-600"/>
                                        <span>Activer la synchronisation automatique en arrière-plan</span>
                                    </label>
                                    <div class="flex items-center gap-2">
                                        <label class="font-bold text-slate-700">Fréquence :</label>
                                        <select id="sync-interval-min" onchange="CCMVR.App.saveDesktopSyncPrefs()" class="input-clean w-auto py-1.5 font-bold">
                                            ${[1, 2, 5, 10, 15, 30, 60].map(m => `<option value="${m}" ${Number(cfg.interval_minutes) === m ? 'selected' : ''}>Toutes les ${m} min</option>`).join('')}
                                        </select>
                                    </div>
                                </div>
                                <label class="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
                                    <input type="checkbox" id="sync-purge-storage" ${cfg.purge_storage_after_sync === true ? 'checked' : ''} onchange="CCMVR.App.saveDesktopSyncPrefs()" class="rounded text-amber-600 mt-0.5"/>
                                    <div>
                                        <span class="font-extrabold text-amber-950 block">Relais cloud économe (suppression cloud après vérif SHA-256)</span>
                                        <span class="text-[11px] text-amber-900">Optionnel : supprimer automatiquement les pièces justificatives de Supabase Storage une fois copiées et vérifiées (SHA-256) dans votre dossier local/réseau. Décoché par défaut pour préserver les copies cloud.</span>
                                    </div>
                                </label>
                            </div>
                        ` : ''}
                    </div>

                    <!-- Garde-fous Anti-Conflits & Dernier bilan -->
                    <div class="card-minimal card-accent-emerald p-5 space-y-4 text-xs">
                        <h3 class="text-sm font-black text-slate-900">Sécurité & Anti-Conflits</h3>
                        <ul class="space-y-2 text-slate-600 leading-relaxed">
                            <li>🔒 <strong>Verrou partagé</strong> (<code>.ccmvr-sync.lock</code>) empêchant deux postes d'écrire simultanément sur le même dossier réseau.</li>
                            <li>🛡️ <strong>Respect des fichiers manuels :</strong> le manifeste (<code>.ccmvr-sync-manifest.json</code>) isole uniquement les fichiers générés ; vos documents ajoutés manuellement restent intacts.</li>
                            <li>⚡ <strong>Écriture atomique SHA-256 :</strong> seuls les fichiers modifiés sont réécrits, et les justificatifs archivés localement ne sont jamais effacés après purge du cloud.</li>
                        </ul>

                        ${summary ? `
                            <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                                <div class="font-extrabold text-emerald-900">✅ Dernière synchronisation</div>
                                <div class="text-[11px] text-emerald-800">Date : <strong>${esc(summary.synced_at || cfg.last_sync_at || '')}</strong></div>
                                <div class="text-[11px] text-emerald-800">Fichiers gérés : <strong>${summary.total_managed || 0}</strong> (${summary.written || 0} écrits, ${summary.skipped || 0} inchangés, ${summary.removed || 0} nettoyés${summary.purged_from_cloud ? `, ${summary.purged_from_cloud} purgé(s) du cloud` : ''})</div>
                            </div>
                        ` : `
                            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-500">
                                Aucune synchronisation exécutée depuis cette session.
                            </div>
                        `}
                        ${status.last_error ? `
                            <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                                ⚠️ ${esc(status.last_error)}
                            </div>
                        ` : ''}
                    </div>
                </div>
            </div>
        `;
    },

    async chooseDesktopSyncFolder() {
        if (!this._hasDesktopBridge()) return;
        const res = await window.pywebview.api.choose_target_folder();
        if (res && !res.cancelled) {
            this.toast(`Dossier sélectionné : ${res.target_dir}`, 'success');
            this.renderMainView();
        }
    },

    async changeSyncLayoutMode(mode) {
        if (this._hasDesktopBridge()) {
            await window.pywebview.api.save_sync_config({ layout_mode: mode });
            this.toast(`Classement configuré sur : ${mode === 'ANNEE_POLE' ? 'Année / Pôle' : 'Pôle / Année'}`, 'info');
        }
        this.renderMainView();
    },

    async saveDesktopSyncPrefs() {
        if (!this._hasDesktopBridge()) return;
        const auto = Boolean(document.getElementById('sync-auto-enabled')?.checked);
        const purge = Boolean(document.getElementById('sync-purge-storage')?.checked);
        const interval = parseInt(document.getElementById('sync-interval-min')?.value || '5', 10) || 5;
        await window.pywebview.api.save_sync_config({
            auto_sync_enabled: auto,
            purge_storage_after_sync: purge,
            interval_minutes: interval
        });
        this.toast('Préférences de synchronisation enregistrées.', 'success');
    },

    async runDesktopSyncNow() {
        if (!this._hasDesktopBridge() || this._syncUiBusy) return;
        this._syncUiBusy = true;
        this.renderMainView();
        try {
            if (window.CCMVR?.Store?._syncDesktopBridgeAuth) {
                await window.CCMVR.Store._syncDesktopBridgeAuth();
            }
            const res = await window.pywebview.api.run_sync_now();
            if (res && res.status === 'ok') {
                const cloudMsg = res.purged_from_cloud ? `, ${res.purged_from_cloud} purgé(s) du cloud` : '';
                this.toast(`✅ Dossier synchronisé (${res.written} écrits, ${res.skipped} inchangés${cloudMsg})`, 'success');
            } else {
                this.toast(res?.message || 'Erreur lors de la synchronisation.', 'warning');
            }
        } finally {
            this._syncUiBusy = false;
            this.renderMainView();
        }
    },

    async openDesktopTargetFolder() {
        if (!this._hasDesktopBridge()) return;
        const res = await window.pywebview.api.open_target_folder();
        if (res && !res.ok) this.toast(res.message || 'Impossible d\'ouvrir le dossier.', 'error');
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.SyncDossier;
}
