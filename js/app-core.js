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

    // ==========================================================================
    // PORTAIL D'AUTHENTIFICATION SUPABASE (CONNEXION & INSCRIPTION ASSOCIATION)
    // ==========================================================================,

    renderAuthScreen() {
        const authEl = document.getElementById('auth-screen');
        if (!authEl) return;
        authEl.style.display = 'flex';

        authEl.innerHTML = `
            <div class="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-5 bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200 my-6">
                <!-- Panneau Gauche Institutionnel CCMVR (2/5) -->
                <div class="lg:col-span-2 bg-gradient-to-b from-slate-900 via-indigo-950 to-slate-900 text-white p-8 flex flex-col justify-between">
                    <div class="space-y-6">
                        <div class="bg-white p-4 rounded-2xl shadow-lg inline-block">
                            <img src="logo-collectivite.png" alt="CCMVR" class="h-20 w-auto object-contain" onerror="this.style.display='none'"/>
                        </div>
                        <div class="space-y-2">
                            <div class="text-xs font-extrabold uppercase tracking-widest text-blue-400">Communauté de Communes</div>
                            <h1 class="text-xl font-black leading-snug text-white">Marches du Velay Rochebaron</h1>
                            <p class="text-xs text-slate-300 leading-relaxed pt-1">
                                Portail unifié de gestion des subventions associatives, du conventionnement pluriannuel et de valorisation des concours en nature.
                            </p>
                        </div>
                    </div>

                    <div class="pt-6 border-t border-slate-800/80 space-y-2.5 text-[11px] text-slate-300">
                        <div class="flex items-center gap-2 font-bold text-slate-200">
                            <i data-lucide="shield-check" class="w-4 h-4 text-emerald-400 shrink-0"></i>
                            <span>Accès sécurisé & données chiffrées (RGPD)</span>
                        </div>
                        <p class="leading-relaxed text-slate-400">
                            Assistance associations & services : <a href="mailto:${window.CCMVR.CONFIG.COLLECTIVITE_EMAIL_CONTACT}" class="text-blue-300 hover:text-white underline font-semibold">${window.CCMVR.CONFIG.COLLECTIVITE_EMAIL_CONTACT}</a>
                        </p>
                        <button type="button" onclick="CCMVR.App.openLegalRgpdModal()" class="text-[11px] text-slate-400 hover:text-white underline font-semibold">
                            Mentions légales & politique RGPD
                        </button>
                    </div>
                </div>

                <!-- Panneau Droit : Formulaire de Connexion Supabase Auth (3/5) -->
                <div class="lg:col-span-3 p-6 sm:p-10 flex flex-col justify-center space-y-5">

                    <!-- Bascule Connexion Portail vs Agent Technique Terrain -->
                    <div class="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 border border-slate-200 text-xs font-extrabold">
                        <button type="button" id="tab-login-portal" onclick="CCMVR.App.switchLoginMode('portal')" class="py-2.5 px-3 rounded-xl bg-white text-slate-900 shadow-xs transition">
                            🏛️ Portail / Association
                        </button>
                        <button type="button" id="tab-login-tech" onclick="CCMVR.App.switchLoginMode('tech')" class="py-2.5 px-3 rounded-xl text-slate-600 hover:text-slate-900 transition">
                            🔧 Agent Technique (Mobile)
                        </button>
                    </div>

                    <div id="login-panel-portal" class="space-y-4">
                        <div>
                            <span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                                Authentification Sécurisée
                            </span>
                            <h2 class="text-2xl font-black text-slate-900 mt-2">Connexion à votre espace</h2>
                            <p class="text-xs text-slate-500 mt-1">
                                Saisissez votre adresse e-mail professionnelle ou associative et votre mot de passe.
                            </p>
                        </div>

                        <form onsubmit="CCMVR.App.handleLoginSubmit(event)" class="space-y-4">
                            <div>
                                <label class="block text-xs font-bold text-slate-700 mb-1.5">Adresse e-mail ou identifiant *</label>
                                <input type="text" id="login-email" required value="" placeholder="pole@ccmvr.fr ou contact@association.fr" class="input-clean font-semibold"/>
                            </div>
                            <div>
                                <div class="flex items-center justify-between mb-1.5">
                                    <label class="block text-xs font-bold text-slate-700">Mot de passe *</label>
                                    <button type="button" onclick="CCMVR.App.openForgotPasswordModal()" class="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline transition">
                                        Mot de passe oublié ?
                                    </button>
                                </div>
                                <input type="password" id="login-password" required value="" placeholder="Votre mot de passe" class="input-clean"/>
                            </div>

                            <label class="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                <input type="checkbox" id="login-remember" checked class="rounded border-slate-300 text-blue-600"/>
                                <span>Rester connecté sur cet appareil</span>
                            </label>

                            <div id="login-error-box" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium"></div>

                            <button type="submit" class="w-full py-3 btn-accent text-xs font-extrabold uppercase tracking-wider shadow-lg">
                                Se connecter au portail →
                            </button>
                        </form>
                    </div>

                    <div id="login-panel-tech" class="hidden space-y-4">
                        <div>
                            <span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200">
                                Accès Mobile Terrain • Services Techniques
                            </span>
                            <h2 class="text-2xl font-black text-slate-900 mt-2">Connexion Agent Technique</h2>
                            <p class="text-xs text-slate-500 mt-1">
                                Saisissez l'identifiant court et le code fournis par votre responsable (session mémorisée automatiquement).
                            </p>
                        </div>

                        <form onsubmit="CCMVR.App.handleTechAgentLoginSubmit(event)" class="space-y-4">
                            <div>
                                <label class="block text-xs font-bold text-slate-700 mb-1.5">Identifiant agent *</label>
                                <input type="text" id="login-tech-id" required autocapitalize="none" autocomplete="username" placeholder="Ex: j.dupont" class="input-clean font-mono-code font-bold text-base py-3"/>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-slate-700 mb-1.5">Code d'accès *</label>
                                <input type="password" id="login-tech-code" required autocomplete="current-password" placeholder="Votre code" class="input-clean font-mono-code font-bold text-base py-3"/>
                            </div>

                            <label class="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                <input type="checkbox" id="login-tech-remember" checked class="rounded border-slate-300 text-emerald-600"/>
                                <span>Rester connecté sur ce téléphone</span>
                            </label>

                            <div id="login-tech-error-box" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium"></div>

                            <button type="submit" class="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-lg">
                                🔧 Accéder à ma fiche terrain →
                            </button>
                        </form>
                    </div>

                    <!-- Bouton Installation Application Téléphone (PWA) -->
                    <div id="auth-pwa-install-banner" class="${window.CCMVR_PWA?.isStandalone ? 'hidden' : ''} p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                        <div class="text-[11px] text-slate-700 leading-snug">
                            <strong class="block text-slate-900">📲 Utiliser comme une application sur téléphone</strong>
                            <span>Ajoutez l'icône CCMVR sur votre écran d'accueil (Android & iPhone).</span>
                        </div>
                        <button type="button" onclick="CCMVR.App.triggerPwaInstall()" class="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold shrink-0">
                            Installer l'app
                        </button>
                    </div>

                    <div class="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <span class="text-slate-500">Nouvelle association sur le territoire ?</span>
                        <button type="button" onclick="CCMVR.App.handleStartNewAssociationSignup()" class="px-4 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl font-extrabold transition shadow-sm">
                            + Créer un compte Association (SIREN / RNA)
                        </button>
                    </div>
                </div>
            </div>
        `;
        document.getElementById('mobile-tech-nav')?.classList.add('hidden');
        if (window.lucide) window.lucide.createIcons();
    },

    switchLoginMode(mode) {
        const pPanel = document.getElementById('login-panel-portal');
        const tPanel = document.getElementById('login-panel-tech');
        const pTab = document.getElementById('tab-login-portal');
        const tTab = document.getElementById('tab-login-tech');
        if (!pPanel || !tPanel) return;
        if (mode === 'tech') {
            pPanel.classList.add('hidden');
            tPanel.classList.remove('hidden');
            if (pTab) pTab.className = 'py-2.5 px-3 rounded-xl text-slate-600 hover:text-slate-900 transition';
            if (tTab) tTab.className = 'py-2.5 px-3 rounded-xl bg-white text-emerald-800 shadow-xs transition';
            setTimeout(() => document.getElementById('login-tech-id')?.focus(), 30);
        } else {
            tPanel.classList.add('hidden');
            pPanel.classList.remove('hidden');
            if (tTab) tTab.className = 'py-2.5 px-3 rounded-xl text-slate-600 hover:text-slate-900 transition';
            if (pTab) pTab.className = 'py-2.5 px-3 rounded-xl bg-white text-slate-900 shadow-xs transition';
        }
    },

    async handleTechAgentLoginSubmit(e) {
        e.preventDefault();
        const identifiant = document.getElementById('login-tech-id')?.value;
        const code = document.getElementById('login-tech-code')?.value;
        const rememberMe = document.getElementById('login-tech-remember')?.checked !== false;
        const errBox = document.getElementById('login-tech-error-box');
        if (errBox) errBox.classList.add('hidden');

        this.showLoader(true);
        try {
            const { user } = await window.CCMVR.Store.loginTechAgent(identifiant, code, rememberMe);
            document.getElementById('auth-screen').style.display = 'none';
            this.syncDefaultTabForRole();
            this.renderHeader();
            this.renderNavigation();
            this.renderMainView();
            this.toast(`Connexion terrain validée — Bonjour ${user.nom}`, 'success');
        } catch (err) {
            if (errBox) {
                errBox.textContent = err.message;
                errBox.classList.remove('hidden');
            }
        } finally {
            this.showLoader(false);
        }
    },

    refreshPwaInstallButtons() {
        const isStandalone = Boolean(window.CCMVR_PWA?.isStandalone);
        const authBanner = document.getElementById('auth-pwa-install-banner');
        const headerBtn = document.getElementById('btn-header-pwa-install');
        if (authBanner) authBanner.classList.toggle('hidden', isStandalone);
        if (headerBtn) headerBtn.classList.toggle('hidden', isStandalone);
    },

    async triggerPwaInstall() {
        const promptEvt = window.CCMVR_PWA?.deferredPrompt;
        if (promptEvt) {
            promptEvt.prompt();
            const choice = await promptEvt.userChoice.catch(() => ({ outcome: 'dismissed' }));
            if (choice.outcome === 'accepted') {
                window.CCMVR_PWA.deferredPrompt = null;
                this.toast('Application installée sur votre écran d\'accueil !', 'success');
            }
            return;
        }
        this.openIosPwaInstallGuideModal();
    },

    openIosPwaInstallGuideModal() {
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;
        const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <h3 id="universal-modal-title" class="font-black text-base text-white">📲 Installer l'application CCMVR sur téléphone</h3>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-300 hover:text-white font-bold">✕</button>
            </div>
            <div class="p-6 space-y-4 text-xs text-slate-700 leading-relaxed">
                ${isIos ? `
                    <div class="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
                        <div class="font-extrabold text-blue-950">Sur iPhone / iPad (Safari) :</div>
                        <ol class="list-decimal list-inside space-y-1.5">
                            <li>Appuyez sur le bouton <strong>Partager</strong> (carré avec flèche vers le haut) en bas de l'écran Safari.</li>
                            <li>Faites défiler et touchez <strong>« Sur l'écran d'accueil »</strong>, puis validez <strong>Ajouter</strong>.</li>
                        </ol>
                    </div>
                ` : `
                    <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                        <div class="font-extrabold text-emerald-950">Sur Android (Chrome / Edge) :</div>
                        <ol class="list-decimal list-inside space-y-1.5">
                            <li>Ouvrez le menu <strong>⋮</strong> (en haut à droite du navigateur).</li>
                            <li>Touchez <strong>« Installer l'application »</strong> ou <strong>« Ajouter à l'écran d'accueil »</strong>.</li>
                        </ol>
                    </div>
                `}
                <p class="text-[11px] text-slate-500">
                    Une fois ajoutée, l'application s'ouvre en plein écran comme une application native, mémorise votre connexion et fonctionne même en zone sans réseau.
                </p>
                <div class="text-right">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-5 py-2 bg-slate-900 text-white rounded-xl font-bold">Compris</button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    },

    async handleLoginSubmit(e) {
        e.preventDefault();
        const email = document.getElementById('login-email')?.value;
        const pass = document.getElementById('login-password')?.value;
        const rememberMe = document.getElementById('login-remember')?.checked !== false;
        const errBox = document.getElementById('login-error-box');
        if (errBox) errBox.classList.add('hidden');

        this.showLoader(true);
        try {
            const { user } = await window.CCMVR.Store.loginWithEmailPassword(email, pass, rememberMe);
            if (user?.role === 'association' && window.CCMVR.Store.currentProfile?.access_status && window.CCMVR.Store.currentProfile.access_status !== 'actif') {
                this.renderRestrictedAccessScreen();
                return;
            }
            document.getElementById('auth-screen').style.display = 'none';
            this.syncDefaultTabForRole();
            this.renderHeader();
            this.renderNavigation();
            this.renderMainView();
            this.toast(`Authentification validée — Bienvenue ${user.nom}`, 'success');
        } catch (err) {
            if (errBox) {
                errBox.textContent = err.message;
                errBox.classList.remove('hidden');
            }
        } finally {
            this.showLoader(false);
        }
    },

    openForgotPasswordModal() {
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        const currentEmail = document.getElementById('login-email')?.value || '';
        const esc = window.CCMVR.escapeHtml;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-slate-900 to-indigo-950 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-blue-500/20 text-blue-300 flex items-center justify-center font-bold">
                        <i data-lucide="key-round" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 id="universal-modal-title" class="font-extrabold text-white text-base">Mot de passe oublié</h3>
                        <p class="text-[11px] text-blue-200">Lien officiel sécurisé Supabase Auth</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-white p-1 rounded-md transition">✕</button>
            </div>

            <div class="p-6 space-y-4 text-xs">
                <p class="text-slate-600 leading-relaxed">
                    Saisissez l'adresse e-mail de votre compte. Un <b>lien de réinitialisation sécurisé et à usage unique</b> vous sera envoyé par e-mail (valable 1 heure).
                </p>

                <form onsubmit="CCMVR.App.handleRequestPasswordReset(event)" class="space-y-4">
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Votre adresse e-mail *</label>
                        <input type="email" id="reset-email-input" required value="${esc(currentEmail)}" placeholder="contact@association.fr" class="input-clean font-semibold"/>
                    </div>

                    <div id="reset-error-box" class="hidden p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium"></div>
                    <div id="reset-success-box" class="hidden p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium"></div>

                    <div class="pt-2 flex items-center justify-end gap-2">
                        <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-bold hover:bg-slate-100 transition">
                            Fermer
                        </button>
                        <button type="submit" id="reset-submit-btn" class="px-5 py-2 btn-accent font-bold rounded-lg shadow-sm">
                            Envoyer le lien par e-mail →
                        </button>
                    </div>
                </form>
            </div>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    async handleRequestPasswordReset(e) {
        e.preventDefault();
        const emailInput = document.getElementById('reset-email-input')?.value?.trim().toLowerCase();
        const errBox = document.getElementById('reset-error-box');
        const okBox = document.getElementById('reset-success-box');
        const submitBtn = document.getElementById('reset-submit-btn');

        if (errBox) errBox.classList.add('hidden');
        if (okBox) okBox.classList.add('hidden');

        if (!emailInput || !emailInput.includes('@')) {
            if (errBox) {
                errBox.textContent = 'Veuillez saisir une adresse e-mail valide.';
                errBox.classList.remove('hidden');
            }
            return;
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Envoi en cours...';
        }

        try {
            await window.CCMVR.Store.requestPasswordReset(emailInput);
            if (okBox) {
                okBox.innerHTML = `✓ Si un compte correspond à <b>${window.CCMVR.escapeHtml(emailInput)}</b>, un lien de réinitialisation vient d'être envoyé. Consultez votre boîte mail (et vos courriers indésirables).`;
                okBox.classList.remove('hidden');
            }
            this.toast('Demande de réinitialisation transmise.', 'success');
        } catch (err) {
            if (errBox) {
                errBox.textContent = 'Erreur lors de l\'envoi : ' + err.message;
                errBox.classList.remove('hidden');
            }
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Envoyer le lien par e-mail →';
            }
        }
    },

    openSetNewPasswordModal() {
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-gradient-to-r from-slate-900 to-indigo-950 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold">
                        <i data-lucide="shield-check" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 id="universal-modal-title" class="font-extrabold text-white text-base">Nouveau mot de passe</h3>
                        <p class="text-[11px] text-blue-200">Session de réinitialisation vérifiée</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-white p-1 rounded-md transition">✕</button>
            </div>

            <form onsubmit="CCMVR.App.handleConfirmSetNewPassword(event)" class="p-6 space-y-4 text-xs">
                <div class="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg">
                    Votre lien a été validé. Définissez ci-dessous votre nouveau mot de passe personnel.
                </div>

                <div>
                    <label class="block font-bold text-slate-700 mb-1">Nouveau mot de passe * (6 car. min.)</label>
                    <input type="password" id="reset-new-password" required minlength="6" placeholder="Votre nouveau mot de passe" class="input-clean"/>
                </div>

                <div>
                    <label class="block font-bold text-slate-700 mb-1">Confirmez le nouveau mot de passe *</label>
                    <input type="password" id="reset-confirm-password" required minlength="6" placeholder="Répétez le mot de passe" class="input-clean"/>
                </div>

                <div id="reset-error-box-2" class="hidden p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium"></div>

                <div class="pt-2 flex items-center justify-end gap-2">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-bold hover:bg-slate-100 transition">
                        Annuler
                    </button>
                    <button type="submit" class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg shadow-sm transition">
                        Enregistrer le mot de passe →
                    </button>
                </div>
            </form>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    async handleConfirmSetNewPassword(e) {
        e.preventDefault();
        const newPass = document.getElementById('reset-new-password')?.value || '';
        const confirmPass = document.getElementById('reset-confirm-password')?.value || '';
        const errBox = document.getElementById('reset-error-box-2');

        const showError = (msg) => {
            if (errBox) {
                errBox.textContent = msg;
                errBox.classList.remove('hidden');
            }
        };

        if (newPass.length < 6) {
            showError('Le mot de passe doit comporter au moins 6 caractères.');
            return;
        }
        if (newPass !== confirmPass) {
            showError('Les deux mots de passe ne correspondent pas.');
            return;
        }

        this.showLoader(true);
        try {
            await window.CCMVR.Store.updateLoggedUserPassword(newPass);
            if (window.location.hash && window.location.hash.includes('type=recovery')) {
                history.replaceState(null, '', window.location.pathname + window.location.search);
            }
            this.closeModal();
            this.toast('✓ Votre mot de passe a été mis à jour avec succès !', 'success');
        } catch (err) {
            showError('Erreur lors de la mise à jour : ' + err.message);
        } finally {
            this.showLoader(false);
        }
    },

    openLegalRgpdModal() {
        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        const emailContact = window.CCMVR?.CONFIG?.COLLECTIVITE_EMAIL_CONTACT || 'contact@marchesduvelayrochebaron.fr';
        const esc = window.CCMVR.escapeHtml;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden my-8 animate-scale-in';
        content.innerHTML = `
            <div class="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-blue-500/20 text-blue-300 flex items-center justify-center font-bold">
                        <i data-lucide="scale" class="w-5 h-5"></i>
                    </div>
                    <div>
                        <h3 id="universal-modal-title" class="font-extrabold text-white text-base">Mentions légales & Protection des données (RGPD)</h3>
                        <p class="text-[11px] text-slate-300">Communauté de Communes Marches du Velay Rochebaron</p>
                    </div>
                </div>
                <button type="button" onclick="CCMVR.App.closeModal()" class="text-slate-300 hover:text-white p-1 rounded-md transition">✕</button>
            </div>
            <div class="p-6 space-y-4 text-xs text-slate-700 max-h-[75vh] overflow-y-auto leading-relaxed">
                <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div class="font-extrabold text-slate-900 uppercase text-[11px]">Éditeur & Responsable de publication</div>
                    <p><b>Communauté de Communes Marches du Velay Rochebaron (CCMVR)</b> — Établissement Public de Coopération Intercommunale (EPCI).</p>
                    <p><b>Siège social :</b> 138 avenue de la Gare, 43210 Bas-en-Basset (Haute-Loire).</p>
                    <p><b>Directrice de la publication :</b> Madame la Présidente de la CCMVR, en exercice.</p>
                    <p><b>Contact officiel & Délégué à la Protection des Données (DPO / DPD) :</b> <a href="mailto:${esc(emailContact)}" class="text-blue-700 font-bold underline">${esc(emailContact)}</a></p>
                </div>
                <div class="space-y-1.5">
                    <div class="font-extrabold text-slate-900 uppercase text-[11px]">Finalité, Base légale & Durées de conservation (RGPD)</div>
                    <p>Les données collectées (identité des représentants légaux, coordonnées associatives, IBAN, pièces comptables et justificatives, suivis techniques) sont traitées exclusivement pour l'instruction, l'attribution, le conventionnement et le contrôle des subventions et mises à disposition communautaires (exécution d'une mission d'intérêt public — Art. 6.1.e du RGPD — et obligations légales — Art. 6.1.c).</p>
                    <p><b>Durées de conservation :</b> 10 ans pour les pièces comptables et dossiers de subventions en base active/intermédiaire (Code de commerce et prescriptions financières publiques), puis tri et versement éventuel aux archives publiques conformément au Code du patrimoine.</p>
                </div>
                <div class="space-y-1.5">
                    <div class="font-extrabold text-slate-900 uppercase text-[11px]">Hébergement, Sous-traitants & Transferts hors-UE</div>
                    <ul class="list-disc pl-5 space-y-1">
                        <li><b>Interface applicative :</b> GitHub Pages (GitHub, Inc. / Microsoft — États-Unis, fichiers statiques sans donnée nominative intégrée ; transferts techniques encadrés par les Clauses Contractuelles Types (CCT) de la Commission européenne).</li>
                        <li><b>Base de données, Stockage & Authentification :</b> Supabase (PostgreSQL chiffré hébergé dans l'Union européenne, contrôle d'accès strict par Row Level Security).</li>
                        <li><b>Messagerie transactionnelle :</b> Brevo (envoi sécurisé des notifications officielles de suivi de dossier et codes de vérification).</li>
                        <li><b>Référentiels publics :</b> API Annuaire des Entreprises / API Entreprise DINUM (pré-remplissage administratif via SIRET/RNA).</li>
                    </ul>
                </div>
                <div class="space-y-1.5">
                    <div class="font-extrabold text-slate-900 uppercase text-[11px]">Vos droits & Réclamation</div>
                    <p>Conformément au Règlement (UE) 2016/679 (RGPD) et à la loi Informatique et Libertés, vous disposez d'un droit d'accès, de rectification, d'opposition, de limitation du traitement et, sous réserve des obligations légales et d'intérêt public (Art. 17.3.b et 17.3.d du RGPD), d'effacement de vos données en écrivant au DPO / contact officiel : <a href="mailto:${esc(emailContact)}" class="text-blue-700 font-bold underline">${esc(emailContact)}</a>.</p>
                    <p>Si vous estimez que vos droits ne sont pas respectés, vous pouvez introduire une réclamation auprès de l'autorité de contrôle compétente : la <b>CNIL</b> (<a href="https://www.cnil.fr" target="_blank" rel="noopener" class="text-blue-700 font-bold underline">https://www.cnil.fr</a>).</p>
                </div>
                <div class="pt-2 flex justify-end">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-5 py-2 btn-accent rounded-xl font-extrabold">Fermer</button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    handleStartNewAssociationSignup() {
        const authEl = document.getElementById('auth-screen');
        if (!authEl) return;
        authEl.style.display = 'flex';

        authEl.innerHTML = `
            <div class="max-w-4xl w-full bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200 my-6">
                <!-- En-tête officiel -->
                <div class="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-8 py-5 flex items-center justify-between">
                    <div class="flex items-center gap-4">
                        <div class="bg-white p-2 rounded-xl shadow">
                            <img src="logo-collectivite.png" alt="CCMVR" class="h-10 w-auto object-contain" onerror="this.style.display='none'"/>
                        </div>
                        <div>
                            <div class="text-[10px] font-extrabold uppercase tracking-widest text-blue-400">Portail Extranet Associatif CCMVR</div>
                            <h2 class="text-lg font-black text-white">Inscription de l'Association (Loi 1901)</h2>
                        </div>
                    </div>
                    <button type="button" onclick="CCMVR.App.renderAuthScreen()" class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition">
                        ← Retour à la connexion
                    </button>
                </div>

                <form onsubmit="CCMVR.App.handleSignupSubmit(event)" class="p-6 sm:p-8 space-y-6 max-h-[82vh] overflow-y-auto">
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

                    <!-- Étape 1 : Saisie unique du SIRET et auto-complétion certifiée -->
                    <div class="p-5 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50/60 border-2 border-blue-200 space-y-3">
                        <div class="flex items-center justify-between gap-2">
                            <div class="text-xs font-black text-blue-950 uppercase tracking-wider flex items-center gap-2">
                                <span>1. Identification Légale par SIRET / SIREN</span>
                                <span class="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold">API Recherche d'Entreprises • État / INSEE</span>
                            </div>
                        </div>
                        <p class="text-[11.5px] text-blue-900 leading-relaxed">
                            Saisissez les <strong>14 chiffres du SIRET</strong> (ou les 9 chiffres du SIREN) de votre structure. Les informations officielles du siège et de l'immatriculation préfectorale sont directement récupérées auprès des répertoires nationaux.
                        </p>
                        <div>
                            <label class="block text-xs font-bold text-slate-800 mb-1.5">N° SIRET (14 chiffres) ou SIREN (9 chiffres) *</label>
                            <div class="flex flex-col sm:flex-row gap-2.5">
                                <input type="text" id="signup-siret" required placeholder="Ex: 775 599 079 00024 ou 510 098 205 00018" class="input-clean font-mono-code bg-white text-base py-2.5 font-bold text-slate-900 border-blue-300 focus:border-blue-600" onkeydown="if(event.key==='Enter'){event.preventDefault(); CCMVR.App.triggerSignupApiGouvLookup();}"/>
                                <button type="button" id="btn-signup-apigouv" onclick="CCMVR.App.triggerSignupApiGouvLookup()" class="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-extrabold whitespace-nowrap shadow-md flex items-center justify-center gap-2 transition shrink-0">
                                    <span>🔍 Charger la fiche officielle (INSEE / API Gouv)</span>
                                </button>
                            </div>
                        </div>
                        <div id="signup-apigouv-status" class="hidden rounded-xl p-3.5 text-xs font-semibold"></div>
                    </div>

                    <!-- Étape 2 : Données administratives officielles (LECTURE SEULE VERROUILLÉE) -->
                    <div class="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-2 text-slate-900 text-xs font-black uppercase tracking-wider">
                                <span class="text-base">🔒</span>
                                <span>2. Données Légales Certifiées (Lecture Seule)</span>
                                <span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">Verrouillage Juridique</span>
                            </div>
                        </div>

                        <!-- Avertissement officiel et pédagogique -->
                        <div class="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-[11px] text-amber-950 leading-relaxed space-y-1">
                            <div class="font-extrabold flex items-center gap-1.5 text-amber-900">
                                <span>ℹ️ Informations issues du répertoire Sirene (INSEE) et du RNA (Ministère de l'Intérieur) :</span>
                            </div>
                            <p>
                                Ces données sont <strong>verrouillées en lecture seule</strong> pour garantir l'exactitude des actes juridiques communautaires et éviter tout blocage ou rejet de mandatement par le comptable public (Trésor Public / DDFiP).
                            </p>
                            <p class="font-semibold text-amber-900 pt-0.5">
                                📢 <em>Si la dénomination officielle ou l'adresse du siège a changé, merci de régulariser la situation de votre association sur <a href="https://lecompteasso.associations.gouv.fr" target="_blank" rel="noopener" class="underline font-bold text-blue-800 hover:text-blue-950">Le Compte Asso / Service-Public.fr</a>.</em>
                            </p>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                            <div class="sm:col-span-2">
                                <label class="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                                    <span>Dénomination officielle (Statuts / JOAFE)</span>
                                    <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifiée</span>
                                </label>
                                <input type="text" id="signup-nom" readonly required placeholder="En attente de saisie du SIRET ci-dessus..." class="input-clean font-bold bg-slate-100 text-slate-900 border-slate-300 cursor-not-allowed"/>
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                                    <span>N° RNA (Préfecture)</span>
                                    <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifié</span>
                                </label>
                                <input type="text" id="signup-rna" readonly placeholder="En attente..." class="input-clean font-mono-code bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                            </div>
                            <div class="sm:col-span-2">
                                <label class="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                                    <span>Adresse officielle du siège social</span>
                                    <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifiée</span>
                                </label>
                                <input type="text" id="signup-adresse" readonly required placeholder="En attente..." class="input-clean bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                                    <span>N° SIRET Retenu</span>
                                    <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifié</span>
                                </label>
                                <input type="text" id="signup-siret-display" readonly placeholder="En attente..." class="input-clean font-mono-code bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                                    <span>Code Postal du siège</span>
                                    <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifié</span>
                                </label>
                                <input type="text" id="signup-cp" readonly required placeholder="En attente..." class="input-clean font-mono-code bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                            </div>
                            <div class="sm:col-span-2">
                                <label class="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                                    <span>Commune du siège</span>
                                    <span class="text-[10px] text-slate-400 font-semibold">🔒 Certifiée</span>
                                </label>
                                <input type="text" id="signup-ville" readonly required placeholder="En attente..." class="input-clean bg-slate-100 text-slate-700 border-slate-300 cursor-not-allowed"/>
                            </div>
                        </div>
                    </div>

                    <!-- Étape 3 : Représentant légal habilité & Identifiants du compte (CHAMPS LIBRES) -->
                    <div class="space-y-4 pt-2 border-t border-slate-200">
                        <div class="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                            <span>3. Représentant Légal & Accès Extranet</span>
                            <span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-bold">À compléter</span>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label class="block text-[11px] font-bold text-slate-700 mb-1">Prénom du Représentant *</label>
                                <input type="text" id="signup-rep-prenom" required placeholder="Ex: Claire" class="input-clean bg-white"/>
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-700 mb-1">Nom du Représentant *</label>
                                <input type="text" id="signup-rep-nom" required placeholder="Ex: DUMONT" class="input-clean bg-white"/>
                            </div>
                            <div>
                                <label class="block text-[11px] font-bold text-slate-700 mb-1">Qualité / Fonction *</label>
                                <input type="text" id="signup-rep-fonction" required value="Président(e)" class="input-clean bg-white"/>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                            <div>
                                <label class="block text-xs font-bold text-slate-800 mb-1">Adresse e-mail officielle de contact *</label>
                                <input type="email" id="signup-email" required placeholder="contact@mon-association.fr" class="input-clean bg-white font-semibold"/>
                                <p class="text-[10px] text-slate-500 mt-1">Sert d'identifiant et à la réception du code de validation (OTP) et des alertes de convention.</p>
                            </div>
                            <div>
                                <label class="block text-xs font-bold text-slate-800 mb-1">Mot de passe du compte *</label>
                                <div class="relative">
                                    <input type="password" id="signup-password" required value="" placeholder="Définissez un mot de passe (6 car. min)" minlength="6" class="input-clean bg-white pr-10"/>
                                    <button type="button" onclick="CCMVR.App.togglePasswordVisibility('signup-password')" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1 cursor-pointer focus:outline-none" title="Afficher / Masquer le mot de passe">
                                        👁️
                                    </button>
                                </div>
                                <p class="text-[10px] text-slate-500 mt-1">6 caractères minimum requis.</p>
                            </div>
                            <div class="sm:col-span-2 flex items-center gap-2 text-[11px] text-slate-600 bg-white p-2.5 rounded-xl border border-slate-200">
                                <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold shrink-0">Information RIB / IBAN</span>
                                <span>Aucun IBAN n'est exigé à la création du compte. Votre RIB ne sera demandé qu'ultérieurement, lors du dépôt d'un dossier de subvention financière.</span>
                            </div>
                        </div>
                    </div>

                    <!-- Étape 4 : Contrat d'Engagement Républicain -->
                    <label class="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                        <input type="checkbox" id="signup-cer" required checked class="mt-0.5 h-4 w-4 rounded border-emerald-300 text-emerald-600"/>
                        <span class="text-xs text-emerald-950 leading-relaxed">
                            <strong>Souscription au Contrat d'Engagement Républicain (Décret n° 2021-1947) :</strong>
                            J'atteste que l'association s'engage à respecter les principes de liberté, d'égalité, de fraternité et de laïcité conformément à la loi n° 2021-1109 du 24 août 2021.
                        </span>
                    </label>

                    <div id="signup-error-box" class="hidden p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium"></div>

                    <div class="flex items-center justify-between pt-2">
                        <button type="button" onclick="CCMVR.App.renderAuthScreen()" class="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50">
                            Annuler
                        </button>
                        <button type="submit" class="px-6 py-3 btn-accent text-xs font-extrabold uppercase tracking-wider shadow-lg">
                            Créer le compte & Accéder à l'Extranet Association →
                        </button>
                    </div>
                </form>
            </div>
        `;

        this.signupSirenValidated = false;
        setTimeout(() => {
            const form = authEl.querySelector('form');
            const siretInp = document.getElementById('signup-siret');
            if (form) {
                form.addEventListener('input', () => {
                    if (this.signupSirenValidated) {
                        this.applyFormVisualFeedback(authEl);
                    }
                });
                form.addEventListener('change', () => {
                    if (this.signupSirenValidated) {
                        this.applyFormVisualFeedback(authEl);
                    }
                });
            }
            if (siretInp) {
                siretInp.addEventListener('blur', () => {
                    const val = (siretInp.value || '').replace(/\s+/g, '');
                    if (val.length >= 9 && !this.signupSirenValidated) {
                        this.triggerSignupApiGouvLookup();
                    }
                });
                siretInp.addEventListener('input', () => {
                    const val = (siretInp.value || '').replace(/\s+/g, '');
                    if ((val.length === 9 || val.length === 14) && !this.signupSirenValidated) {
                        this.triggerSignupApiGouvLookup();
                    }
                });
            }
        }, 10);
    },

    async triggerSignupApiGouvLookup() {
        if (this._signupLookupInProgress) return;
        const siretInput = document.getElementById('signup-siret');
        const btn = document.getElementById('btn-signup-apigouv');
        const statusBox = document.getElementById('signup-apigouv-status');
        const query = siretInput ? siretInput.value.trim() : '';

        if (!query || query.replace(/\s+/g, '').length < 9) {
            this.toast('Veuillez saisir au moins les 9 chiffres du SIREN ou les 14 chiffres du SIRET.', 'warning');
            if (siretInput) siretInput.focus();
            return;
        }

        this._signupLookupInProgress = true;
        const defaultBtnHtml = '<i data-lucide="search" class="w-4 h-4"></i><span>Auto-compléter via API Gouv</span>';
        if (btn && !btn.dataset.origHtml) {
            btn.dataset.origHtml = btn.innerHTML || defaultBtnHtml;
        }
        const originalBtnHtml = (btn && btn.dataset.origHtml) || defaultBtnHtml;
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
                <span>Interrogation en direct du répertoire national INSEE / API Recherche d'Entreprises (api.gouv.fr)... Veuillez patienter.</span>
            `;
            statusBox.classList.remove('hidden');
        }
        this.showLoader(true);

        const setManualSignupFields = (editable) => {
            ['signup-nom', 'signup-rna', 'signup-adresse', 'signup-siret-display', 'signup-cp', 'signup-ville'].forEach(fid => {
                const el = document.getElementById(fid);
                if (!el) return;
                el.readOnly = !editable;
                el.classList.toggle('bg-slate-100', !editable);
                el.classList.toggle('cursor-not-allowed', !editable);
                el.classList.toggle('bg-white', editable);
            });
            if (editable) {
                const disp = document.getElementById('signup-siret-display');
                if (disp && !disp.value) disp.value = query;
            }
        };

        try {
            const esc = window.CCMVR.escapeHtml;
            const res = await window.CCMVR.FinanceEngine.lookupSiretApiGouv(query);
            if (!res || (res.found === false) || (!res.nom_officiel && !res.siren)) {
                setManualSignupFields(true);
                if (statusBox) {
                    statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900';
                    statusBox.innerHTML = `⚠️ ${esc(res?.error || 'Aucune structure trouvée pour ce numéro.')} Saisie manuelle déverrouillée : vous pouvez compléter les champs ci-dessous.`;
                }
                this.toast(res?.error || 'SIRET non trouvé sur API Gouv — saisie manuelle activée', 'warning');
                this.signupSirenValidated = true;
                this.applyFormVisualFeedback(document.getElementById('auth-screen'));
                return;
            }

            setManualSignupFields(false);
            if (document.getElementById('signup-nom')) document.getElementById('signup-nom').value = res.nom_officiel || '';
            if (document.getElementById('signup-siret')) document.getElementById('signup-siret').value = res.siret || query;
            if (document.getElementById('signup-siret-display')) document.getElementById('signup-siret-display').value = res.siret || query;
            const rnaEl = document.getElementById('signup-rna');
            if (rnaEl) {
                rnaEl.value = res.rna || '';
                if (!res.rna) {
                    rnaEl.readOnly = false;
                    rnaEl.classList.remove('bg-slate-100', 'cursor-not-allowed');
                    rnaEl.classList.add('bg-white');
                    rnaEl.placeholder = 'Optionnel — ex : W431000123';
                }
            }
            if (document.getElementById('signup-adresse')) document.getElementById('signup-adresse').value = res.adresse_siege || '';
            if (document.getElementById('signup-cp')) document.getElementById('signup-cp').value = res.code_postal || '';
            if (document.getElementById('signup-ville')) document.getElementById('signup-ville').value = res.ville || '';

            if (statusBox) {
                statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-emerald-50 border border-emerald-300 text-emerald-900';
                statusBox.innerHTML = `✓ Données officielles récupérées avec succès via API Gouv : <strong>${esc(res.nom_officiel)}</strong> (SIRET : ${esc(res.siret)}${res.rna ? ' — RNA : ' + esc(res.rna) : ''}).`;
            }

            // Vérifier anonymement si un compte principal existe déjà sur ce SIREN
            if (window.CCMVR.NotificationService?.checkSirenStatus) {
                const sirenCheck = await window.CCMVR.NotificationService.checkSirenStatus(res.siret || query).catch(() => null);
                if (sirenCheck?.success && sirenCheck.has_active_principal && statusBox) {
                    statusBox.innerHTML += `
                        <div class="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 font-semibold">
                            ℹ️ L'association <strong>${esc(sirenCheck.structure_nom || res.nom_officiel)}</strong> (SIREN ${esc(sirenCheck.siren)}) dispose déjà d'un Compte Principal actif.
                            Sauf si votre adresse e-mail a été pré-autorisée, votre demande sera transmise au Compte Principal pour validation avant activation de votre accès.
                        </div>
                    `;
                }
            }
            this.toast(`Données INSEE / API Gouv importées : ${res.nom_officiel}`, 'success');

            // Déclenchement de la coloration dynamique (vert clair / jaune clair / rouge clair)
            this.signupSirenValidated = true;
            this.applyFormVisualFeedback(document.getElementById('auth-screen'));
        } catch (err) {
            console.error('Erreur lookup API Gouv:', err);
            setManualSignupFields(true);
            if (statusBox) {
                statusBox.className = 'rounded-xl p-3 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-900';
                statusBox.innerHTML = `⚠️ ${window.CCMVR.escapeHtml(err.message || 'Impossible d\'interroger l\'API Gouv.')} Saisie manuelle déverrouillée : vous pouvez compléter les champs ci-dessous.`;
            }
            this.toast((err.message || 'Erreur API Gouv') + ' — saisie manuelle activée', 'warning');
            this.signupSirenValidated = true;
            this.applyFormVisualFeedback(document.getElementById('auth-screen'));
        } finally {
            this._signupLookupInProgress = false;
            this.showLoader(false);
            if (btn) {
                btn.disabled = false;
                btn.classList.remove('opacity-80', 'cursor-wait');
                btn.innerHTML = originalBtnHtml;
            }
            if (window.lucide) window.lucide.createIcons();
        }
    },

    async handleSignupSubmit(e) {
        e.preventDefault();
        const errBox = document.getElementById('signup-error-box');
        if (errBox) errBox.classList.add('hidden');

        let nom_officiel = document.getElementById('signup-nom')?.value?.trim();
        const rawSiret = document.getElementById('signup-siret')?.value?.trim() || '';

        // Si l'utilisateur a renseigné le SIRET sans cliquer préalablement sur le bouton de recherche, auto-compléter
        if (!nom_officiel && rawSiret && rawSiret.replace(/\s+/g, '').length >= 9) {
            await this.triggerSignupApiGouvLookup();
            nom_officiel = document.getElementById('signup-nom')?.value?.trim();
        }

        if (!nom_officiel) {
            if (errBox) {
                errBox.textContent = "Veuillez saisir votre numéro SIRET officiel (14 chiffres) et charger votre fiche certifiée avant de continuer.";
                errBox.classList.remove('hidden');
            }
            this.toast("Numéro SIRET requis pour charger la fiche officielle.", "warning");
            document.getElementById('signup-siret')?.focus();
            return;
        }
        const nom_dusage = nom_officiel;
        const siret = document.getElementById('signup-siret')?.value?.trim();
        const rna = document.getElementById('signup-rna')?.value?.trim();
        const adresse_siege = document.getElementById('signup-adresse')?.value?.trim();
        const code_postal = document.getElementById('signup-cp')?.value?.trim();
        const ville = document.getElementById('signup-ville')?.value?.trim();
        const representant_prenom = document.getElementById('signup-rep-prenom')?.value?.trim();
        const representant_nom = document.getElementById('signup-rep-nom')?.value?.trim();
        const representant_fonction = document.getElementById('signup-rep-fonction')?.value?.trim() || 'Président(e)';
        const email = document.getElementById('signup-email')?.value?.trim();
        const password = document.getElementById('signup-password')?.value?.trim();
        if (!password || password.length < 6) {
            if (errBox) {
                errBox.textContent = "Veuillez choisir un mot de passe d'au moins 6 caractères pour votre compte.";
                errBox.classList.remove('hidden');
            }
            this.toast("Mot de passe requis (6 caractères minimum).", "warning");
            document.getElementById('signup-password')?.focus();
            return;
        }
        const cer_souscrit = document.getElementById('signup-cer')?.checked !== false;

        this.showLoader(true);
        try {
            this.pendingSignup = {
                payload: {
                    nom_officiel,
                    nom_dusage,
                    siret,
                    rna,
                    adresse_siege,
                    code_postal,
                    ville,
                    representant_prenom,
                    representant_nom,
                    representant_fonction,
                    email,
                    password,
                    cer_souscrit
                }
            };

            // Génération, hashage et envoi du code OTP strictement côté serveur (Edge Function)
            if (window.CCMVR.NotificationService) {
                const mailRes = await window.CCMVR.NotificationService.requestSignupOtp({
                    email,
                    nomAsso: nom_officiel
                });
                if (!mailRes || mailRes.success === false) {
                    this.pendingSignup = null;
                    throw new Error(`Impossible d'envoyer l'e-mail de vérification (${mailRes?.error || 'erreur relais messagerie'}). Veuillez réessayer ou contacter la CCMVR.`);
                }
            }

            // Bascule vers l'écran de saisie du code de vérification
            this.renderSignupOtpScreen();
            this.toast(`Code d'activation envoyé par e-mail à ${email} !`, 'info');
        } catch (err) {
            if (errBox) {
                errBox.textContent = err.message || 'Erreur lors de l\'envoi du code d\'activation.';
                errBox.classList.remove('hidden');
            }
        } finally {
            this.showLoader(false);
        }
    },

    renderSignupOtpScreen() {
        const authEl = document.getElementById('auth-screen');
        if (!authEl || !this.pendingSignup) return;
        const p = this.pendingSignup.payload;

        authEl.innerHTML = `
            <div class="max-w-xl w-full bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200 my-6 animate-scale-in">
                <div class="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-8 py-5 flex items-center justify-between">
                    <div class="flex items-center gap-3">
                        <div class="w-10 h-10 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center font-bold text-lg border border-teal-400/30">
                            ✉️
                        </div>
                        <div>
                            <div class="text-[10px] font-extrabold uppercase tracking-widest text-teal-300">Sécurité CCMVR</div>
                            <h2 class="text-base font-black text-white">Vérification de votre adresse e-mail</h2>
                        </div>
                    </div>
                    <button type="button" onclick="CCMVR.App.renderAuthScreen()" class="p-1.5 text-slate-400 hover:text-white rounded-lg">✕</button>
                </div>

                <div class="p-8 space-y-5 text-xs">
                    <div class="p-4 bg-teal-50 border border-teal-200 rounded-2xl text-teal-950 space-y-1">
                        <div class="font-extrabold flex items-center gap-1.5 text-teal-900">
                            <i data-lucide="mail-check" class="w-4 h-4 text-teal-600"></i>
                            Code de validation envoyé par e-mail
                        </div>
                        <p class="text-teal-800 text-[11px] leading-relaxed">
                            Un code de confirmation temporaire à 6 chiffres a été envoyé à l'adresse de votre structure :
                            <br><strong class="font-mono-code text-teal-950 text-xs">${window.CCMVR.escapeHtml(p.email)}</strong>
                        </p>
                    </div>

                    <form onsubmit="CCMVR.App.handleConfirmSignupOtp(event)" class="space-y-4">
                        <div>
                            <label class="block text-xs font-bold text-slate-800 mb-2 text-center uppercase tracking-wider">
                                Saisissez le code secret à 6 chiffres :
                            </label>
                            <input type="text" id="signup-otp-input" required maxlength="6" pattern="[0-9]{6}" autocomplete="one-time-code" placeholder="• • • • • •" class="w-full text-center tracking-[12px] font-mono-code font-black text-2xl py-3 border-2 border-indigo-200 rounded-xl focus:border-indigo-600 focus:outline-none bg-slate-50"/>
                            <div id="signup-otp-error" class="hidden mt-2 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold text-center"></div>
                        </div>

                        <div class="flex flex-col gap-2 pt-2">
                            <button type="submit" class="w-full py-3 btn-accent text-xs font-black shadow-lg flex items-center justify-center gap-2">
                                ✓ Confirmer l'adresse e-mail & Activer mon compte
                            </button>
                            <button type="button" onclick="CCMVR.App.resendSignupOtp()" class="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition text-[11px]">
                                🔄 Renvoyer un nouveau code par e-mail
                            </button>
                            <button type="button" onclick="CCMVR.App.handleStartNewAssociationSignup()" class="w-full py-2 text-slate-500 hover:text-slate-700 text-[11px] font-medium text-center">
                                ← Modifier l'adresse ou les informations d'inscription
                            </button>

                        </div>
                    </form>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    async handleConfirmSignupOtp(e) {
        e.preventDefault();
        const errBox = document.getElementById('signup-otp-error');
        if (errBox) errBox.classList.add('hidden');

        const inputCode = (document.getElementById('signup-otp-input')?.value || '').trim();
        if (!this.pendingSignup) {
            this.toast('Session d\'inscription expirée, veuillez recommencer.', 'error');
            this.handleStartNewAssociationSignup();
            return;
        }

        if (!/^\d{6}$/.test(inputCode)) {
            if (errBox) {
                errBox.textContent = 'Veuillez saisir le code numérique à 6 chiffres reçu par e-mail.';
                errBox.classList.remove('hidden');
            }
            return;
        }

        this.showLoader(true);
        try {
            const payload = this.pendingSignup.payload;
            const signupRes = await window.CCMVR.Store.registerNewAssociationAccount(payload, inputCode);
            const { structure, pending_validation } = signupRes;
            this.pendingSignup = null;

            if (pending_validation || window.CCMVR.Store.currentProfile?.access_status !== 'actif') {
                this.renderRestrictedAccessScreen();
                this.toast(`Demande transmise au compte principal de « ${structure?.nom_officiel || payload.nom_officiel} ».`, 'info');
                return;
            }

            document.getElementById('auth-screen').style.display = 'none';
            if (structure && structure.id) {
                window.CCMVR.Store.activeStructureId = structure.id;
            }
            this.currentTab = 'asso_profil';
            this.renderHeader();
            this.renderNavigation();
            this.renderMainView();
            this.toast(`✓ Adresse e-mail vérifiée ! Bienvenue sur l'espace de « ${structure.nom_officiel} ».`, 'success');
        } catch (err) {
            if (errBox) {
                errBox.textContent = err.message || 'Erreur lors de l\'activation du compte.';
                errBox.classList.remove('hidden');
            }
        } finally {
            this.showLoader(false);
        }
    },

    async resendSignupOtp() {
        if (!this.pendingSignup) return;
        this.showLoader(true);
        try {
            if (window.CCMVR.NotificationService) {
                const mailRes = await window.CCMVR.NotificationService.requestSignupOtp({
                    email: this.pendingSignup.payload.email,
                    nomAsso: this.pendingSignup.payload.nom_officiel
                });
                if (!mailRes || mailRes.success === false) {
                    this.toast(`Échec de réexpédition de l'e-mail : ${mailRes?.error || 'erreur relais messagerie'}`, 'error');
                    return;
                }
            }
            this.toast('Nouveau code envoyé par e-mail !', 'info');
            const inp = document.getElementById('signup-otp-input');
            if (inp) { inp.value = ''; inp.focus(); }
        } catch (err) {
            this.toast('Erreur réexpédition : ' + err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    renderRestrictedAccessScreen() {
        const authEl = document.getElementById('auth-screen');
        if (!authEl) return;
        const store = window.CCMVR.Store;
        const esc = window.CCMVR.escapeHtml;
        const status = store.currentProfile?.access_status || 'en_attente';
        const email = store.currentProfile?.email || store.loggedInEmail || '';

        const statusMeta = status === 'suspendu'
            ? {
                badge: 'Accès Suspendu',
                badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
                title: 'Votre accès est temporairement suspendu',
                desc: 'Le titulaire du compte principal de votre association (ou l\'administrateur CCMVR) a suspendu votre accès. Aucune donnée de l\'association n\'a été supprimée. Rapprochez-vous du compte principal pour réactivation.'
            }
            : status === 'revoque'
                ? {
                    badge: 'Accès Révoqué',
                    badgeCls: 'bg-rose-100 text-rose-900 border-rose-300',
                    title: 'Votre accès a été révoqué ou refusé',
                    desc: 'Cet accès n\'est plus autorisé pour cette association. Si vous pensez qu\'il s\'agit d\'une erreur, contactez le compte principal de votre association ou le Contrôle de Gestion CCMVR.'
                }
                : {
                    badge: 'En attente de validation',
                    badgeCls: 'bg-blue-100 text-blue-900 border-blue-300',
                    title: 'Demande d\'accès en attente de validation',
                    desc: 'Votre adresse e-mail a bien été vérifiée. Le Compte Principal de votre association a été notifié par e-mail et doit accepter votre demande dans son onglet « Paramètres & Accès » avant que vous puissiez accéder aux données.'
                };

        authEl.style.display = 'flex';
        authEl.innerHTML = `
            <div class="max-w-lg w-full bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200 my-6 p-8 space-y-5 text-center">
                <div class="inline-flex px-3 py-1 rounded-full text-xs font-extrabold border ${statusMeta.badgeCls}">
                    ${esc(statusMeta.badge)}
                </div>
                <h2 class="text-xl font-black text-slate-900">${esc(statusMeta.title)}</h2>
                <p class="text-xs text-slate-600 leading-relaxed">${esc(statusMeta.desc)}</p>
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono-code font-bold text-slate-700">
                    ${esc(email)}
                </div>
                <div class="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
                    <button type="button" onclick="CCMVR.App.refreshRestrictedAccessStatus()" class="px-5 py-2.5 btn-accent text-xs font-extrabold rounded-xl shadow">
                        ↻ Vérifier si mon accès est activé
                    </button>
                    <button type="button" onclick="CCMVR.App.handleLogout()" class="px-5 py-2.5 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50">
                        Se déconnecter
                    </button>
                </div>
            </div>
        `;
    },

    async refreshRestrictedAccessStatus() {
        this.showLoader(true);
        try {
            const prof = await window.CCMVR.Store.refreshCurrentProfile();
            if (prof?.access_status === 'actif') {
                document.getElementById('auth-screen').style.display = 'none';
                this.syncDefaultTabForRole();
                this.renderHeader();
                this.renderNavigation();
                this.renderMainView();
                this.toast('✓ Votre accès est désormais actif !', 'success');
            } else {
                this.renderRestrictedAccessScreen();
                this.toast('Statut inchangé pour le moment.', 'info');
            }
        } finally {
            this.showLoader(false);
        }
    },

    async handleLogout() {
        if (this._assoApiSyncedSirens) this._assoApiSyncedSirens.clear();
        await window.CCMVR.Store.logout();
        this.renderAuthScreen();
        this.toast('Vous êtes déconnecté.', 'info');
    },

    // Contrôle de la largeur et du masquage du volet latéral gauche,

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
                { id: 'pole_criteres', label: `Critères & Barème ${poleCode}`, icon: 'sliders', alertCount: 0 },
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
                this.renderPoleCriteresConfig(container);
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
