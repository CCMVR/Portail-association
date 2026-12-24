// ==============================================================================
// MODULE CCMVR: CORE
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.escapeHtml = function(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

window.CCMVR.Modules.Core = {
    escapeHtml(str) {
        return window.CCMVR.escapeHtml(str);
    },

    togglePasswordVisibility(inputId) {
        const inp = document.getElementById(inputId);
        if (!inp) return;
        inp.type = inp.type === 'password' ? 'text' : 'password';
    },

    sidebarCollapsed: false,
    sidebarWidth: 310,
    sidebarHidden: false,
    currentTab: 'cdg_dashboard',
    currentPersonaKey: 'admin',
    searchQuery: '',
    pendingGrantDraft: null,
    _modalDirty: false,

    async init() {
        this.showLoader(true);
        try {
            if (window.CCMVR.Store && typeof window.CCMVR.Store.init === 'function') {
                await window.CCMVR.Store.init();
            }
        } catch (err) {
            console.warn('Initialisation Store avec warning résilient :', err);
        } finally {
            this.showLoader(false);
        }

        if (!this._hasKeyboardInit) {
            this._hasKeyboardInit = true;
            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    const modal = document.getElementById('universal-modal');
                    if (modal && !modal.classList.contains('hidden')) {
                        window.CCMVR.App.closeModal();
                    }
                }
            });
            const modalEl = document.getElementById('universal-modal');
            const modalContentEl = document.getElementById('universal-modal-content');
            if (modalContentEl) {
                modalContentEl.addEventListener('input', () => { this._modalDirty = true; });
                modalContentEl.addEventListener('change', () => { this._modalDirty = true; });
                modalContentEl.addEventListener('submit', () => { this._modalDirty = false; });
            }
            if (modalEl && typeof MutationObserver !== 'undefined') {
                const observer = new MutationObserver(() => {
                    if (!modalEl.classList.contains('hidden')) {
                        this._modalDirty = false;
                    }
                });
                observer.observe(modalEl, { attributes: true, attributeFilter: ['class'] });
            }
            window.addEventListener('beforeunload', (e) => {
                if (this._demandeDirty || this._modalDirty || this._sportDirty || this._enfanceDirty) {
                    e.preventDefault();
                    e.returnValue = '';
                }
            });
        }

        if (typeof this.initEnfanceBridgeListener === 'function') {
            this.initEnfanceBridgeListener();
        }
        if (typeof this.initSportBridgeListener === 'function') {
            this.initSportBridgeListener();
        }
        if (!window.CCMVR.Store.isAuthenticated) {
            this.renderAuthScreen();
            return;
        } else if (window.CCMVR.Store.currentUser?.role === 'association' && window.CCMVR.Store.currentProfile?.access_status && window.CCMVR.Store.currentProfile.access_status !== 'actif') {
            this.renderRestrictedAccessScreen();
            return;
        } else {
            const authEl = document.getElementById('auth-screen');
            if (authEl) authEl.style.display = 'none';
        }

        this.syncDefaultTabForRole();
        this.renderHeader();
        this.renderNavigation();
        this.renderMainView();
    },

    showLoader(visible) {
        const el = document.getElementById('global-loader');
        if (el) el.style.display = visible ? 'flex' : 'none';
    },


    adjustSidebarWidth(delta) {
        const sidebar = document.getElementById('app-sidebar');
        const edgeBtn = document.getElementById('sidebar-reopen-edge-btn');
        if (!sidebar) return;
        this.sidebarHidden = false;
        sidebar.style.display = 'flex';
        sidebar.classList.remove('hidden');
        if (edgeBtn) edgeBtn.style.display = 'none';
        this.sidebarWidth = Math.max(220, Math.min(460, (this.sidebarWidth || 310) + delta));
        sidebar.style.width = this.sidebarWidth + 'px';
        this.renderHeader();
    },

    toggleSidebarHide() {
        const sidebar = document.getElementById('app-sidebar');
        const resizer = document.getElementById('sidebar-resizer');
        const edgeBtn = document.getElementById('sidebar-reopen-edge-btn');
        if (!sidebar) return;
        this.sidebarHidden = !this.sidebarHidden;
        if (this.sidebarHidden) {
            sidebar.style.display = 'none';
            if (resizer) resizer.style.display = 'none';
            if (edgeBtn) edgeBtn.style.display = 'flex';
        } else {
            sidebar.style.display = 'flex';
            sidebar.style.width = (this.sidebarWidth || 310) + 'px';
            if (resizer) resizer.style.display = '';
            if (edgeBtn) edgeBtn.style.display = 'none';
        }
        this.renderHeader();
    },

    toast(message, type = 'success') {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const colors = {
            success: 'bg-slate-900 text-white border-slate-700',
            warning: 'bg-amber-600 text-white border-amber-500',
            error: 'bg-rose-600 text-white border-rose-500',
            info: 'bg-blue-600 text-white border-blue-500'
        };
        const div = document.createElement('div');
        div.className = `toast-enter flex items-center gap-2.5 px-4 py-3 rounded-lg shadow-lg border text-xs font-medium ${colors[type] || colors.success}`;
        const span = document.createElement('span');
        span.textContent = String(message ?? '');
        div.appendChild(span);
        container.appendChild(div);
        setTimeout(() => {
            div.style.opacity = '0';
            div.style.transition = 'opacity 0.2s ease';
            setTimeout(() => div.remove(), 250);
        }, 3500);
    },

    syncDefaultTabForRole() {
        const role = window.CCMVR.Store.currentUser.role;
        if (role === 'admin') this.currentTab = 'cdg_dashboard';
        else if (role === 'pole_metier') this.currentTab = 'pole_instruction';
        else if (role === 'pole_accueil') this.currentTab = 'nat_calendrier';
        else if (role === 'pole_batiments') this.currentTab = 'nat_pointage';
        else if (role === 'service_technique') this.currentTab = 'tech_dashboard';
        else if (role === 'agent_technique') this.currentTab = 'tech_saisie';
        else if (role === 'elu') this.currentTab = 'elu_enfance_2027';
        else if (role === 'association') this.currentTab = 'asso_profil';
    },

    switchPersona(personaKey) {
        window.CCMVR.Store.setPersona(personaKey);
        this.syncDefaultTabForRole();
        this.renderHeader();
        this.renderNavigation();
        this.renderMainView();
        const u = window.CCMVR.Store.currentUser;
        this.toast(`Vue active : ${u.nom}`, 'info');
    },

    switchTab(tabId, opts = {}) {
        const store = window.CCMVR.Store;
        if (!opts.force && this.currentTab === 'asso_sport_2027' && tabId !== 'asso_sport_2027' && this._sportDirty) {
            if (!window.confirm('Des modifications dans le dossier Sport 2027 sont en cours d\'enregistrement. Quitter cet onglet ?')) {
                return;
            }
            this._sportDirty = false;
        }
        if (!opts.force && this.currentTab === 'asso_enfance_2027' && tabId !== 'asso_enfance_2027' && this._enfanceDirty) {
            if (!window.confirm('Des modifications dans le dossier Enfance 2027 sont en cours d\'enregistrement. Quitter cet onglet ?')) {
                return;
            }
            this._enfanceDirty = false;
        }
        if (!opts.force && this.currentTab === 'asso_demande' && tabId !== 'asso_demande' && this._demandeDirty) {
            if (!window.confirm('Votre demande de subvention contient des saisies non enregistrées. Quitter cet onglet ?')) {
                return;
            }
            this._demandeDirty = false;
        }
        if (tabId === 'asso_demande' && !opts.preserveDraft) {
            this.currentDraftDossierId = null;
            this._demandeDirty = false;
            this._demandeHubSelected = false;
        }
        if (tabId === 'asso_minibus' && store.currentUser.role === 'association') {
            const tabs = this.getTabsForCurrentRole();
            if (!tabs.some(t => t.id === 'asso_minibus')) {
                this.toast("L'accès au module de réservation du minibus est réservé aux associations disposant d'une convention active signée par les deux parties.", 'warning');
                tabId = 'asso_conventions';
            }
        }
        this.currentTab = tabId;
        this.renderHeader();
        this.renderNavigation();
        this.renderMainView();
    },

    switchMillesime(year) {
        window.CCMVR.Store.activeMillesime = Number(year);
        this.renderHeader();
        this.renderNavigation();
        this.renderMainView();
        this.toast(`Exercice actif : ${year}`, 'info');
    },

    // ==========================================================================
    // RENDU DU VOLET LATÉRAL GAUCHE (SIDEBAR) ET DE LA BARRE SUPÉRIEURE
    // ==========================================================================,

    getTabsForCurrentRole() {
        const store = window.CCMVR.Store;
        const role = store.currentUser.role;
        const counts = store.getActionBadgesCount();

        if (role === 'admin') {
            return [
                { id: 'cdg_dashboard', group: 'Instruction & Campagnes', label: 'Pilotage 360° & Visas', icon: 'shield-check', alertCount: counts.cdg_dashboard },
                { id: 'enfance_campagne_2027', group: 'Instruction & Campagnes', label: 'Campagne Enfance-Jeunesse 2027', icon: 'baby', alertCount: 0 },
                { id: 'sport_campagne_2027', group: 'Instruction & Campagnes', label: 'Campagne Sport 2027', icon: 'trophy', alertCount: 0 },
                { id: 'cdg_associations', group: 'Conventions & Annuaire', label: 'Registre Tableur Associations', icon: 'table-2', alertCount: 0 },
                { id: 'cdg_registre', group: 'Conventions & Annuaire', label: 'Registre des Conventions', icon: 'file-check-2', alertCount: counts.cdg_registre },
                { id: 'cdg_avances', group: 'Conventions & Annuaire', label: "Demandes d'avance (25 %)", icon: 'banknote', alertCount: counts.cdg_avances || 0 },
                { id: 'cdg_socle', group: 'Conventions & Annuaire', label: 'Socles Juridiques par Type', icon: 'shield-check', alertCount: 0 },
                { id: 'pole_annexe', group: 'Conventions & Annuaire', label: 'Modèles Annexes & Hors Cadre', icon: 'file-edit', alertCount: 0 },
                { id: 'cdg_nature', group: 'Nature & Services Techniques', label: 'Aides en Nature & Barèmes', icon: 'calculator', alertCount: 0 },
                { id: 'tech_dashboard', group: 'Nature & Services Techniques', label: 'Services Techniques & Journal', icon: 'wrench', alertCount: 0 },
                { id: 'tech_agenda', group: 'Nature & Services Techniques', label: 'Agenda Technique Partagé', icon: 'calendar-days', alertCount: counts.tech_agenda || 0 },
                { id: 'tech_admin', group: 'Nature & Services Techniques', label: 'Équipe Tech, Sites & Tarif', icon: 'users-cog', alertCount: 0 },
                { id: 'cdg_roles', group: 'Administration & Sync', label: 'Administration des Accès & Rôles', icon: 'users', alertCount: 0 },
                ...(Boolean(window.pywebview && window.pywebview.api) ? [{ id: 'cdg_sync_dossier', group: 'Administration & Sync', label: 'Dossier Automatique (Sync)', icon: 'folder-sync', alertCount: 0 }] : []),
                { id: 'cdg_import', group: 'Administration & Sync', label: 'Import Historique', icon: 'upload-cloud', alertCount: 0 },
                { id: 'pole_faq', group: 'Administration & Sync', label: 'Mémo & Guide des Services', icon: 'help-circle', alertCount: 0 }
            ];
        }
        if (role === 'pole_metier') {
            const poleCode = store.currentUser.pole_code;
            return [
                ...(poleCode === 'ENFANCE' ? [{ id: 'enfance_campagne_2027', label: 'Campagne & Simulateur 2027', icon: 'baby', alertCount: 0 }] : []),
                ...(poleCode === 'SPORT' ? [{ id: 'sport_campagne_2027', label: 'Campagne & Simulateur Sport 2027', icon: 'trophy', alertCount: 0 }] : []),
                { id: 'pole_instruction', label: `Instruction Dossiers (${poleCode})`, icon: 'inbox', alertCount: counts.pole_instruction },
                { id: 'pole_annexe', label: `Annexes & Conventions (${poleCode})`, icon: 'file-edit', alertCount: 0 },
                { id: 'pole_conventions', label: 'Registre & Création Conventions', icon: 'file-text', alertCount: 0 },
                ...(poleCode !== 'SPORT' ? [{ id: 'pole_criteres', label: `Critères & Barème ${poleCode}`, icon: 'sliders', alertCount: 0 }] : []),
                { id: 'tech_agenda', label: 'Agenda Services Techniques', icon: 'calendar-days', alertCount: counts.tech_agenda || 0 },
                { id: 'cdg_associations', label: 'Registre Tableur Associations', icon: 'table-2', alertCount: 0 },
                ...(Boolean(window.pywebview && window.pywebview.api) ? [{ id: 'cdg_sync_dossier', label: 'Dossier Automatique (Sync)', icon: 'folder-sync', alertCount: 0 }] : []),
                { id: 'pole_commission', label: 'Mode Séance Commission', icon: 'projector', alertCount: counts.pole_commission },
                { id: 'pole_faq', label: 'Mémo & FAQ Instruction', icon: 'help-circle', alertCount: 0 }
            ];
        }
        if (role === 'pole_accueil') {
            return [
                { id: 'nat_calendrier', label: 'Calendrier & Flotte Minibus', icon: 'calendar', alertCount: counts.nat_calendrier },
                { id: 'pole_annexe', label: 'Annexes & Conventions (ACCUEIL)', icon: 'file-edit', alertCount: 0 },
                { id: 'pole_conventions', label: 'Suivi & Création Conventions', icon: 'file-text', alertCount: 0 },
                { id: 'nat_attestations', label: 'Attestations Annuelles', icon: 'award', alertCount: 0 },
                { id: 'nat_tarifs', label: 'Barème Kilométrique', icon: 'coins', alertCount: 0 }
            ];
        }
        if (role === 'pole_batiments') {
            return [
                { id: 'nat_pointage', label: 'Pointage Bâtiments & Régie', icon: 'clipboard-list', alertCount: 0 },
                { id: 'tech_dashboard', label: 'Interventions Services Tech', icon: 'wrench', alertCount: 0 },
                { id: 'tech_agenda', label: 'Agenda Partagé Technique', icon: 'calendar-days', alertCount: counts.tech_agenda || 0 },
                { id: 'tech_saisie', label: 'Saisir une Intervention', icon: 'plus-circle', alertCount: 0 },
                { id: 'tech_admin', label: 'Agents, Sites & Tarif/h', icon: 'users', alertCount: 0 },
                { id: 'pole_annexe', label: 'Annexes & Conventions (BÂT.)', icon: 'file-edit', alertCount: 0 },
                { id: 'pole_conventions', label: 'Suivi & Création Conventions', icon: 'file-text', alertCount: 0 },
                { id: 'nat_tarifs', label: 'Grille Tarifaire Millésimée', icon: 'coins', alertCount: 0 },
                { id: 'nat_attestations', label: 'Attestations Annuelles', icon: 'award', alertCount: 0 },
                { id: 'nat_calendrier', label: 'Planning Minibus', icon: 'truck', alertCount: counts.nat_calendrier }
            ];
        }
        if (role === 'service_technique') {
            return [
                { id: 'tech_dashboard', label: 'Journal Services Techniques', icon: 'wrench', alertCount: 0 },
                { id: 'tech_agenda', label: 'Agenda Partagé', icon: 'calendar-days', alertCount: counts.tech_agenda || 0 },
                { id: 'tech_saisie', label: 'Déclarer une Intervention', icon: 'plus-circle', alertCount: 0 },
                { id: 'tech_admin', label: 'Agents, Équipements & Tarif/h', icon: 'users', alertCount: 0 },
                { id: 'nat_pointage', label: 'Pointage Salles & Matériel', icon: 'clipboard-list', alertCount: 0 },
                { id: 'nat_attestations', label: 'Attestations L. 2313-1', icon: 'award', alertCount: 0 },
                { id: 'nat_calendrier', label: 'Planning Minibus', icon: 'truck', alertCount: counts.nat_calendrier }
            ];
        }
        if (role === 'agent_technique') {
            return [
                { id: 'tech_saisie', label: 'Saisir Intervention', icon: 'plus-circle', alertCount: 0 },
                { id: 'tech_agenda', label: 'Agenda Partagé', icon: 'calendar-days', alertCount: counts.tech_agenda || 0 },
                { id: 'tech_historique', label: 'Mes Saisies', icon: 'history', alertCount: 0 }
            ];
        }
        if (role === 'elu') {
            return [
                { id: 'elu_enfance_2027', label: 'Commission Enfance 2027', icon: 'presentation', alertCount: 0 },
                { id: 'elu_sport_2027', label: 'Commission Sport 2027', icon: 'trophy', alertCount: 0 },
                { id: 'elu_synthese', label: 'Synthèse Subventions (Tous Pôles)', icon: 'bar-chart-3', alertCount: 0 }
            ];
        }
        // Association
        const sId = store.activeStructureId;
        const convs = store.getEnrichedConventions().filter(c => c.structure_id === sId);
        const hasSignedMb = convs.some(c => {
            const isMb = (c.normType === 'CONV_MINIBUS') ||
                (c.type_convention || '').toUpperCase().includes('MINIBUS') ||
                (c.intitule || '').toUpperCase().includes('MINIBUS') ||
                (c.customMeta?.nature_categories || []).includes('MINIBUS') ||
                (c.dossier?.nature_categories || []).includes('MINIBUS') ||
                (c.dossier?.categories_nature || []).includes('MINIBUS');
            return isMb && (c.statut_signature === 'VALIDE' || (c.isSignePresidente && c.isSigneAsso));
        });
        const canMinibus = store.hasAssoPermission('sign_and_minibus');
        return [
            { id: 'asso_profil', label: 'Mon Identité SIREN, Statuts & CER', icon: 'building-2', alertCount: 0 },
            { id: 'asso_demande', label: 'Déposer une Demande', icon: 'file-plus-2', alertCount: 0 },
            { id: 'asso_conventions', label: 'Suivre mes Demandes & Conventions', icon: 'clipboard-list', alertCount: counts.asso_conventions },
            (hasSignedMb && canMinibus) ? { id: 'asso_minibus', label: 'Réserver Minibus & Aides en Nature', icon: 'truck', alertCount: 0 } : null,
            { id: 'asso_parametres', label: 'Paramètres & Accès', icon: 'users', alertCount: counts.asso_parametres || 0 }
        ].filter(Boolean);
    },

    buildSuperAdminPersonaOptionsHtml() {
        const store = window.CCMVR.Store;
        const user = store.currentUser;
        const personas = window.CCMVR.CONFIG.PERSONAS;

        const esc = window.CCMVR.escapeHtml;
        // 1. Comptes internes CCMVR en priorité (5 Pôles Métiers + CDG + Élus + Services Techniques)
        const internalKeys = ['admin', 'sport', 'enfance', 'culture', 'tourisme', 'economie', 'elu', 'accueil', 'batiments', 'service_technique'];
        const internalOpts = internalKeys.map(k => {
            const p = personas[k];
            if (!p) return '';
            return `<option value="${esc(p.id)}" style="background-color:#ffffff; color:#0f172a; font-weight:700;" ${user.id === p.id ? 'selected' : ''}>
                🏛️ ${esc(p.nom)} (${esc(p.email)})
            </option>`;
        }).join('');

        // 2. Comptes des associations créées dans la base
        const structOpts = store.state.structures.map(st => {
            const key = 'STRUCT_' + st.id;
            const isSel = (user.id === key);
            return `<option value="${esc(key)}" style="background-color:#ffffff; color:#0f172a;" ${isSel ? 'selected' : ''}>
                🤝 ${esc(st.nom_officiel)} (SIREN : ${esc((st.siret || '').slice(0, 9))})
            </option>`;
        }).join('');

        // 3. Agents Techniques Terrain
        const techOpts = (store.state.agents_techniques || []).map(ag => {
            const key = 'TECH_' + ag.id;
            const isSel = (user.id === key);
            return `<option value="${esc(key)}" style="background-color:#ffffff; color:#0f172a;" ${isSel ? 'selected' : ''}>
                🔧 ${esc(ag.prenom)} ${esc(ag.nom)} (${esc(ag.identifiant)})
            </option>`;
        }).join('');

        return `
            <optgroup label="1. Services Internes CCMVR" style="background:#f8fafc;color:#1e3a8a;font-weight:800;">
                ${internalOpts}
            </optgroup>
            <optgroup label="2. Comptes Associations Inscrites" style="background:#f8fafc;color:#4f46e5;font-weight:800;">
                ${structOpts}
            </optgroup>
            ${techOpts ? `
                <optgroup label="3. Agents Techniques Terrain" style="background:#f8fafc;color:#0f766e;font-weight:800;">
                    ${techOpts}
                </optgroup>
            ` : ''}
        `;
    },

    async refreshAllData() {
        const store = window.CCMVR.Store;
        const btn = document.getElementById('btn-header-refresh');
        const icon = btn ? btn.querySelector('svg, i') : null;
        if (btn) btn.disabled = true;
        if (icon) icon.classList.add('animate-spin');
        try {
            if (typeof store.refreshCurrentProfile === 'function') {
                await store.refreshCurrentProfile().catch(() => {});
            }
            if (typeof store.fetchAllFromSupabase === 'function') {
                await store.fetchAllFromSupabase();
            }
            this.renderHeader();
            this.renderNavigation();
            this.renderMainView();
            this.toast('✓ Données actualisées depuis Supabase.', 'success');
        } catch (err) {
            console.warn('Erreur actualisation Supabase :', err);
            this.toast(err?.message || 'Impossible d’actualiser les données depuis Supabase.', 'error');
        } finally {
            const btnAfter = document.getElementById('btn-header-refresh');
            const iconAfter = btnAfter ? btnAfter.querySelector('svg, i') : null;
            if (btnAfter) btnAfter.disabled = false;
            if (iconAfter) iconAfter.classList.remove('animate-spin');
        }
    },

    renderHeader() {
        const store = window.CCMVR.Store;
        const user = store.currentUser;
        const tabs = this.getTabsForCurrentRole();
        const extraTabMeta = {
            asso_enfance_2027: { label: 'Demande Enfance-Jeunesse 2027', icon: 'file-spreadsheet' },
            asso_sport_2027: { label: 'Demande Sport 2027', icon: 'trophy' }
        };
        const activeTabObj = tabs.find(t => t.id === this.currentTab) || extraTabMeta[this.currentTab] || tabs[0];

        const headerEl = document.getElementById('app-header');
        if (!headerEl) return;

        // Si connecté en Super-Admin (controle@ccmvr.fr), afficher le sélecteur de supervision de tous les comptes
        const adminSwitcherHtml = store.isSuperAdmin ? `
            <div class="flex items-center gap-2 bg-indigo-50/80 border border-indigo-200 px-3 py-1.5 rounded-xl">
                <span class="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold uppercase">Supervision Admin</span>
                <select onchange="CCMVR.App.switchPersona(this.value)" class="bg-white text-slate-900 text-xs font-bold px-2.5 py-1 rounded-lg border border-indigo-200 cursor-pointer">
                    ${this.buildSuperAdminPersonaOptionsHtml()}
                </select>
            </div>
        ` : '';

        headerEl.innerHTML = `
            <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
                <!-- Bouton d'ouverture/masquage du volet gauche + Fil d'Ariane -->
                <div class="flex items-center gap-3">
                    <button onclick="CCMVR.App.toggleSidebarHide()" title="${this.sidebarHidden ? 'Afficher le volet latéral' : 'Masquer le volet latéral d\'un clic'}"
                        class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition">
                        <i data-lucide="${this.sidebarHidden ? 'panel-left-open' : 'panel-left-close'}" class="w-4 h-4 text-indigo-600"></i>
                        <span class="hidden sm:inline">${this.sidebarHidden ? 'Ouvrir le menu' : 'Masquer le volet'}</span>
                    </button>

                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs">
                            <i data-lucide="${(activeTabObj?.icon || 'layers').toLowerCase()}" class="w-4 h-4"></i>
                        </div>
                        <div>
                            <div class="flex items-center gap-2">
                                <span class="text-xs font-extrabold text-slate-900">${activeTabObj?.label || 'Tableau de bord'}</span>
                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    Exercice ${store.activeMillesime}
                                </span>
                            </div>
                            <div class="text-[11px] text-slate-500 font-semibold">${this.escapeHtml(user.nom)}</div>
                        </div>
                    </div>
                </div>

                <!-- Contrôles Droite : Actualiser + Installer PWA + Supervision Admin + Déconnexion -->
                <div class="flex flex-wrap items-center gap-2">
                    <button id="btn-header-refresh" type="button" onclick="CCMVR.App.refreshAllData()" title="Recharger les dossiers, conventions et notifications depuis Supabase" class="px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition">
                        <i data-lucide="refresh-cw" class="w-3.5 h-3.5 text-indigo-600"></i>
                        <span class="hidden sm:inline">Actualiser</span>
                    </button>
                    <button id="btn-header-pwa-install" type="button" onclick="CCMVR.App.triggerPwaInstall()" class="${window.CCMVR_PWA?.isStandalone ? 'hidden' : ''} px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold flex items-center gap-1.5 transition">
                        <span>📲</span>
                        <span class="hidden sm:inline">Installer l'app</span>
                    </button>
                    ${adminSwitcherHtml}
                    <button onclick="CCMVR.App.handleLogout()" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 hover:border-rose-200 text-xs font-bold flex items-center gap-1.5 transition">
                        <i data-lucide="log-out" class="w-3.5 h-3.5"></i>
                        <span>Déconnexion</span>
                    </button>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    renderNavigation() {
        const sidebarEl = document.getElementById('app-sidebar');
        if (!sidebarEl) return;
        const store = window.CCMVR.Store;
        const tabs = this.getTabsForCurrentRole();
        const user = store.currentUser;

        const hasGroups = tabs.some(t => Boolean(t.group));
        let lastGroup = null;
        const tabsHtml = tabs.map(t => {
            const active = this.currentTab === t.id
                || (t.id === 'asso_demande' && (this.currentTab === 'asso_enfance_2027' || this.currentTab === 'asso_sport_2027'));
            const alertPill = t.alertCount > 0
                ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white shadow-sm animate-pulse" title="${t.alertCount} action(s) requise(s)" aria-label="${t.alertCount} action(s) requise(s)">${t.alertCount}</span>`
                : '';
            let groupHeader = '';
            if (hasGroups && t.group && t.group !== lastGroup) {
                const isFirstGroup = lastGroup === null;
                lastGroup = t.group;
                groupHeader = `<div class="px-2 ${isFirstGroup ? 'pt-0.5' : 'pt-3 mt-2 border-t border-slate-800/70'} pb-1 text-[10px] font-extrabold uppercase tracking-widest text-indigo-300/80">${this.escapeHtml(t.group)}</div>`;
            }
            return `${groupHeader}
                <button role="tab" aria-selected="${active ? 'true' : 'false'}" tabindex="0" onclick="CCMVR.App.switchTab('${t.id}')" class="sidebar-nav-item ${active ? 'active' : ''}">
                    <div class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${active ? 'bg-white/20 text-white' : 'bg-slate-800 text-blue-400'}" aria-hidden="true">
                        <i data-lucide="${t.icon.toLowerCase()}" class="w-4 h-4"></i>
                    </div>
                    <div class="flex-1 min-w-0 text-left">
                        <div class="truncate text-xs">${t.label}</div>
                    </div>
                    ${alertPill}
                </button>
            `;
        }).join('');

        // Sélecteur de vue dans le volet gauche uniquement pour le compte Admin (controle@ccmvr.fr)
        const adminSidebarSelect = store.isSuperAdmin ? `
            <div class="pt-2 border-t border-indigo-500/20">
                <label class="block text-[10px] uppercase tracking-wider text-indigo-300 font-bold mb-1">Vue active (Admin) :</label>
                <select onchange="CCMVR.App.switchPersona(this.value)" class="w-full bg-white text-slate-900 text-xs font-bold px-2.5 py-1.5 rounded-lg border border-indigo-300 cursor-pointer">
                    ${this.buildSuperAdminPersonaOptionsHtml()}
                </select>
            </div>
        ` : '';

        sidebarEl.innerHTML = `
            <div class="p-5 space-y-5">
                <!-- En-tête Collectivité avec Logo x2 (h-20) + Contrôles de taille du volet -->
                <div class="pb-4 border-b border-slate-800 space-y-3">
                    <div class="flex items-start justify-between gap-2">
                        <div class="bg-white p-2.5 rounded-2xl shadow-lg inline-flex items-center justify-center">
                            <img src="logo-collectivite.png" alt="CCMVR" class="h-20 w-auto object-contain" onerror="this.style.display='none'"/>
                        </div>
                        <!-- Boutons Agrandir / Réduire / Masquer le volet de gauche -->
                        <div class="flex items-center gap-1 bg-slate-800/90 p-1 rounded-lg border border-slate-700">
                            <button onclick="CCMVR.App.adjustSidebarWidth(-35)" title="Réduire la largeur du volet" class="p-1 text-slate-300 hover:text-white hover:bg-slate-700 rounded text-xs font-bold">−</button>
                            <button onclick="CCMVR.App.adjustSidebarWidth(35)" title="Agrandir la largeur du volet" class="p-1 text-slate-300 hover:text-white hover:bg-slate-700 rounded text-xs font-bold">+</button>
                            <button onclick="CCMVR.App.toggleSidebarHide()" title="Masquer le volet d'un clic" class="p-1 text-slate-300 hover:text-rose-400 hover:bg-slate-700 rounded">
                                <i data-lucide="chevrons-left" class="w-3.5 h-3.5"></i>
                            </button>
                        </div>
                    </div>
                    <div>
                        <div class="text-xs font-black tracking-tight text-white uppercase">Marches du Velay Rochebaron</div>
                        <div class="text-[11px] font-medium text-blue-300">Gestion des Subventions & Conventions</div>
                    </div>
                </div>

                <!-- Encart Profil Actif -->
                <div class="p-3.5 rounded-2xl bg-gradient-to-br from-slate-800/90 to-indigo-950/90 border border-indigo-500/30 shadow-inner space-y-2">
                    <div class="flex items-center justify-between gap-2">
                        <span class="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${user.badgeColor}">
                            ${user.pole_code || 'ASSOCIATION'}
                        </span>
                        <span class="text-[10px] text-indigo-300 font-mono-code truncate">${this.escapeHtml(user.email)}</span>
                    </div>
                    <div>
                        <div class="text-sm font-extrabold text-white leading-snug">${this.escapeHtml(user.nom)}</div>
                        <div class="text-[11px] text-slate-300 mt-0.5 leading-snug">${this.escapeHtml(user.titre)}</div>
                    </div>
                    ${adminSidebarSelect}
                </div>

                <!-- Modules de Navigation avec Pastilles Rouges d'Action Requise -->
                <nav role="tablist" aria-label="Navigation des modules" class="space-y-1.5">
                    ${hasGroups ? '' : `
                    <div class="px-2 text-[10px] font-extrabold uppercase tracking-widest text-slate-400 mb-2">
                        Navigation
                    </div>`}
                    ${tabsHtml}
                </nav>
            </div>

            <!-- Bas du Volet Latéral : Sélecteur d'Exercice & Déconnexion -->
            <div class="p-5 border-t border-slate-800/80 bg-slate-950/50 space-y-3">
                <div class="flex items-center justify-between bg-slate-900 px-3 py-2 rounded-xl border border-slate-800">
                    <span class="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                        <i data-lucide="calendar" class="w-3.5 h-3.5 text-blue-400"></i>
                        Exercice
                    </span>
                    <select onchange="CCMVR.App.switchMillesime(this.value)" class="bg-white text-slate-900 text-xs font-extrabold px-2.5 py-1 rounded-lg border-0 cursor-pointer">
                        <option value="2026" style="background-color:#ffffff; color:#0f172a;" ${store.activeMillesime === 2026 ? 'selected' : ''}>2026</option>
                        <option value="2027" style="background-color:#ffffff; color:#0f172a;" ${store.activeMillesime === 2027 ? 'selected' : ''}>2027</option>
                        <option value="2028" style="background-color:#ffffff; color:#0f172a;" ${store.activeMillesime === 2028 ? 'selected' : ''}>2028</option>
                    </select>
                </div>
            </div>
        `;
        this.renderMobileTechBottomNav();
        if (window.lucide) window.lucide.createIcons();
    },

    renderMobileTechBottomNav() {
        const navEl = document.getElementById('mobile-tech-nav');
        const sidebarEl = document.getElementById('app-sidebar');
        if (!navEl) return;
        const role = window.CCMVR.Store.currentUser?.role;
        const isTechRole = role === 'agent_technique' || role === 'service_technique';

        document.body.classList.toggle('tech-mobile-mode', isTechRole);
        if (sidebarEl) {
            sidebarEl.classList.toggle('hidden', role === 'agent_technique' && window.innerWidth < 1024);
            sidebarEl.classList.add('lg:flex');
        }

        if (!isTechRole) {
            navEl.classList.add('hidden');
            navEl.innerHTML = '';
            return;
        }

        const tabs = this.getTabsForCurrentRole().slice(0, 4);
        navEl.classList.remove('hidden');
        navEl.innerHTML = `
            <div class="grid grid-cols-${tabs.length} gap-1">
                ${tabs.map(t => {
                    const active = this.currentTab === t.id;
                    return `
                        <button type="button" onclick="CCMVR.App.switchTab('${t.id}')"
                            class="flex flex-col items-center justify-center py-1.5 px-1 rounded-xl text-[10px] font-extrabold transition ${active ? 'bg-emerald-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                            <i data-lucide="${t.icon.toLowerCase()}" class="w-4 h-4 mb-0.5"></i>
                            <span class="truncate max-w-full">${t.label}</span>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    },

    // ==========================================================================
    // ROUTEUR DE VUES PRINCIPALES
    // ==========================================================================,

    renderMainView() {
        const container = document.getElementById('app-main');
        if (!container) return;

        switch (this.currentTab) {
            // VUES CONTRÔLEUR DE GESTION / ADMIN
            case 'cdg_dashboard':
                this.renderCdgDashboard(container);
                break;
            case 'cdg_associations':
                this.renderAssociationsRegistrySpreadsheet(container);
                break;
            case 'cdg_registre':
                this.renderCdgRegistre(container);
                break;
            case 'cdg_avances':
                this.renderCdgAvances(container);
                break;
            case 'cdg_nature':
                this.renderNatTarifsAndOverview(container, true);
                break;
            case 'cdg_socle':
                this.renderCdgSocleJuridique(container);
                break;
            case 'cdg_roles':
                if (typeof this.renderCdgRolesAdmin === 'function') {
                    this.renderCdgRolesAdmin(container);
                } else if (window.CCMVR.Modules.Cdg && typeof window.CCMVR.Modules.Cdg.renderCdgRolesAdmin === 'function') {
                    window.CCMVR.Modules.Cdg.renderCdgRolesAdmin(container);
                }
                break;
            case 'cdg_import':
                this.renderCdgImportMasse(container);
                break;
            case 'cdg_sync_dossier':
                if (!['admin', 'pole_metier'].includes(window.CCMVR.Store.currentUser?.role)) {
                    this.toast('Accès au module Dossier Automatique réservé aux services instructeurs et au Contrôle de Gestion.', 'warning');
                    this.syncDefaultTabForRole();
                    this.renderNavigation();
                    return this.renderMainView();
                }
                this.renderCdgSyncDossier(container);
                break;

            // VUES PÔLE MÉTIER (SPORT, ENFANCE, CULTURE)
            case 'pole_instruction':
                this.renderPoleInstruction(container);
                break;
            case 'pole_annexe':
                this.renderPoleAnnexeEditor(container);
                break;
            case 'pole_criteres':
                if (window.CCMVR.Store.currentUser?.pole_code === 'SPORT') {
                    this.renderSportCampagneBackoffice(container);
                } else {
                    this.renderPoleCriteresConfig(container);
                }
                break;
            case 'pole_conventions':
                this.renderCdgRegistre(container, window.CCMVR.Store.currentUser.pole_code);
                break;
            case 'pole_commission':
                this.renderPoleCommissionMode(container);
                break;
            case 'pole_faq':
                this.renderPoleFaqMemo(container);
                break;

            // VUES BÂTIMENTS, ACCUEIL MINIBUS & SERVICES TECHNIQUES
            case 'nat_calendrier':
                this.renderNatCalendrierMinibus(container);
                break;
            case 'nat_pointage':
                this.renderNatPointageRegie(container);
                break;
            case 'nat_tarifs':
                this.renderNatTarifsAndOverview(container, false);
                break;
            case 'nat_attestations':
                this.renderNatAttestations(container);
                break;
            case 'tech_saisie':
                this.renderTechSaisieMobile(container);
                break;
            case 'tech_agenda':
                this.renderTechAgendaPartage(container);
                break;
            case 'tech_dashboard':
                this.renderTechDashboardJournal(container, false);
                break;
            case 'tech_historique':
                this.renderTechDashboardJournal(container, true);
                break;
            case 'tech_admin':
                this.renderTechAdministration(container);
                break;

            // VUES EXTRANET ASSOCIATION
            case 'asso_profil':
                this.renderAssoProfil(container);
                break;
            case 'asso_enfance_2027':
                this.renderAssoEnfance2027(container);
                break;
            case 'asso_sport_2027':
                this.renderAssoSport2027(container);
                break;
            case 'asso_demande':
                this.renderAssoDemandeForm(container);
                break;
            case 'asso_minibus':
                this.renderAssoMinibusAndNature(container);
                break;
            case 'asso_conventions':
                this.renderAssoConventions(container);
                break;
            case 'asso_parametres':
                this.renderAssoParametres(container);
                break;

            // VUES MODULE ENFANCE 2027 & ÉLUS
            case 'enfance_campagne_2027':
                this.renderEnfanceCampagneBackoffice(container);
                break;
            case 'sport_campagne_2027':
                this.renderSportCampagneBackoffice(container);
                break;
            case 'elu_enfance_2027':
                this.renderEnfanceCampagneBackoffice(container, 'elu');
                break;
            case 'elu_sport_2027':
                this.renderSportCampagneBackoffice(container, 'elu');
                break;
            case 'elu_synthese':
                this.renderEluSyntheseGlobale(container);
                break;

            default:
                this.renderCdgDashboard(container);
        }
        if (window.lucide) window.lucide.createIcons();
    },


};

// Export ES6 si utilisé via bundler/modules natifs
if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.Core;
}
