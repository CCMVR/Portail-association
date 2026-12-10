// ==============================================================================
// COUCHE DE PERSISTANCE SUPABASE & GESTION D'ÉTAT CENTRALISÉE (STORE)
// Synchronisation temps réel PostgreSQL + Cache résilient + Authentification Rôles
// ==============================================================================

window.CCMVR = window.CCMVR || {};

window.CCMVR.Store = {
    supabase: null,
    accessToken: null,
    isConnected: false,
    isAuthenticated: false,
    isSuperAdmin: false,
    loggedInEmail: null,
    currentUser: null,
    currentProfile: null,
    activeMillesime: (window.CCMVR?.CONFIG?.ANNEE_PAR_DEFAUT || 2027),
    activeStructureId: null, // Pour l'espace Association

    isAssoPrincipal() {
        if (this.isSuperAdmin) return true;
        if (!this.currentUser || this.currentUser.role !== 'association') return false;
        const tier = this.currentProfile?.account_tier || this.currentUser?.account_tier || 'principal';
        const status = this.currentProfile?.access_status || this.currentUser?.access_status || 'actif';
        return status === 'actif' && tier === 'principal';
    },

    hasAssoPermission(permKey) {
        if (this.isSuperAdmin) return true;
        if (!this.currentUser || this.currentUser.role !== 'association') return true;
        const status = this.currentProfile?.access_status || this.currentUser?.access_status || 'actif';
        if (status !== 'actif') return false;
        const tier = this.currentProfile?.account_tier || this.currentUser?.account_tier || 'principal';
        if (tier === 'principal') return true;
        const perms = this.currentProfile?.asso_permissions || this.currentUser?.asso_permissions || {};
        return perms[permKey] !== false;
    },

    async refreshCurrentProfile() {
        if (!this.supabase || !this.supabase.auth) return null;
        try {
            const { data: userRes } = await this.supabase.auth.getUser();
            if (!userRes?.user) return null;
            await this._hydrateAuthenticatedSession(userRes.user);
            if (this.currentProfile?.access_status === 'actif' || this.isSuperAdmin) {
                await this.fetchAllFromSupabase();
            }
            return this.currentProfile;
        } catch (_) {
            return null;
        }
    },

    getCurrentStructure() {
        if (!this.activeStructureId && this.state.structures.length > 0) {
            this.activeStructureId = this.state.structures[0].id;
        }
        return this.state.structures.find(s => s.id === this.activeStructureId) || this.state.structures[0] || null;
    },

    state: {
        poles: [],
        structures: [],
        criteres_metiers: [],
        dossiers_subventions: [],
        valeurs_criteres: [],
        budgets_exercices: [],
        types_prestations_nature: [],
        tarifs_millesimes: [],
        prestations_nature_consommees: [],
        conventions: [],
        justificatifs_dossiers: [],
        agents_techniques: [],
        equipements_sites: [],
        interventions_techniques: [],
        offline_tech_queue: [],
        tech_tables_ready: true,
        socles_communs: {},
        tronc_commun_articles: [],
        formules_poles: {},
        annexes_poles_modeles: {},
        conventions_custom_meta: {}
    },

    _resetSensitiveState() {
        this.state.structures = [];
        this.state.dossiers_subventions = [];
        this.state.conventions = [];
        this.state.budgets_exercices = [];
        this.state.valeurs_criteres = [];
        this.state.justificatifs_dossiers = [];
        this.state.prestations_nature_consommees = [];
        this.state.interventions_techniques = [];
        this.state.profiles = [];
        this.state.conventions_custom_meta = {};
    },

    // Purge intégrale du cache local (utile lors des réinitialisations de test ou déconnexions)
    clearLocalCache(preserveTechQueue = false) {
        const keysToRemove = [
            'ccmvr_saved_structures',
            'ccmvr_custom_dossiers',
            'ccmvr_custom_conventions',
            'ccmvr_custom_budgets',
            'ccmvr_custom_valeurs_criteres',
            'ccmvr_custom_asso_accounts',
            'ccmvr_custom_conventions_meta',
            'ccmvr_conventions_custom_meta',
            'ccmvr_custom_grilles_poles',
            'ccmvr_justificatifs_subventions',
            'ccmvr_socles_communs',
            'ccmvr_tronc_commun',
            'ccmvr_formules_poles',
            'ccmvr_annexes_poles',
            'ccmvr_custom_profiles',
            'ccmvr_no_persist',
            'ccmvr_active_persona',
            'ccmvr_auth_active',
            'ccmvr_is_super_admin',
            'ccmvr_logged_email',
            'ccmvr_remember_me',
            'ccmvr_active_tech_agent',
            'ccmvr_prestations_nature_consommees',
            'ccmvr_agents_techniques',
            'ccmvr_equipements_sites',
            'ccmvr_interventions_techniques'
        ];
        if (!preserveTechQueue) {
            keysToRemove.push('ccmvr_offline_tech_queue');
        }
        keysToRemove.forEach(k => {
            try {
                localStorage.removeItem(k);
                sessionStorage.removeItem(k);
            } catch (_) {}
        });
        try {
            Object.keys(localStorage).forEach(k => {
                if (
                    k.startsWith('ccmvr_governance_') ||
                    k.startsWith('ccmvr_scan_') ||
                    k.startsWith('ccmvr_custom_meta_') ||
                    k.startsWith('ccmvr_djepva_') ||
                    k.startsWith('ccmvr_api_ent_')
                ) {
                    localStorage.removeItem(k);
                }
            });
            Object.keys(sessionStorage).forEach(k => {
                if (k.startsWith('ccmvr_')) sessionStorage.removeItem(k);
            });
        } catch (_) {}
        this._resetSensitiveState();
        console.log('✅ Cache local CCMVR purgé avec succès.');
    },

    // 1. Initialisation du client Supabase et validation stricte de session JWT
    async init() {
        const cfg = window.CCMVR.CONFIG;
        this.activeMillesime = cfg.ANNEE_PAR_DEFAUT || 2027;
        this.state.socles_communs = JSON.parse(localStorage.getItem('ccmvr_socles_communs')) || {};
        this.state.tronc_commun_articles = JSON.parse(localStorage.getItem('ccmvr_tronc_commun')) || JSON.parse(JSON.stringify(cfg.TRONC_COMMUN_ARTICLES));
        this.state.formules_poles = JSON.parse(localStorage.getItem('ccmvr_formules_poles')) || JSON.parse(JSON.stringify(cfg.FORMULES_POLES));
        this.state.annexes_poles_modeles = JSON.parse(localStorage.getItem('ccmvr_annexes_poles')) || JSON.parse(JSON.stringify(cfg.ANNEXES_POLES_MODELES));
        this.state.conventions_custom_meta = JSON.parse(localStorage.getItem('ccmvr_conventions_custom_meta')) || {};
        this.state.offline_tech_queue = JSON.parse(localStorage.getItem('ccmvr_offline_tech_queue')) || [];

        // Purge définitive de tout reliquat d'anciens comptes en clair en localStorage
        localStorage.removeItem('ccmvr_custom_asso_accounts');

        this.isAuthenticated = false;
        this.isSuperAdmin = false;
        this.loggedInEmail = null;
        this.accessToken = null;
        this.currentUser = cfg.PERSONAS.association || { id: 'association', email: '', nom: 'Visiteur', titre: '', role: 'association', badgeColor: 'bg-indigo-600 text-white' };

        try {
            if (window.supabase && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
                this.supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
                    auth: {
                        persistSession: true,
                        autoRefreshToken: true,
                        detectSessionInUrl: true
                    }
                });

                this.supabase.auth.onAuthStateChange((event, session) => {
                    this.accessToken = session?.access_token || null;
                    if (event === 'PASSWORD_RECOVERY' && window.CCMVR?.App?.openSetNewPasswordModal) {
                        setTimeout(() => window.CCMVR.App.openSetNewPasswordModal(), 80);
                    }
                    const enfFrame = document.getElementById('enfance-module-iframe');
                    if (session?.access_token) {
                        this._syncDesktopBridgeAuth();
                        if (event === 'TOKEN_REFRESHED' && enfFrame?.contentWindow && window.location.origin !== 'null') {
                            try {
                                enfFrame.contentWindow.postMessage({
                                    type: 'CCMVR_TOKEN_REFRESHED',
                                    access_token: session.access_token
                                }, window.location.origin);
                            } catch (_) {}
                        }
                    } else if (event === 'SIGNED_OUT') {
                        this._clearDesktopBridgeAuth();
                        if (enfFrame?.contentWindow && window.location.origin !== 'null') {
                            try {
                                enfFrame.contentWindow.postMessage({ type: 'CCMVR_SIGNED_OUT' }, window.location.origin);
                            } catch (_) {}
                        }
                        const hasPendingTechQueue = (this.state.offline_tech_queue || []).length > 0;
                        this.clearLocalCache(hasPendingTechQueue);
                    }
                });

                const { data: sessData } = await this.supabase.auth.getSession();
                const session = sessData?.session || null;
                if (session?.user) {
                    const noPersistFlag = localStorage.getItem('ccmvr_no_persist') === '1';
                    const sessionOnlyAlive = sessionStorage.getItem('ccmvr_session_only') === '1';
                    if (noPersistFlag && !sessionOnlyAlive) {
                        await this.supabase.auth.signOut().catch(() => {});
                        const hasPendingTechQueue = (this.state.offline_tech_queue || []).length > 0;
                        this.clearLocalCache(hasPendingTechQueue);
                        this.isConnected = true;
                    } else {
                        this.accessToken = session.access_token;
                        await this._hydrateAuthenticatedSession(session.user);
                        await this.fetchAllFromSupabase();
                        this._syncDesktopBridgeAuth();
                        this.isConnected = true;
                    }
                } else {
                    localStorage.removeItem('ccmvr_no_persist');
                    this.isConnected = true;
                }
            }
        } catch (err) {
            console.warn('Mode hors-ligne ou erreur réseau Supabase :', err);
            this.isConnected = false;
            this.initFallbackSeedData();
        }

        // Support hors-ligne strictement limité aux agents techniques déjà connectés sur téléphone (PWA terrain)
        if (!this.isAuthenticated && !navigator.onLine) {
            const rememberMe = localStorage.getItem('ccmvr_remember_me') === 'true';
            const savedPersona = localStorage.getItem('ccmvr_active_persona') || '';
            if (rememberMe && savedPersona.startsWith('TECH_') && localStorage.getItem('ccmvr_auth_active') === 'true') {
                this.state.agents_techniques = JSON.parse(localStorage.getItem('ccmvr_agents_techniques')) || [];
                this.state.equipements_sites = JSON.parse(localStorage.getItem('ccmvr_equipements_sites')) || [];
                this.state.interventions_techniques = JSON.parse(localStorage.getItem('ccmvr_interventions_techniques')) || [];
                this.state.structures = JSON.parse(localStorage.getItem('ccmvr_saved_structures')) || [];
                this.isAuthenticated = true;
                this.loggedInEmail = localStorage.getItem('ccmvr_logged_email') || null;
                this.setPersona(savedPersona, true);
            }
        }

        // Écouteur réseau pour vider la file d'attente hors-ligne Services Techniques dès le retour 4G/Wi-Fi
        if (!this._hasOnlineListener) {
            this._hasOnlineListener = true;
            window.addEventListener('online', () => {
                this.flushOfflineTechQueue().then((res) => {
                    if (res && res.synced > 0 && window.CCMVR?.App) {
                        window.CCMVR.App.toast(`📶 Connexion rétablie : ${res.synced} intervention(s) synchronisée(s) !`, 'success');
                        if (typeof window.CCMVR.App.renderMainView === 'function') {
                            window.CCMVR.App.renderMainView();
                        }
                    }
                }).catch(() => {});
            });
        }
        if (navigator.onLine && this.isConnected && this.isAuthenticated && this.state.offline_tech_queue.length > 0) {
            this.flushOfflineTechQueue().catch(() => {});
        }
    },

    _syncDesktopBridgeAuth() {
        if (window.pywebview?.api?.set_auth_context && this.accessToken && this.isAuthenticated) {
            window.pywebview.api.set_auth_context(
                this.accessToken,
                this.loggedInEmail || this.currentUser?.email || '',
                this.currentUser?.role || '',
                this.currentUser?.pole_code || ''
            ).catch(() => {});
        }
    },

    _clearDesktopBridgeAuth() {
        if (window.pywebview?.api?.set_auth_context) {
            window.pywebview.api.set_auth_context('', '', '', '').catch(() => {});
        }
    },

    async _hydrateAuthenticatedSession(authUser) {
        const cfg = window.CCMVR?.CONFIG || {};
        const personas = cfg.PERSONAS || {};
        const cleanEmail = (authUser.email || '').trim().toLowerCase();

        let profile = null;
        if (this.supabase) {
            try {
                const { data } = await this.supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle();
                if (data) profile = data;
            } catch (_) {}
        }
        this.currentProfile = profile ? {
            ...profile,
            account_tier: profile.account_tier || 'principal',
            access_status: profile.access_status || 'actif',
            asso_permissions: profile.asso_permissions || { edit_profil: true, edit_dossiers: true, submit_dossiers: true, sign_and_minibus: true }
        } : null;

        // Agent Technique (<identifiant>@tech.ccmvr.local)
        if (cleanEmail.endsWith('@tech.ccmvr.local')) {
            let ag = null;
            if (this.supabase) {
                try {
                    const { data } = await this.supabase.from('agents_techniques').select('*').eq('auth_user_id', authUser.id).maybeSingle();
                    if (data) ag = data;
                } catch (_) {}
            }
            const ident = cleanEmail.replace('@tech.ccmvr.local', '');
            if (!ag) {
                ag = {
                    id: authUser.id,
                    auth_user_id: authUser.id,
                    prenom: profile?.nom_complet?.split(' ')[0] || ident,
                    nom: profile?.nom_complet?.split(' ').slice(1).join(' ') || '',
                    identifiant: ident,
                    est_chef: profile?.role === 'service_technique',
                    actif: true
                };
            }
            localStorage.setItem('ccmvr_active_tech_agent', JSON.stringify(ag));
            if (!this.state.agents_techniques.some(x => x.id === ag.id)) {
                this.state.agents_techniques.unshift(ag);
            }
            this.isSuperAdmin = false;
            this.isAuthenticated = true;
            this.loggedInEmail = `TECH:${ag.identifiant}`;
            this.setPersona('TECH_' + ag.id, true);
            return;
        }

        const foundPersona = Object.values(personas).find(p => p.email && p.email.toLowerCase() === cleanEmail);
        const role = profile?.role || foundPersona?.role || 'association';
        const poleCode = profile?.pole_code || foundPersona?.pole_code || null;

        if (role === 'admin') {
            this.isSuperAdmin = true;
            const pKey = foundPersona?.id || 'admin';
            this.setPersona(pKey, true);
            this.currentUser = {
                ...this.currentUser,
                email: cleanEmail,
                nom: profile?.nom_complet || this.currentUser.nom,
                role: 'admin',
                pole_code: 'CDG'
            };
        } else if (role !== 'association') {
            this.isSuperAdmin = false;
            const matchingPersona = foundPersona || Object.values(personas).find(p => p.role === role && (!poleCode || p.pole_code === poleCode));
            if (matchingPersona) {
                this.setPersona(matchingPersona.id, true);
                this.currentUser = {
                    ...this.currentUser,
                    email: cleanEmail,
                    nom: profile?.nom_complet || this.currentUser.nom,
                    role,
                    pole_code: poleCode || this.currentUser.pole_code
                };
            } else {
                this.currentUser = {
                    id: authUser.id,
                    email: cleanEmail,
                    nom: profile?.nom_complet || cleanEmail,
                    titre: `Service ${poleCode || role}`,
                    role,
                    pole_code: poleCode,
                    badgeColor: 'bg-slate-800 text-white'
                };
            }
        } else {
            this.isSuperAdmin = false;
            const acctTier = this.currentProfile?.account_tier || 'principal';
            const accStatus = this.currentProfile?.access_status || 'actif';
            const assoPerms = this.currentProfile?.asso_permissions || { edit_profil: true, edit_dossiers: true, submit_dossiers: true, sign_and_minibus: true };
            this.activeStructureId = accStatus === 'actif' ? (profile?.structure_id || null) : null;
            this.currentUser = {
                ...(personas.association || {
                    id: 'association',
                    titre: 'Espace Extranet Association',
                    role: 'association',
                    badgeColor: 'bg-indigo-600 text-white'
                }),
                profile_id: profile?.id || authUser.id,
                email: cleanEmail,
                nom: profile?.nom_complet || personas.association?.nom || 'Espace Association',
                role: 'association',
                account_tier: acctTier,
                access_status: accStatus,
                asso_permissions: assoPerms,
                structure_id: profile?.structure_id || null
            };
            if (accStatus === 'actif' && profile?.structure_id) {
                this.setPersona('STRUCT_' + profile.structure_id, true);
                if (this.currentUser) {
                    this.currentUser.email = cleanEmail;
                    this.currentUser.profile_id = profile.id;
                    this.currentUser.account_tier = acctTier;
                    this.currentUser.access_status = accStatus;
                    this.currentUser.asso_permissions = assoPerms;
                    this.currentUser.structure_id = profile.structure_id;
                }
            }
        }

        this.isAuthenticated = true;
        this.loggedInEmail = cleanEmail;
    },

    async requestPasswordReset(emailInput) {
        const cleanEmail = (emailInput || '').trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) {
            throw new Error('Veuillez saisir une adresse e-mail valide.');
        }
        if (!this.supabase || !this.supabase.auth) {
            throw new Error('Service d\'authentification indisponible.');
        }
        const redirectTo = `${window.location.origin}${window.location.pathname}`;
        const { error } = await this.supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
        if (error) throw new Error(error.message);
        return true;
    },

    async updateLoggedUserPassword(newPassword) {
        if (!newPassword || newPassword.length < 6) {
            throw new Error('Le nouveau mot de passe doit contenir au moins 6 caractères.');
        }
        if (!this.supabase || !this.supabase.auth) {
            throw new Error('Service d\'authentification indisponible.');
        }
        const { error } = await this.supabase.auth.updateUser({ password: newPassword });
        if (error) throw new Error(error.message);
        return true;
    },

    // Inscription complète d'une nouvelle association (100% Supabase Auth + OTP Serveur)
    async registerNewAssociationAccount(signupPayload, otpCode = null) {
        const cleanEmail = (signupPayload.email || signupPayload.email_contact || '').trim().toLowerCase();
        const password = (signupPayload.password || '').trim();
        if (!cleanEmail || !password || password.length < 6) {
            throw new Error('Veuillez définir une adresse e-mail et un mot de passe (6 caractères minimum) pour votre compte.');
        }

        const cfg = window.CCMVR?.CONFIG || {};
        if (!this.supabase && window.supabase && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
            this.supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
                auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
            });
        }

        if (otpCode && window.CCMVR?.NotificationService?.completeSignupWithOtp) {
            const res = await window.CCMVR.NotificationService.completeSignupWithOtp({
                payload: { ...signupPayload, email: cleanEmail, password },
                code: String(otpCode).trim()
            });
            if (!res || !res.success || !res.structure) {
                throw new Error(res?.error || 'Impossible de finaliser l\'inscription associative.');
            }
            const savedStruct = res.structure;
            await this.loginWithEmailPassword(cleanEmail, password, true);
            return {
                ...savedStruct,
                structure: savedStruct,
                pending_validation: Boolean(res.pending_validation),
                account_tier: res.account_tier || 'principal',
                access_status: res.access_status || 'actif'
            };
        }

        throw new Error('Vérification OTP serveur requise pour finaliser l\'inscription.');
    },

    persistAuthSession({ isAuthenticated = true, isSuperAdmin = false, loggedInEmail = null, personaKey = null, rememberMe = true }) {
        sessionStorage.setItem('ccmvr_auth_active', isAuthenticated ? 'true' : 'false');
        sessionStorage.setItem('ccmvr_is_super_admin', isSuperAdmin ? 'true' : 'false');
        if (loggedInEmail) sessionStorage.setItem('ccmvr_logged_email', loggedInEmail);
        if (personaKey) sessionStorage.setItem('ccmvr_active_persona', personaKey);

        if (rememberMe) {
            sessionStorage.removeItem('ccmvr_session_only');
            localStorage.removeItem('ccmvr_no_persist');
            localStorage.setItem('ccmvr_remember_me', 'true');
            localStorage.setItem('ccmvr_auth_active', isAuthenticated ? 'true' : 'false');
            localStorage.setItem('ccmvr_is_super_admin', isSuperAdmin ? 'true' : 'false');
            if (loggedInEmail) localStorage.setItem('ccmvr_logged_email', loggedInEmail);
            if (personaKey) localStorage.setItem('ccmvr_active_persona', personaKey);
        } else {
            sessionStorage.setItem('ccmvr_session_only', '1');
            localStorage.setItem('ccmvr_no_persist', '1');
            localStorage.removeItem('ccmvr_remember_me');
            localStorage.removeItem('ccmvr_auth_active');
            localStorage.removeItem('ccmvr_is_super_admin');
            localStorage.removeItem('ccmvr_logged_email');
            localStorage.removeItem('ccmvr_active_persona');
        }
    },

    // Connexion simplifiée des Agents Techniques via compte Supabase Auth technique invisible
    async loginTechAgent(identifiantInput, codeInput, rememberMe = true) {
        const normalizeId = (val) => String(val || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9._-]/g, '');
        const cleanId = normalizeId(identifiantInput);
        const code = (codeInput || '').trim();
        if (!cleanId || !code) {
            throw new Error('Veuillez saisir votre identifiant agent et votre code d\'accès.');
        }

        const cfg = window.CCMVR?.CONFIG || {};
        if (!this.supabase && window.supabase && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
            this.supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
                auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
            });
        }
        if (!this.supabase || !this.supabase.auth) {
            throw new Error('Connexion impossible : client Supabase indisponible.');
        }

        const techEmail = `${cleanId}@tech.ccmvr.local`;
        const { data, error } = await this.supabase.auth.signInWithPassword({
            email: techEmail,
            password: code
        });

        if (error || !data?.user) {
            throw new Error('Identifiant ou code d\'accès agent incorrect (ou compte désactivé).');
        }

        this.accessToken = data.session?.access_token || null;
        await this._hydrateAuthenticatedSession(data.user);
        await this.fetchAllFromSupabase();
        this.persistAuthSession({
            isAuthenticated: true,
            isSuperAdmin: false,
            loggedInEmail: this.loggedInEmail,
            personaKey: this.currentUser?.id || ('TECH_' + data.user.id),
            rememberMe
        });
        this._syncDesktopBridgeAuth();
        return { user: this.currentUser };
    },

    // Authentification réelle STRICTE via Supabase Auth (aucun contournement local)
    async loginWithEmailPassword(emailInput, passwordInput, rememberMe = true) {
        const cleanEmail = (emailInput || '').trim().toLowerCase();
        const password = passwordInput || '';
        if (!cleanEmail || !password) {
            throw new Error('Veuillez renseigner votre identifiant et votre mot de passe.');
        }

        // Si l'identifiant ne contient pas '@', bascule vers la connexion Agent Technique
        if (!cleanEmail.includes('@')) {
            return this.loginTechAgent(cleanEmail, password, rememberMe);
        }

        const cfg = window.CCMVR?.CONFIG || {};
        if (!this.supabase && window.supabase && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
            this.supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
                auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
            });
        }
        if (!this.supabase || !this.supabase.auth) {
            throw new Error('Service d\'authentification indisponible.');
        }

        const { data, error } = await this.supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: password
        });

        if (error || !data?.user) {
            throw new Error('Adresse e-mail ou mot de passe incorrect.');
        }

        this.accessToken = data.session?.access_token || null;
        await this._hydrateAuthenticatedSession(data.user);
        await this.fetchAllFromSupabase();
        this.persistAuthSession({
            isAuthenticated: true,
            isSuperAdmin: this.isSuperAdmin,
            loggedInEmail: this.loggedInEmail,
            personaKey: this.currentUser?.id || 'association',
            rememberMe
        });
        this._syncDesktopBridgeAuth();
        return { user: this.currentUser, supabaseAuthSuccess: true };
    },

    async logout() {
        if (this.supabase && this.supabase.auth) {
            try { await this.supabase.auth.signOut(); } catch (e) {}
        }
        this.isAuthenticated = false;
        this.isSuperAdmin = false;
        this.loggedInEmail = null;
        this.accessToken = null;
        this.activeStructureId = null;
        this.currentProfile = null;
        this._clearDesktopBridgeAuth();
        const hasPendingTechQueue = (this.state.offline_tech_queue || []).length > 0;
        this.clearLocalCache(hasPendingTechQueue);
    },

    initFallbackSeedData() {
        if (!this.state.poles || this.state.poles.length === 0) {
            this.state.poles = [
                { id: 'pole-sport', code: 'SPORT', libelle: 'Pôle Sport & Équipements', email_referent: 'sport@ccmvr.fr' },
                { id: 'pole-enfance', code: 'ENFANCE', libelle: 'Pôle Enfance Jeunesse Solidarité', email_referent: 'enfance@ccmvr.fr' },
                { id: 'pole-culture', code: 'CULTURE', libelle: 'Pôle Culture & Enseignement Artistique', email_referent: 'culture@ccmvr.fr' },
                { id: 'pole-tourisme', code: 'TOURISME', libelle: 'Pôle Tourisme & Patrimoine', email_referent: 'tourisme@ccmvr.fr' },
                { id: 'pole-economie', code: 'ECONOMIE', libelle: 'Pôle Développement Économique', email_referent: 'economie@ccmvr.fr' },
                { id: 'pole-cdg', code: 'CDG', libelle: 'Contrôle de Gestion & Finances (Direct CdG)', email_referent: 'controle@ccmvr.fr' },
                { id: 'pole-batiments', code: 'BATIMENTS', libelle: 'Pôle Patrimoine, Bâtiments & Logistique', email_referent: 'batiments@ccmvr.fr' },
                { id: 'pole-technique', code: 'TECHNIQUE', libelle: 'Services Techniques & Régie Intercommunale', email_referent: 'technique@ccmvr.fr' },
                { id: 'pole-accueil', code: 'ACCUEIL', libelle: 'Service Accueil & Flotte Minibus', email_referent: 'accueil@ccmvr.fr' }
            ];
        }
        if (!this.state.structures) {
            this.state.structures = [];
        }
        if (!this.activeStructureId && this.state.structures.length > 0) {
            this.activeStructureId = this.state.structures[0].id;
        } else if (this.state.structures.length === 0) {
            this.activeStructureId = null;
        }
    },

    // 2. Chargement de toutes les tables depuis Supabase (strictement après authentification)
    async fetchAllFromSupabase() {
        if (!this.supabase) {
            this.initFallbackSeedData();
            return;
        }
        if (!this.isAuthenticated) {
            return;
        }

        const role = this.currentUser?.role;
        const dossiersSource = role === 'association'
            ? 'v_dossiers_association'
            : (role === 'elu' ? 'v_dossiers_elu' : 'dossiers_subventions');
        const structuresSource = role === 'agent_technique'
            ? 'v_structures_directory'
            : (role === 'elu' ? 'v_structures_elu' : 'structures');

        let [
            resPoles,
            resStructures,
            resCriteres,
            resDossiers,
            resValeurs,
            resBudgets,
            resTypesNat,
            resTarifs,
            resPrestations,
            resConventions,
            resJustifs
        ] = await Promise.all([
            this.supabase.from('poles').select('*').order('code'),
            this.supabase.from(structuresSource).select('*').order('nom_officiel'),
            this.supabase.from('criteres_metiers').select('*').order('ordre_affichage'),
            this.supabase.from(dossiersSource).select('*').order('created_at', { ascending: false }),
            this.supabase.from('valeurs_criteres').select('*'),
            this.supabase.from('budgets_exercices').select('*'),
            this.supabase.from('types_prestations_nature').select('*').order('code'),
            this.supabase.from('tarifs_millesimes').select('*').order('annee_millesime'),
            this.supabase.from('prestations_nature_consommees').select('*').order('date_debut', { ascending: false }),
            this.supabase.from('conventions').select('*').order('created_at', { ascending: false }),
            this.supabase.from('justificatifs_dossiers').select('*').order('created_at', { ascending: false })
        ]);
        if (role === 'elu' && resStructures?.error) {
            resStructures = await this.supabase.from('structures').select('*').order('nom_officiel');
        }
        if (role === 'elu' && resDossiers?.error) {
            resDossiers = await this.supabase.from('dossiers_subventions').select('*').order('created_at', { ascending: false });
        }

        if (resPoles.data && resPoles.data.length > 0) {
            this.state.poles = resPoles.data;
        } else {
            this.state.poles = [
                { id: 'pole-sport', code: 'SPORT', libelle: 'Pôle Sport & Équipements', email_referent: 'sport@ccmvr.fr' },
                { id: 'pole-enfance', code: 'ENFANCE', libelle: 'Pôle Enfance Jeunesse Solidarité', email_referent: 'enfance@ccmvr.fr' },
                { id: 'pole-culture', code: 'CULTURE', libelle: 'Pôle Culture & Enseignement Artistique', email_referent: 'culture@ccmvr.fr' },
                { id: 'pole-tourisme', code: 'TOURISME', libelle: 'Pôle Tourisme & Patrimoine', email_referent: 'tourisme@ccmvr.fr' },
                { id: 'pole-economie', code: 'ECONOMIE', libelle: 'Pôle Développement Économique', email_referent: 'economie@ccmvr.fr' },
                { id: 'pole-cdg', code: 'CDG', libelle: 'Contrôle de Gestion & Finances (Direct CdG)', email_referent: 'controle@ccmvr.fr' },
                { id: 'pole-batiments', code: 'BATIMENTS', libelle: 'Pôle Patrimoine, Bâtiments & Logistique', email_referent: 'batiments@ccmvr.fr' },
                { id: 'pole-technique', code: 'TECHNIQUE', libelle: 'Services Techniques & Régie Intercommunale', email_referent: 'technique@ccmvr.fr' },
                { id: 'pole-accueil', code: 'ACCUEIL', libelle: 'Service Accueil & Flotte Minibus', email_referent: 'accueil@ccmvr.fr' }
            ];
        }

        // Consolidation stricte des 5 Pôles Métiers + Direct CDG
        if (!this.state.poles.some(p => p.code === 'ECONOMIE')) {
            this.state.poles.push({ id: 'pole-economie', code: 'ECONOMIE', libelle: 'Pôle Développement Économique', email_referent: 'economie@ccmvr.fr' });
        }
        if (!this.state.poles.some(p => p.code === 'TOURISME')) {
            this.state.poles.push({ id: 'pole-tourisme', code: 'TOURISME', libelle: 'Pôle Tourisme & Patrimoine', email_referent: 'tourisme@ccmvr.fr' });
        }
        if (!this.state.poles.some(p => p.code === 'CDG')) {
            this.state.poles.push({ id: 'pole-cdg', code: 'CDG', libelle: 'Contrôle de Gestion & Finances (Direct CdG)', email_referent: 'controle@ccmvr.fr' });
        }
        const enfancePole = this.state.poles.find(p => p.code === 'ENFANCE');
        if (enfancePole) enfancePole.libelle = 'Pôle Enfance Jeunesse Solidarité';
        const culturePole = this.state.poles.find(p => p.code === 'CULTURE');
        if (culturePole) culturePole.libelle = 'Pôle Culture & Enseignement Artistique';
        const tourismePole = this.state.poles.find(p => p.code === 'TOURISME');
        if (tourismePole) tourismePole.libelle = 'Pôle Tourisme & Patrimoine';
        // Si Supabase est interrogé, la réponse Supabase fait foi.
        if (resStructures && !resStructures.error && Array.isArray(resStructures.data)) {
            this.state.structures = resStructures.data;
        } else if (!this.state.structures) {
            this.state.structures = [];
        }

        if (this.state.structures.length > 0) {
            if (!this.activeStructureId || !this.state.structures.some(s => s.id === this.activeStructureId)) {
                this.activeStructureId = this.state.structures[0].id;
            }
        } else {
            this.activeStructureId = null;
        }
        if (this.currentUser?.role === 'association' && this.activeStructureId) {
            this.setPersona('STRUCT_' + this.activeStructureId, true);
            if (this.currentUser && this.loggedInEmail) {
                this.currentUser.email = this.loggedInEmail;
            }
        }
        if (resCriteres && resCriteres.data) this.state.criteres_metiers = resCriteres.data;

        if (resDossiers && !resDossiers.error) {
            const isRestrictedRole = this.currentUser?.role === 'association' || this.currentUser?.role === 'elu';
            const mappedSupabaseDossiers = (resDossiers.data || []).map(d => {
                const dbMeta = (d.metadata && typeof d.metadata === 'object') ? d.metadata : null;
                let legacyMeta = null;
                let cleanNotes = isRestrictedRole ? '' : (d.notes_internes_pole || '');
                if (d.notes_internes_pole) {
                    try {
                        const parsed = JSON.parse(d.notes_internes_pole);
                        if (parsed && typeof parsed === 'object') {
                            legacyMeta = parsed;
                            cleanNotes = isRestrictedRole ? '' : (parsed.notes || '');
                        }
                    } catch (_) {}
                }
                const meta = { ...(legacyMeta || {}), ...(dbMeta || {}) };
                return {
                    ...d,
                    metadata: meta,
                    notes_internes_pole: isRestrictedRole ? '' : cleanNotes,
                    notes_internes_cdg: isRestrictedRole ? '' : (d.notes_internes_cdg || ''),
                    nature_demande: d.nature_demande || meta.nature_demande || 'MONETAIRE',
                    nature_categories: (Array.isArray(d.nature_categories) && d.nature_categories.length > 0) ? d.nature_categories : (meta.nature_categories || []),
                    nature_details: d.nature_details || meta.nature_details || '',
                    description_projet: d.description_projet || meta.description_projet || '',
                    motivation_demande: d.motivation_demande || meta.motivation_demande || '',
                    commentaire_association: d.commentaire_association || meta.commentaire_association || '',
                    statut_nature: d.statut_nature || meta.statut_nature || 'SANS_OBJET',
                    montant_valorise_nature: d.montant_valorise_nature || meta.montant_valorise_nature || 0,
                    categorie_id: d.categorie_id || meta.categorie_id || null,
                    categorie_nom: d.categorie_nom || meta.categorie_nom || null,
                    criteres_reponses: meta.criteres_reponses || []
                };
            });

            // Si Supabase est connecté, Supabase fait foi. Jamais de réinjection de champs internes depuis localStorage pour Asso ou Elu.
            const localDossiers = isRestrictedRole ? [] : (JSON.parse(localStorage.getItem('ccmvr_custom_dossiers')) || []);
            const mergedDossiers = mappedSupabaseDossiers.map(sd => {
                const ld = localDossiers.find(x => x.id === sd.id || (x.code_hex && x.code_hex === sd.code_hex));
                if (ld) {
                    return {
                        ...ld,
                        ...sd, // Supabase FAIT FOI pour tous les statuts et montants officiels
                        statut_workflow: sd.statut_workflow || ld.statut_workflow,
                        montant_propose_pole: (sd.montant_propose_pole !== null && sd.montant_propose_pole !== undefined) ? sd.montant_propose_pole : ld.montant_propose_pole,
                        montant_vote: (sd.montant_vote !== null && sd.montant_vote !== undefined) ? sd.montant_vote : ld.montant_vote,
                        notes_internes_pole: sd.notes_internes_pole || ld.notes_internes_pole,
                        nature_demande: sd.nature_demande || ld.nature_demande || 'MONETAIRE',
                        nature_categories: (sd.nature_categories && sd.nature_categories.length > 0) ? sd.nature_categories : (ld.nature_categories || []),
                        nature_details: sd.nature_details || ld.nature_details || '',
                        description_projet: sd.description_projet || ld.description_projet || '',
                        motivation_demande: sd.motivation_demande || ld.motivation_demande || '',
                        historique_etapes: sd.historique_etapes || ld.historique_etapes || []
                    };
                }
                return sd;
            });
            this.state.dossiers_subventions = mergedDossiers;
            if (!isRestrictedRole) {
                localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));
            }
        }

        if (resValeurs && !resValeurs.error) {
            this.state.valeurs_criteres = resValeurs.data || [];
            localStorage.setItem('ccmvr_custom_valeurs_criteres', JSON.stringify(this.state.valeurs_criteres));
        }

        if (resBudgets && !resBudgets.error) {
            this.state.budgets_exercices = resBudgets.data || [];
            localStorage.setItem('ccmvr_custom_budgets', JSON.stringify(this.state.budgets_exercices));
        }
        if (resTypesNat && resTypesNat.data) this.state.types_prestations_nature = resTypesNat.data;
        if (resTarifs && resTarifs.data) this.state.tarifs_millesimes = resTarifs.data;
        if (resPrestations && resPrestations.data) {
            this.state.prestations_nature_consommees = resPrestations.data;
            localStorage.setItem('ccmvr_prestations_nature_consommees', JSON.stringify(this.state.prestations_nature_consommees));
        }

        if (resConventions && !resConventions.error) {
            if (!this.state.conventions_custom_meta) this.state.conventions_custom_meta = {};
            const localConvs = JSON.parse(localStorage.getItem('ccmvr_custom_conventions')) || [];
            const mergedConvs = (resConventions.data || []).map(sc => {
                if (sc.custom_meta && typeof sc.custom_meta === 'object' && Object.keys(sc.custom_meta).length > 0) {
                    this.state.conventions_custom_meta[sc.id] = sc.custom_meta;
                    if (sc.code_hex) this.state.conventions_custom_meta[sc.code_hex] = sc.custom_meta;
                }
                const lc = localConvs.find(x => x.id === sc.id || (x.code_hex && x.code_hex === sc.code_hex));
                const meta = this.getConventionCustomMeta(sc) || {};
                const derivedYear = sc.annee || lc?.annee || meta.annee || (sc.date_debut ? Number(String(sc.date_debut).slice(0, 4)) : null);
                const isAv = Boolean(sc.is_avenant || sc.type_convention === 'AVENANT' || sc.parent_convention_id || lc?.is_avenant || meta.is_avenant);
                const base = lc ? {
                    ...lc,
                    ...sc, // Supabase FAIT FOI pour l'état d'avancement de la convention
                    statut_signature: sc.statut_signature || lc.statut_signature,
                    date_signature_asso: sc.date_signature_asso || lc.date_signature_asso,
                    date_signature_ccmvr: sc.date_signature_ccmvr || lc.date_signature_ccmvr,
                    audit_signature_asso: sc.audit_signature_asso || lc.audit_signature_asso,
                    audit_signature_ccmvr: sc.audit_signature_ccmvr || lc.audit_signature_ccmvr
                } : { ...sc };
                return {
                    ...base,
                    is_avenant: isAv,
                    parent_convention_id: sc.parent_convention_id || lc?.parent_convention_id || meta.parent_convention_id || null,
                    montant_delta: sc.montant_delta ?? lc?.montant_delta ?? meta.montant_delta ?? 0,
                    montant_nouveau: sc.montant_nouveau ?? lc?.montant_nouveau ?? meta.montant_nouveau ?? null,
                    annee: derivedYear
                };
            });
            this.state.conventions = mergedConvs;
            localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
            localStorage.setItem('ccmvr_conventions_custom_meta', JSON.stringify(this.state.conventions_custom_meta));
        }

        if (resJustifs && !resJustifs.error && Array.isArray(resJustifs.data)) {
            this.state.justificatifs_dossiers = resJustifs.data;
            try {
                localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(resJustifs.data));
            } catch (_) {}
        }

        if (resStructures && !resStructures.error) {
            localStorage.setItem('ccmvr_saved_structures', JSON.stringify(this.state.structures));
        }

        // Initialisation d'un jeu de critères Enfance et Culture si absent
                // Synchronisation des Profils Utilisateurs depuis Supabase
        try {
            const resProfiles = await this.supabase.from('profiles').select('*');
            if (resProfiles && resProfiles.data) {
                this.state.profiles = resProfiles.data;
            }
        } catch (_) {}

        // Synchronisation dédiée Services Techniques (résiliente si migration SQL non encore exécutée)
        await this.fetchTechDataFromSupabase();

        // Synchronisation des Socles Juridiques depuis Supabase (conventions_socles + criteres_metiers _SYS_SOCLES_CONFIG)
        try {
            const resSocles = await this.supabase.from('conventions_socles').select('*');
            if (resSocles && resSocles.data && resSocles.data.length > 0) {
                if (!this.state.socles_communs) this.state.socles_communs = {};
                resSocles.data.forEach(row => {
                    const k = row.id || row.type_code;
                    if (k && Array.isArray(row.articles)) {
                        this.state.socles_communs[k] = row.articles;
                    }
                });
            }
        } catch (_) {}

        if (resCriteres && resCriteres.data) {
            const sysSocleRow = resCriteres.data.find(c => c.code_variable === '_SYS_SOCLES_CONFIG');
            if (sysSocleRow && sysSocleRow.aide_saisie) {
                try {
                    const parsed = JSON.parse(sysSocleRow.aide_saisie);
                    if (parsed && typeof parsed === 'object') {
                        if (!this.state.socles_communs) this.state.socles_communs = {};
                        this.state.socles_communs = { ...this.state.socles_communs, ...parsed };
                        if (parsed.COM_OBJECTIFS && Array.isArray(parsed.COM_OBJECTIFS)) {
                            this.state.tronc_commun_articles = parsed.COM_OBJECTIFS;
                        }
                    }
                } catch (_) {}
            }

            // Synchronisation de tous les Dispositifs / Programmes des Pôles depuis Supabase
            resCriteres.data.filter(c => c.code_variable && c.code_variable.startsWith('_SYS_GRILLES_')).forEach(sysRow => {
                if (sysRow.aide_saisie) {
                    try {
                        const parsed = JSON.parse(sysRow.aide_saisie);
                        if (parsed && parsed.pole_code && Array.isArray(parsed.categories)) {
                            const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
                            savedCustom[parsed.pole_code] = parsed;
                            localStorage.setItem('ccmvr_custom_grilles_poles', JSON.stringify(savedCustom));
                        }
                    } catch (_) {}
                }
            });
        }

        if (['admin', 'pole_metier'].includes(this.currentUser?.role)) {
            await this.ensureDefaultCriteriaAndBudgets();
        }
    },

    // S'assure que tous les pôles ont des critères de démo et que tous les dossiers ont un budget
    async ensureDefaultCriteriaAndBudgets() {
        const poleEnfance = this.state.poles.find(p => p.code === 'ENFANCE');
        if (poleEnfance) {
            const hasEnfanceCrit = this.state.criteres_metiers.some(c => c.pole_id === poleEnfance.id);
            if (!hasEnfanceCrit && this.supabase) {
                const newCrits = [
                    { pole_id: poleEnfance.id, annee_millesime: 2027, libelle: 'Heures-enfants réalisées en accueil ALSH', code_variable: 'heures_alsh', type_donnee: 'number', aide_saisie: 'Total annuel déclaré CAF', ordre_affichage: 1 },
                    { pole_id: poleEnfance.id, annee_millesime: 2027, libelle: 'Nombre de places agréées PMI / Jeunesse', code_variable: 'places_creche', type_donnee: 'number', aide_saisie: 'Capacité d\'accueil autorisée', ordre_affichage: 2 },
                    { pole_id: poleEnfance.id, annee_millesime: 2027, libelle: 'Projet inscrit dans la Convention Territoriale Globale (CTG)', code_variable: 'action_ctg', type_donnee: 'boolean', aide_saisie: 'Bonus coopération intercommunale', ordre_affichage: 3 }
                ];
                const { data } = await this.supabase.from('criteres_metiers').insert(newCrits).select();
                if (data) this.state.criteres_metiers.push(...data);
            }
        }
    },

    // 3. Changement de Persona / Rôle (strictement réservé au Super-Admin ou à l'hydratation interne)
    setPersona(personaKey, internalHydration = false) {
        if (this.isAuthenticated && !internalHydration && !this.isSuperAdmin) {
            console.warn('[CCMVR Sécurité] Changement de persona bloqué (réservé Super-Admin) pour :', this.loggedInEmail);
            return;
        }

        if (personaKey && personaKey.startsWith('TECH_')) {
            const agentId = personaKey.replace('TECH_', '');
            let ag = (this.state.agents_techniques || []).find(a => a.id === agentId);
            if (!ag) {
                try {
                    const cached = JSON.parse(localStorage.getItem('ccmvr_active_tech_agent') || 'null');
                    if (cached && cached.id === agentId) ag = cached;
                } catch (_) {}
            }
            if (ag) {
                const fullName = `${ag.prenom || ''} ${ag.nom || ''}`.trim();
                this.currentUser = {
                    id: 'TECH_' + ag.id,
                    agent_id: ag.id,
                    identifiant: ag.identifiant,
                    email: `${ag.identifiant}@services-techniques.local`,
                    nom: fullName || ag.identifiant,
                    titre: ag.est_chef ? 'Chef / Référent Services Techniques' : (ag.specialite || 'Agent Technique Terrain'),
                    role: ag.est_chef ? 'service_technique' : 'agent_technique',
                    pole_code: 'TECHNIQUE',
                    badgeColor: ag.est_chef ? 'bg-amber-600 text-white' : 'bg-teal-600 text-white'
                };
                localStorage.setItem('ccmvr_active_persona', personaKey);
                sessionStorage.setItem('ccmvr_active_persona', personaKey);
                return;
            }
        }

        if (personaKey && personaKey.startsWith('STRUCT_')) {
            const structId = personaKey.replace('STRUCT_', '');
            const st = this.state.structures.find(s => s.id === structId);
            if (st) {
                this.activeStructureId = st.id;
                const keepAssoMeta = !this.isSuperAdmin && this.currentProfile?.role === 'association';
                this.currentUser = {
                    id: 'STRUCT_' + st.id,
                    profile_id: keepAssoMeta ? this.currentProfile.id : null,
                    email: (keepAssoMeta ? this.currentProfile.email : null) || st.email_contact || 'contact@association.fr',
                    nom: st.nom_officiel,
                    titre: `Espace Extranet Association (${st.representant_prenom || ''} ${st.representant_nom || 'Représentant'})`,
                    role: 'association',
                    siret_attache: st.siret,
                    structure_id: st.id,
                    account_tier: keepAssoMeta ? (this.currentProfile.account_tier || 'principal') : 'principal',
                    access_status: keepAssoMeta ? (this.currentProfile.access_status || 'actif') : 'actif',
                    asso_permissions: keepAssoMeta ? (this.currentProfile.asso_permissions || { edit_profil: true, edit_dossiers: true, submit_dossiers: true, sign_and_minibus: true }) : { edit_profil: true, edit_dossiers: true, submit_dossiers: true, sign_and_minibus: true },
                    badgeColor: 'bg-indigo-600 text-white'
                };
                localStorage.setItem('ccmvr_active_persona', personaKey);
                return;
            }
        }
        const p = window.CCMVR.CONFIG.PERSONAS[personaKey];
        if (!p) return;
        this.currentUser = p;
        localStorage.setItem('ccmvr_active_persona', personaKey);
        if (p.role === 'association') {
            const st = (p.siret_attache ? this.state.structures.find(s => s.siret === p.siret_attache) : null) 
                || (this.loggedInEmail ? this.state.structures.find(s => (s.email_contact || '').toLowerCase() === this.loggedInEmail.toLowerCase()) : null)
                || (this.activeStructureId ? this.state.structures.find(s => s.id === this.activeStructureId) : null)
                || this.state.structures[0];
            if (st) this.activeStructureId = st.id;
        }
    },

    // 4. Accesseurs enrichis (Jointures en mémoire rapides)
    getEnrichedDossiers(filterPoleCode = null, filterAnnee = null, includeDrafts = false) {
        const standardPoles = ['SPORT', 'ENFANCE', 'CULTURE', 'TOURISME', 'ECONOMIE'];
        return this.state.dossiers_subventions
            .filter(d => {
                if (!includeDrafts && d.statut_workflow === 'BROUILLON') return false;
                if (filterAnnee && Number(d.annee) !== Number(filterAnnee)) return false;
                if (filterPoleCode) {
                    const p = this.state.poles.find(x => x.id === d.pole_id || x.code === d.pole_id);
                    const code = p ? p.code : (d.pole_code || 'CDG');
                    if (filterPoleCode === 'CDG') {
                        // Dossiers instruits directement par le CDG (soit pole CDG, soit hors des 5 pôles standards)
                        return code === 'CDG' || !standardPoles.includes(code);
                    }
                    if (code !== filterPoleCode) return false;
                }
                return true;
            })
            .map(d => {
                const structure = this.state.structures.find(s => s.id === d.structure_id) || {};
                const p = this.state.poles.find(x => x.id === d.pole_id || x.code === d.pole_id);
                const pole = p || { id: 'pole-cdg', code: 'CDG', libelle: 'Contrôle de Gestion (Direct)' };
                const budget = this.state.budgets_exercices.find(b => b.dossier_id === d.id) || null;
                const storeVals = this.state.valeurs_criteres.filter(v => v.dossier_id === d.id);
                const valeurs = (storeVals && storeVals.length > 0) ? storeVals : (d.criteres_reponses || []);
                const prestations = this.getEnrichedPrestations(d.structure_id, d.annee);
                const totalNature = prestations.reduce((sum, pr) => sum + (parseFloat(pr.montant_total_valorise) || 0), 0);
                const palier = window.CCMVR.FinanceEngine.getPalierForAmount(d.montant_demande, d.nature_demande);
                const isHigh = this.isDossierSoumisCdg(d);
                const cumulAnnuel = this.getCumulAnnuelStructure(d.structure_id, d.annee);
                return {
                    ...d,
                    structure,
                    pole,
                    budget,
                    valeurs,
                    prestations,
                    totalNature,
                    palier,
                    isHigh,
                    cumulAnnuel
                };
            });
    },

    getEnrichedPrestations(structureId = null, annee = null) {
        const base = this.state.prestations_nature_consommees
            .filter(p => {
                if (structureId && p.structure_id !== structureId) return false;
                if (annee && Number(p.annee) !== Number(annee)) return false;
                return true;
            })
            .map(p => {
                const structure = this.state.structures.find(s => s.id === p.structure_id) || {};
                const typeObj = this.state.types_prestations_nature.find(t => t.id === p.type_prestation_id) || {};
                const totalCalc = parseFloat(p.montant_total_valorise) || (parseFloat(p.quantite || 0) * parseFloat(p.tarif_unitaire_applique || 0));
                return {
                    ...p,
                    structure_nom: structure.nom_officiel || structure.nom_dusage || 'Structure',
                    type_code: typeObj.code || '',
                    type_libelle: typeObj.libelle || 'Prestation en nature',
                    pole_gestionnaire: typeObj.pole_gestionnaire || 'BATIMENTS',
                    unite: typeObj.unite_mesure || 'unité',
                    montant_total_valorise: totalCalc
                };
            });

        // Intégration automatique des interventions techniques RÉALISÉES rattachées à une association (Art. L. 2313-1 CGCT)
        const techLines = (this.state.interventions_techniques || [])
            .filter(it => {
                if (it.statut !== 'REALISE' || !it.structure_id) return false;
                if (structureId && it.structure_id !== structureId) return false;
                if (annee && Number(it.annee) !== Number(annee)) return false;
                return true;
            })
            .map(it => {
                const matAmt = parseFloat(it.achat_materiel_montant) || 0;
                const matSuffix = matAmt > 0 ? ` • Achat matériel : ${matAmt.toFixed(2)} €${it.achat_materiel_detail ? ` (${it.achat_materiel_detail})` : ''}` : '';
                const agentsList = Array.isArray(it.agents_presents) && it.agents_presents.length > 0
                    ? it.agents_presents.map(a => a.nom || a).join(', ')
                    : (it.agent_declarant_nom || 'Agent technique');
                return {
                    id: 'tech_' + it.id,
                    is_intervention_technique: true,
                    structure_id: it.structure_id,
                    structure_nom: it.structure_nom || 'Structure',
                    annee: Number(it.annee),
                    date_debut: it.date_intervention,
                    date_fin: it.date_intervention,
                    type_code: 'AGENT_TECHNIQUE',
                    type_libelle: `Intervention Services Techniques (${it.nb_agents || 1} agent${(it.nb_agents || 1) > 1 ? 's' : ''})${matAmt > 0 ? ' + Matériel' : ''}`,
                    pole_gestionnaire: 'TECHNIQUE',
                    quantite: parseFloat(it.heures_agents_total) || parseFloat(it.duree_heures) || 0,
                    unite: 'h-agent',
                    tarif_unitaire_applique: parseFloat(it.tarif_horaire_applique) || 0,
                    montant_total_valorise: parseFloat(it.cout_total) || 0,
                    observations: `[${it.heure_arrivee || '--:--'}–${it.heure_depart || '--:--'} • ${it.commune || ''}] ${it.detail_intervention || ''} (Agents : ${agentsList})${matSuffix}`,
                    statut: 'VALIDE'
                };
            });

        return [...base, ...techLines].sort((a, b) => String(b.date_debut || '').localeCompare(String(a.date_debut || '')));
    },

    normalizeConventionTypeCode(rawType) {
        if (!rawType) return 'COM_OBJECTIFS';
        const t = String(rawType).toUpperCase();
        if (t === 'AVENANT') return 'AVENANT';
        if (t === 'CPO_PLURIANNUELLE' || t === 'SUBVENTION_ANNUELLE' || t === 'COM_OBJECTIFS') return 'COM_OBJECTIFS';
        if (t === 'AOT_LOCAUX' || t === 'CONV_LOCAUX') return 'CONV_LOCAUX';
        if (t === 'CONV_MINIBUS' || t === 'CONV_PERSONNEL' || t === 'HORS_CADRE') return t;
        return 'COM_OBJECTIFS';
    },

    getConventionCustomMeta(convOrId) {
        if (!convOrId) return {};
        if (typeof convOrId === 'object' && convOrId.custom_meta && typeof convOrId.custom_meta === 'object' && Object.keys(convOrId.custom_meta).length > 0) {
            return convOrId.custom_meta;
        }
        const dict = this.state.conventions_custom_meta || {};
        if (typeof convOrId === 'string') {
            return dict[convOrId] || {};
        }
        return dict[convOrId.id] || dict[convOrId.code_hex] || {};
    },

    async saveConventionCustomMeta(convId, codeHex, metaObj) {
        if (!this.state.conventions_custom_meta) this.state.conventions_custom_meta = {};
        if (convId) this.state.conventions_custom_meta[convId] = metaObj;
        if (codeHex) this.state.conventions_custom_meta[codeHex] = metaObj;
        localStorage.setItem('ccmvr_conventions_custom_meta', JSON.stringify(this.state.conventions_custom_meta));
        if (this.supabase && convId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(convId))) {
            try {
                const { error } = await this.supabase
                    .from('conventions')
                    .update({ custom_meta: metaObj })
                    .eq('id', convId);
                if (error) console.warn('[Supabase] saveConventionCustomMeta:', error.message);
            } catch (err) {
                console.warn('[Supabase] saveConventionCustomMeta exception:', err);
            }
        }
        return metaObj;
    },

    getEnrichedConventions() {
        const typesMap = window.CCMVR.CONFIG.TYPES_CONVENTIONS || {};
        return this.state.conventions.map(c => {
            const structure = this.state.structures.find(s => s.id === c.structure_id) || {};
            const pole = this.state.poles.find(p => p.id === c.pole_id) || {};
            const dossier = this.state.dossiers_subventions.find(d => d.id === c.dossier_id) || null;
            const progress = window.CCMVR.FinanceEngine.calculateContractProgress(c.date_debut, c.date_fin);
            const customMeta = this.getConventionCustomMeta(c);
            const normType = this.normalizeConventionTypeCode(customMeta.type_code || c.type_convention);
            const typeInfo = typesMap[normType] || typesMap.COM_OBJECTIFS || {
                code: normType,
                label: c.type_convention,
                shortLabel: c.type_convention,
                badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
                socleCommunVerrouille: normType !== 'HORS_CADRE',
                visaCdgHorsCadre: normType === 'HORS_CADRE'
            };
            const isHorsCadre = normType === 'HORS_CADRE';
            const visaCdgHorsCadrePending = isHorsCadre && !c.visa_cdg_valide && (c.statut_signature === 'ATTENTE_VISA_CDG' || (!customMeta.visa_cdg_valide && c.statut_signature !== 'VALIDE'));
            const intitule = customMeta.intitule || customMeta.objet_specifique || c.nom_fichier_docx || dossier?.intitule_projet || typeInfo.label;
            const scanSignePres = c.scan_storage_path || c.scan_signe_nom || localStorage.getItem(`ccmvr_scan_conv_${c.id}`);

            const isSignePresidente = Boolean(
                c.isSignePresidente ||
                c.statut_signature === 'SIGNE_CCMVR' ||
                scanSignePres ||
                (c.statut_signature === 'VALIDE' && (c.date_signature_ccmvr || scanSignePres)) ||
                (c.audit_signature_ccmvr && c.date_signature_ccmvr)
            );
            const isSigneAsso = Boolean(
                c.statut_signature === 'SIGNE_ASSO' ||
                (c.statut_signature === 'VALIDE' && (c.date_signature_asso || c.audit_signature_asso)) ||
                (c.audit_signature_asso && c.date_signature_asso)
            );
            const isTransmisAsso = Boolean(
                c.transmis_asso ||
                customMeta.transmis_asso ||
                c.statut_signature === 'TRANSMIS_ASSO' ||
                c.statut_signature === 'SIGNE_ASSO' ||
                c.statut_signature === 'VALIDE'
            );

            const isAvenant = Boolean(c.is_avenant || c.parent_convention_id || normType === 'AVENANT');
            const parentConvention = isAvenant && c.parent_convention_id
                ? this.state.conventions.find(p => p.id === c.parent_convention_id)
                : null;
            const soumisVisaCdg = Boolean(c.soumis_visa_cdg || customMeta.soumis_visa_cdg);
            const isViseCdg = Boolean(c.visa_cdg_valide || c.statut_visa_cdg === 'VISE_CDG' || customMeta.statut_visa_cdg === 'VISE_CDG');
            const visaCdgAvenantPending = isAvenant && soumisVisaCdg && !isViseCdg && c.statut_signature !== 'VALIDE';

            return {
                ...c,
                structure,
                pole,
                dossier,
                progress,
                normType,
                typeInfo,
                customMeta,
                isHorsCadre,
                visaCdgHorsCadrePending,
                intitule,
                isTransmisAsso,
                isSignePresidente,
                isSigneAsso,
                isAvenant,
                parentConvention,
                soumisVisaCdg,
                isViseCdg,
                visaCdgAvenantPending,
                numeroAvenant: c.numero_avenant || 1
            };
        });
    },

    // Calcule si un dossier dépasse le seuil légal de 23 000 € (soit par son montant, soit par cumul annuel sur l'exercice)
    isDossierSoumisCdg(dossierOrId) {
        if (!dossierOrId) return false;
        const d = typeof dossierOrId === 'string'
            ? this.state.dossiers_subventions.find(x => x.id === dossierOrId)
            : dossierOrId;
        if (!d) return false;

        const montantDemande = parseFloat(d.montant_demande) || 0;
        if (montantDemande >= 23000) return true;

        const structId = d.structure_id;
        const annee = Number(d.annee) || this.activeMillesime || 2027;

        // Récupération de tous les autres dossiers de cette structure pour le même millésime (hors rejetés et archivés)
        const otherDossiers = this.state.dossiers_subventions.filter(other =>
            other.id !== d.id &&
            other.structure_id === structId &&
            Number(other.annee) === annee &&
            !['REJETE', 'REFUSE', 'ARCHIVE', 'BROUILLON'].includes(other.statut_workflow)
        );

        const cumulAutres = otherDossiers.reduce((sum, other) => {
            const amt = parseFloat(other.montant_vote || other.montant_propose_pole || other.montant_demande) || 0;
            return sum + amt;
        }, 0);

        // Prise en compte des avenants de l'exercice
        const avenants = (this.state.conventions || []).filter(c => {
            const isAv = Boolean(c.is_avenant || c.type_convention === 'AVENANT' || c.parent_convention_id);
            const avAnnee = Number(c.annee || (c.date_debut ? String(c.date_debut).slice(0, 4) : annee));
            return isAv && c.structure_id === structId && avAnnee === annee && c.statut_signature !== 'REJETE';
        });
        const cumulAvenants = avenants.reduce((sum, av) => sum + (parseFloat(av.montant_delta) || 0), 0);

        return (cumulAutres + cumulAvenants + montantDemande) >= 23000;
    },

    // Calcule le montant total annuel cumulé des demandes/subventions d'une structure pour une année donnée (incluant avenants)
    getCumulAnnuelStructure(structureId, annee, delta = 0) {
        const targetAnnee = Number(annee) || this.activeMillesime || 2027;
        const dossiers = this.state.dossiers_subventions.filter(d =>
            d.structure_id === structureId &&
            Number(d.annee) === targetAnnee &&
            !['REJETE', 'REFUSE', 'ARCHIVE', 'BROUILLON'].includes(d.statut_workflow)
        );
        let total = dossiers.reduce((sum, d) => {
            const amt = parseFloat(d.montant_vote || d.montant_propose_pole || d.montant_demande) || 0;
            return sum + amt;
        }, 0);

        // Prise en compte des variations financières des avenants de l'exercice
        const avenants = (this.state.conventions || []).filter(c => {
            const isAv = Boolean(c.is_avenant || c.type_convention === 'AVENANT' || c.parent_convention_id);
            const avAnnee = Number(c.annee || (c.date_debut ? String(c.date_debut).slice(0, 4) : targetAnnee));
            return isAv && c.structure_id === structureId && avAnnee === targetAnnee && c.statut_signature !== 'REJETE';
        });
        for (const av of avenants) {
            total += (parseFloat(av.montant_delta) || 0);
        }
        return total + (parseFloat(delta) || 0);
    },

    getAvenantsForConvention(parentConvId) {
        if (!parentConvId) return [];
        return (this.state.conventions || []).filter(c =>
            c.parent_convention_id === parentConvId ||
            (c.is_avenant && (c.parent_convention_id === parentConvId || (c.code_hex && c.code_hex.startsWith(parentConvId))))
        );
    },

    async createAvenant(payload) {
        const parentConv = this.state.conventions.find(c => c.id === payload.parent_convention_id) ||
                           this.getEnrichedConventions().find(c => c.id === payload.parent_convention_id);
        if (!parentConv) throw new Error("Convention d'origine introuvable pour rattacher l'avenant.");

        const existingAvenants = this.getAvenantsForConvention(parentConv.id);
        if (existingAvenants.length >= 3) {
            throw new Error("Limite contractuelle atteinte (Art. 11 du Socle Commun) : 3 avenants maximum par convention.");
        }
        const numeroAvenant = existingAvenants.length + 1;
        const annee = Number(payload.annee) || Number(parentConv.annee) || this.activeMillesime || 2027;
        const codeHex = `${parentConv.code_hex}-AV${numeroAvenant}`;

        const montantInitial = parseFloat(payload.montant_initial !== undefined ? payload.montant_initial : (parentConv.montant || parentConv.montant_vote || 0)) || 0;
        const montantDelta = parseFloat(payload.montant_delta) || 0;
        const montantNouveau = parseFloat(payload.montant_nouveau !== undefined ? payload.montant_nouveau : (montantInitial + montantDelta)) || 0;

        // Contrôle du seuil légal de 23 000 € (cumul annuel de la structure)
        const cumulStructure = this.getCumulAnnuelStructure(parentConv.structure_id, annee, montantDelta);
        const isOver23k = cumulStructure >= 23000;
        const isAdmin = this.currentUser?.role === 'admin';

        const avenantRow = {
            id: 'conv-av-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
            parent_convention_id: parentConv.id,
            is_avenant: true,
            numero_avenant: numeroAvenant,
            code_hex: codeHex,
            structure_id: parentConv.structure_id,
            pole_id: parentConv.pole_id,
            dossier_id: parentConv.dossier_id,
            type_convention: 'AVENANT',
            annee: annee,
            date_debut: parentConv.date_debut,
            date_fin: payload.date_fin || parentConv.date_fin,
            montant_initial: montantInitial,
            montant_delta: montantDelta,
            montant_nouveau: montantNouveau,
            montant: montantNouveau,
            cumul_annuel_calcule: cumulStructure,
            soumis_visa_cdg: isOver23k,
            statut_visa_cdg: isOver23k ? (isAdmin ? 'VISE_CDG' : 'ATTENTE_VISA_CDG') : 'NON_SOUMIS',
            date_visa_cdg: (isOver23k && isAdmin) ? new Date().toISOString() : null,
            statut_signature: (isOver23k && !isAdmin) ? 'ATTENTE_VISA_CDG' : 'EN_ATTENTE',
            transmis_asso: false,
            objet_avenant: payload.objet_avenant || `Avenant n° ${numeroAvenant} à la convention #${parentConv.code_hex}`,
            articles: Array.isArray(payload.articles) && payload.articles.length > 0 ? payload.articles : (window.CCMVR.CONFIG.AVENANT_MODELE_DEFAUT?.articles || []),
            created_at: new Date().toISOString()
        };

        let savedAv = null;
        if (this.supabase && parentConv.structure_id && parentConv.pole_id) {
            try {
                const isStructUuid = typeof parentConv.structure_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentConv.structure_id);
                const isDossierUuid = typeof parentConv.dossier_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentConv.dossier_id);
                const isParentUuid = typeof parentConv.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parentConv.id);
                if (isStructUuid) {
                    const sbAvRowBase = {
                        code_hex: codeHex,
                        structure_id: parentConv.structure_id,
                        dossier_id: isDossierUuid ? parentConv.dossier_id : null,
                        pole_id: parentConv.pole_id,
                        type_convention: 'AVENANT',
                        date_debut: parentConv.date_debut || `${annee}-01-01`,
                        date_fin: payload.date_fin || parentConv.date_fin || `${annee}-12-31`,
                        duree_mois: 12,
                        statut_signature: (isOver23k && !isAdmin) ? 'ATTENTE_VISA_CDG' : 'EN_ATTENTE',
                        nom_fichier_docx: (avenantRow.objet_avenant || 'Avenant').slice(0, 250)
                    };
                    const sbAvRowFull = {
                        ...sbAvRowBase,
                        parent_convention_id: isParentUuid ? parentConv.id : null,
                        montant_delta: montantDelta,
                        montant_nouveau: montantNouveau
                    };
                    let { data, error } = await this.supabase.from('conventions').insert(sbAvRowFull).select().single();
                    if (error) {
                        console.warn('[Supabase] Insertion avenant avec colonnes étendues échouée, repli schéma standard :', error.message);
                        ({ data, error } = await this.supabase.from('conventions').insert(sbAvRowBase).select().single());
                    }
                    if (error) throw new Error(error.message || 'Échec de création de l\'avenant dans Supabase.');
                    if (data) savedAv = data;
                }
            } catch (err) {
                throw new Error(err?.message || 'Échec de création de l\'avenant dans Supabase.');
            }
        }
        if (savedAv) {
            avenantRow.id = savedAv.id;
        }

        this.state.conventions.unshift(avenantRow);
        await this.saveConventionCustomMeta(avenantRow.id, avenantRow.code_hex, {
            type_code: 'AVENANT',
            is_avenant: true,
            parent_convention_id: parentConv.id,
            numero_avenant: numeroAvenant,
            objet_specifique: avenantRow.objet_avenant,
            montant_initial: montantInitial,
            montant_delta: montantDelta,
            montant_nouveau: montantNouveau,
            soumis_visa_cdg: isOver23k,
            statut_visa_cdg: avenantRow.statut_visa_cdg,
            date_visa_cdg: avenantRow.date_visa_cdg,
            articles_corps: avenantRow.articles
        });

        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return avenantRow;
    },

    async visaCdgAvenant(avenantId) {
        const av = this.state.conventions.find(c => c.id === avenantId);
        if (!av) throw new Error("Avenant introuvable.");

        const dateIso = new Date().toISOString();
        av.statut_visa_cdg = 'VISE_CDG';
        av.visa_cdg_valide = true;
        av.date_visa_cdg = dateIso;
        av.vise_par = this.currentUser?.nom || 'Contrôle de Gestion CCMVR';
        if (av.statut_signature === 'ATTENTE_VISA_CDG') {
            av.statut_signature = 'EN_ATTENTE';
        }

        const meta = this.getConventionCustomMeta(av);
        meta.statut_visa_cdg = 'VISE_CDG';
        meta.date_visa_cdg = dateIso;
        meta.visa_cdg_valide = true;
        av.custom_meta = meta;

        if (this.supabase && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(av.id))) {
            const { data, error } = await this.supabase
                .from('conventions')
                .update({
                    statut_signature: av.statut_signature,
                    visa_cdg_valide: true,
                    date_visa_cdg: dateIso,
                    custom_meta: meta
                })
                .eq('id', av.id)
                .select()
                .single();
            if (error) throw new Error(error.message);
            if (data) Object.assign(av, data);
        }

        this.saveConventionCustomMeta(av.id, av.code_hex, meta);
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return av;
    },

    getTarifUnitaire(typePrestationId, annee) {
        const found = this.state.tarifs_millesimes.find(
            t => t.type_prestation_id === typePrestationId && Number(t.annee_millesime) === Number(annee)
        );
        if (found) return parseFloat(found.tarif_unitaire_ht) || 0;
        // Repli sur l'année précédente si non encore défini
        const fallback = this.state.tarifs_millesimes.find(t => t.type_prestation_id === typePrestationId);
        return fallback ? (parseFloat(fallback.tarif_unitaire_ht) || 0) : 0;
    },

    // 5. Actions d'écriture Supabase + Mise à jour état local (avec repli local résilient)
    persistCustomStructures() {
        try {
            localStorage.setItem('ccmvr_saved_structures', JSON.stringify(this.state.structures));
        } catch (_) {}
    },

        // Gestion multi-signataires habilités (Président, Trésorier, Secrétaire, etc.)
    getSignatairesHabilites(structureId) {
        const targetId = structureId || this.activeStructureId;
        const s = this.state.structures.find(x => x.id === targetId || x.siret === targetId) || this.getCurrentStructure() || {};
        let list = [];
        const keysToTry = [s.id, s.siret, targetId, this.activeStructureId].filter(Boolean);
        for (const k of keysToTry) {
            try {
                const gov = JSON.parse(localStorage.getItem('ccmvr_governance_' + k) || '{}');
                if (Array.isArray(gov.signataires_habilites) && gov.signataires_habilites.length > 0) {
                    list = gov.signataires_habilites;
                    break;
                }
            } catch (_) {}
        }
        if ((!list || list.length === 0) && Array.isArray(s.signataires_habilites) && s.signataires_habilites.length > 0) {
            list = s.signataires_habilites;
        }
        if (!list || list.length === 0) {
            list = [{
                id: 'sig-def',
                prenom: s.representant_prenom || '',
                nom: s.representant_nom || '',
                fonction: s.representant_fonction || 'Président(e)',
                email: s.gov_email || s.email_contact || '',
                telephone: s.gov_tel || s.telephone || '',
                est_defaut: true
            }];
        }
        return list;
    },

    saveSignatairesHabilites(structureId, list) {
        const targetId = structureId || this.activeStructureId;
        const s = this.state.structures.find(x => x.id === targetId || x.siret === targetId) || this.getCurrentStructure();
        const keys = [targetId, s?.id, s?.siret, this.activeStructureId].filter(Boolean);
        
        keys.forEach(k => {
            let gov = {};
            try {
                gov = JSON.parse(localStorage.getItem('ccmvr_governance_' + k) || '{}');
            } catch (_) {}
            gov.signataires_habilites = list;
            try {
                localStorage.setItem('ccmvr_governance_' + k, JSON.stringify(gov));
            } catch (_) {}
        });

        if (s) {
            s.signataires_habilites = list;
            const def = list.find(x => x.est_defaut) || list[0];
            if (def) {
                s.representant_prenom = def.prenom;
                s.representant_nom = def.nom;
                s.representant_fonction = def.fonction;
                s.signataire_cer_nom = `${def.prenom} ${def.nom}`.trim();
            }
            if (this.supabase && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s.id))) {
                const patch = { signataires_habilites: list };
                if (def) {
                    patch.representant_prenom = def.prenom;
                    patch.representant_nom = def.nom;
                    patch.representant_fonction = def.fonction;
                    patch.signataire_cer_nom = `${def.prenom} ${def.nom}`.trim();
                }
                this.supabase.from('structures').update(patch).eq('id', s.id).then(() => {}).catch(() => {});
            }
        }
    },
    async saveStructure(structPayload) {
        const clean = {
            siret: (structPayload.siret || '').replace(/\s+/g, ''),
            rna: structPayload.rna || null,
            nom_officiel: structPayload.nom_officiel,
            nom_dusage: structPayload.nom_dusage || structPayload.nom_officiel,
            adresse_siege: structPayload.adresse_siege || '',
            code_postal: structPayload.code_postal || '',
            ville: structPayload.ville || '',
            email_contact: structPayload.email_contact || '',
            telephone: structPayload.telephone || '',
            representant_nom: structPayload.representant_nom || '',
            representant_prenom: structPayload.representant_prenom || '',
            representant_fonction: (structPayload.representant_fonction || 'Président(e)').replace(/\s*\([^)]*\)\s*$/, '').trim(),
            iban: (structPayload.iban || '').replace(/\s+/g, ''),
            bic: structPayload.bic || '',
            signataire_cer_nom: structPayload.signataire_cer_nom || `${structPayload.representant_prenom || ''} ${structPayload.representant_nom || ''}`.trim(),
            date_signature_cer: structPayload.date_signature_cer || null
        };

        const extraGov = {
            gov_type: structPayload.gov_type || 'PRESIDENCE_UNIQUE',
            gov_membres: structPayload.gov_membres || '',
            gov_email: structPayload.gov_email || structPayload.email_contact || '',
            gov_tel: structPayload.gov_tel || structPayload.telephone || '',
            telephone: structPayload.telephone || '',
            email_contact: structPayload.email_contact || ''
        };

        if (this.supabase) {
            try {
                const isUuid = typeof structPayload.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(structPayload.id);
                const upsertPayload = isUuid ? { id: structPayload.id, ...clean } : clean;
                const { data, error } = isUuid && this.currentUser?.role === 'association'
                    ? await this.supabase
                        .from('structures')
                        .update(clean)
                        .eq('id', structPayload.id)
                        .select()
                        .single()
                    : await this.supabase
                        .from('structures')
                        .upsert(upsertPayload, { onConflict: 'siret' })
                        .select()
                        .single();
                if (!error && data) {
                    const mergedData = { ...data, ...extraGov };
                    const idx = this.state.structures.findIndex(s => s.id === structPayload.id || s.id === data.id || s.siret === data.siret);
                    if (idx >= 0) this.state.structures[idx] = Object.assign(this.state.structures[idx], mergedData);
                    else this.state.structures.push(mergedData);
                    this.activeStructureId = data.id;
                    this.persistCustomStructures();
                    return mergedData;
                } else if (error) {
                    console.warn('Erreur Supabase saveStructure :', error);
                    throw new Error(error.message || 'Échec de mise à jour de la fiche structure dans Supabase.');
                }
            } catch (e) {
                throw new Error(e?.message || 'Échec de mise à jour de la fiche structure dans Supabase.');
            }
        }

        // Repli local si hors-ligne
        const existingIdx = this.state.structures.findIndex(s => (structPayload.id && s.id === structPayload.id) || (clean.siret && s.siret === clean.siret));
        const localData = {
            id: structPayload.id || (existingIdx >= 0 ? this.state.structures[existingIdx].id : ('struct-' + Date.now() + '-' + Math.floor(Math.random() * 1000))),
            ...clean,
            ...extraGov
        };
        if (existingIdx >= 0) this.state.structures[existingIdx] = Object.assign(this.state.structures[existingIdx], localData);
        else this.state.structures.push(localData);
        this.activeStructureId = localData.id;
        this.persistCustomStructures();
        return localData;
    },

    async submitGrantApplication({ dossierPayload, budgetPayload, criteresValues }) {
        const fin = window.CCMVR.FinanceEngine;
        const ratios = fin.calculateFinancialRatios({
            ...budgetPayload,
            subvention_ccmvr_demandee: dossierPayload.montant_demande
        });

        const codeHex = dossierPayload.code_hex || fin.generateHexId();
        const natureMeta = {
            nature_demande: dossierPayload.nature_demande || 'MONETAIRE',
            nature_categories: dossierPayload.nature_categories || [],
            nature_details: dossierPayload.nature_details || '',
            description_projet: dossierPayload.description_projet || '',
            motivation_demande: dossierPayload.motivation_demande || '',
            commentaire_association: dossierPayload.commentaire_association || '',
            budget_type_choice: dossierPayload.budget_type_choice || budgetPayload?.budget_type_choice || null,
            categorie_id: dossierPayload.categorie_id || null,
            categorie_nom: dossierPayload.categorie_nom || null,
            criteres_reponses: criteresValues || [],
            statut_nature: (dossierPayload.nature_demande === 'NATURE' || dossierPayload.nature_demande === 'MIXTE') ? 'EN_ATTENTE_VALORISATION' : 'SANS_OBJET',
            montant_valorise_nature: Number(dossierPayload.montant_valorise_nature) || 0
        };

        // Colonnes réelles pour la table Supabase dossiers_subventions (metadata JSONB dédiée)
        const supabaseDossierRow = {
            code_hex: codeHex,
            structure_id: dossierPayload.structure_id,
            pole_id: dossierPayload.pole_id,
            annee: Number(dossierPayload.annee) || 2027,
            intitule_projet: dossierPayload.intitule_projet,
            montant_demande: Number(dossierPayload.montant_demande) || 0,
            montant_propose_pole: dossierPayload.montant_propose_pole ?? (dossierPayload.nature_demande === 'NATURE' ? 0 : null),
            statut_workflow: dossierPayload.statut_workflow || 'DEPOSE',
            date_depot: new Date().toISOString(),
            nature_demande: dossierPayload.nature_demande || 'MONETAIRE',
            nature_categories: dossierPayload.nature_categories || [],
            nature_details: dossierPayload.nature_details || '',
            description_projet: dossierPayload.description_projet || '',
            motivation_demande: dossierPayload.motivation_demande || '',
            metadata: natureMeta
        };

        let savedDossier = null;
        if (this.supabase) {
            try {
                // S'assurer que la structure existe dans Supabase avant d'insérer le dossier
                const structObj = this.state.structures.find(s => s.id === dossierPayload.structure_id || (s.siret && s.siret === dossierPayload.siret));
                const isStructUuid = Boolean(structObj?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(structObj.id)));
                const canPersistStruct = this.currentUser?.role !== 'association' || this.hasAssoPermission('edit_profil');
                if (structObj && (!isStructUuid || (canPersistStruct && !structObj._persistedFromSupabase))) {
                    const ensuredStruct = await this.saveStructure(structObj);
                    if (ensuredStruct && ensuredStruct.id) {
                        supabaseDossierRow.structure_id = ensuredStruct.id;
                    }
                }
                const targetDossierId = dossierPayload.id || this._genUuid();
                const isAssoRole = this.currentUser?.role === 'association';
                if (dossierPayload.id) {
                    if (isAssoRole) {
                        const { error: rpcErr } = await this.supabase.rpc('ccmvr_asso_update_dossier', {
                            p_dossier_id: targetDossierId,
                            p_patch: {
                                intitule_projet: supabaseDossierRow.intitule_projet,
                                montant_demande: supabaseDossierRow.montant_demande,
                                statut_workflow: supabaseDossierRow.statut_workflow,
                                metadata: natureMeta,
                                commentaire_association: dossierPayload.commentaire_association || null,
                                description_projet: dossierPayload.description_projet || null,
                                motivation_demande: dossierPayload.motivation_demande || null,
                                nature_demande: dossierPayload.nature_demande || null,
                                nature_categories: dossierPayload.nature_categories || null,
                                nature_details: dossierPayload.nature_details || null
                            }
                        });
                        if (rpcErr) throw rpcErr;
                    } else {
                        let { error: dErr } = await this.supabase
                            .from('dossiers_subventions')
                            .update(supabaseDossierRow)
                            .eq('id', targetDossierId);
                        if (dErr && /metadata/i.test(dErr.message || '')) {
                            const legacyRow = { ...supabaseDossierRow, notes_internes_pole: JSON.stringify(natureMeta) };
                            delete legacyRow.metadata;
                            ({ error: dErr } = await this.supabase.from('dossiers_subventions').update(legacyRow).eq('id', targetDossierId));
                        }
                        if (dErr) throw dErr;
                    }
                    const viewName = isAssoRole ? 'v_dossiers_association' : 'dossiers_subventions';
                    const { data } = await this.supabase.from(viewName).select('*').eq('id', targetDossierId).maybeSingle();
                    savedDossier = data || { id: targetDossierId, ...supabaseDossierRow };
                } else {
                    let { error: dErr } = await this.supabase
                        .from('dossiers_subventions')
                        .insert({ id: targetDossierId, ...supabaseDossierRow });
                    if (dErr && /metadata/i.test(dErr.message || '')) {
                        const legacyRow = { ...supabaseDossierRow, notes_internes_pole: JSON.stringify(natureMeta) };
                        delete legacyRow.metadata;
                        ({ error: dErr } = await this.supabase.from('dossiers_subventions').insert({ id: targetDossierId, ...legacyRow }));
                    }
                    if (dErr) throw dErr;
                    const viewName = isAssoRole ? 'v_dossiers_association' : 'dossiers_subventions';
                    const { data } = await this.supabase.from(viewName).select('*').eq('id', targetDossierId).maybeSingle();
                    savedDossier = data || { id: targetDossierId, ...supabaseDossierRow };
                }
            } catch (err) {
                console.error('Erreur Supabase insert/update dossier_subvention :', err);
                throw new Error(err?.message || 'Échec de l\'enregistrement du dossier dans la base de données.');
            }
        }
        if (!savedDossier) {
            savedDossier = {
                id: dossierPayload.id || ('dos-' + Date.now() + '-' + Math.floor(Math.random() * 1000)),
                ...supabaseDossierRow
            };
        }

        try {
            await this.bindDraftJustificatifsToDossier(savedDossier.id, savedDossier.structure_id || supabaseDossierRow.structure_id);
        } catch (errBind) {
            console.warn('[Justificatifs] Liaison des brouillons différée:', errBind);
        }

        const fullMemoryDossier = {
            ...savedDossier,
            ...natureMeta,
            categorie_id: dossierPayload.categorie_id || null,
            categorie_nom: dossierPayload.categorie_nom || null,
            description_projet: dossierPayload.description_projet || dossierPayload.motivation_demande || '',
            motivation_demande: dossierPayload.motivation_demande || dossierPayload.description_projet || ''
        };

        const existingIdx = dossierPayload.id ? this.state.dossiers_subventions.findIndex(d => d.id === dossierPayload.id) : -1;
        if (existingIdx >= 0) {
            this.state.dossiers_subventions[existingIdx] = { ...this.state.dossiers_subventions[existingIdx], ...fullMemoryDossier };
        } else {
            this.state.dossiers_subventions.unshift(fullMemoryDossier);
        }
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));

        // Sauvegarde du budget et des ratios calculés
        const budgetRow = {
            dossier_id: savedDossier.id,
            annee: savedDossier.annee,
            type_formulaire: savedDossier.montant_demande >= 23000 ? 'ANALYTIQUE' : 'SIMPLIFIE',
            total_charges: ratios.total_charges,
            total_produits: ratios.total_produits,
            charges_personnel: Number(budgetPayload.charges_personnel) || 0,
            achats_charges_externes: Number(budgetPayload.achats_charges_externes) || 0,
            subventions_publiques_total: Number(budgetPayload.subventions_publiques_total) || Number(dossierPayload.montant_demande) || 0,
            subvention_ccmvr_demandee: Number(dossierPayload.montant_demande) || 0,
            cotisations: Number(budgetPayload.cotisations) || 0,
            tresorerie_banque: Number(budgetPayload.tresorerie_banque) || 0,
            fonds_propres_reserves: Number(budgetPayload.fonds_propres_reserves) || 0,
            actif_circulant: Number(budgetPayload.actif_circulant) || Number(budgetPayload.tresorerie_banque) || 0,
            dettes_court_terme: Number(budgetPayload.dettes_court_terme) || 0,
            frng_calcule: ratios.frng_calcule,
            tresorerie_mois_charges: ratios.tresorerie_mois_charges,
            taux_dependance_publique: ratios.taux_dependance_publique,
            taux_dependance_ccmvr: ratios.taux_dependance_ccmvr,
            caf_calculee: ratios.caf_calculee,
            alerte_tresorerie_surplus: ratios.alerte_tresorerie_surplus,
            alerte_continuite_fragile: ratios.alerte_continuite_fragile
        };

        let savedBudget = null;
        if (this.supabase) {
            try {
                const { data, error: bErr } = await this.supabase
                    .from('budgets_exercices')
                    .upsert(budgetRow, { onConflict: 'dossier_id' })
                    .select()
                    .single();
                if (!bErr && data) {
                    savedBudget = data;
                } else if (bErr) {
                    console.warn('Erreur Supabase upsert budget_exercice :', bErr);
                }
            } catch (_) {}
        }
        const fullMemoryBudget = { ...budgetPayload, ...(savedBudget || { id: 'bud-' + Date.now(), ...budgetRow }) };
        const existingBudgetIdx = this.state.budgets_exercices.findIndex(b => b.dossier_id === savedDossier.id);
        if (existingBudgetIdx >= 0) {
            this.state.budgets_exercices[existingBudgetIdx] = { ...this.state.budgets_exercices[existingBudgetIdx], ...fullMemoryBudget };
        } else {
            this.state.budgets_exercices.push(fullMemoryBudget);
        }
        fullMemoryDossier.budget = fullMemoryBudget;
        localStorage.setItem('ccmvr_custom_budgets', JSON.stringify(this.state.budgets_exercices));

        // Sauvegarde des réponses aux critères dynamiques du pôle
        if (criteresValues && criteresValues.length > 0) {
            const memoryRows = [];
            const supabaseRows = [];
            for (const cv of criteresValues) {
                const critCode = cv.critere_code || cv.code || cv.code_variable || cv.critere_id;
                const matchedCrit = (this.state.criteres_metiers || []).find(cm => cm.id === cv.critere_id || cm.code_variable === critCode);
                const critUuid = matchedCrit ? matchedCrit.id : null;

                const memRow = {
                    id: 'vc-' + Date.now() + '-' + Math.random().toString(36).substr(2, 6),
                    dossier_id: savedDossier.id,
                    critere_id: critUuid || cv.critere_id || critCode,
                    critere_code: critCode,
                    code_variable: critCode,
                    valeur_texte: cv.valeur_texte ?? null,
                    valeur_numerique: cv.valeur_numerique ?? null,
                    valeur_booleenne: cv.valeur_booleenne ?? null
                };
                memoryRows.push(memRow);

                if (critUuid && critUuid.length === 36 && !critUuid.startsWith('cm-')) {
                    supabaseRows.push({
                        dossier_id: savedDossier.id,
                        critere_id: critUuid,
                        valeur_texte: cv.valeur_texte ?? null,
                        valeur_numerique: cv.valeur_numerique ?? null,
                        valeur_booleenne: cv.valeur_booleenne ?? null
                    });
                }
            }

            if (this.supabase && supabaseRows.length > 0) {
                try {
                    if (dossierPayload.id) {
                        await this.supabase.from('valeurs_criteres').delete().eq('dossier_id', savedDossier.id);
                    }
                    const { error: vcErr } = await this.supabase
                        .from('valeurs_criteres')
                        .insert(supabaseRows);
                    if (vcErr) console.warn('Erreur insertion valeurs_criteres:', vcErr);
                } catch (eVc) {
                    console.warn('Exception insertion valeurs_criteres:', eVc);
                }
            }
            this.state.valeurs_criteres = (this.state.valeurs_criteres || []).filter(v => v.dossier_id !== savedDossier.id);
            this.state.valeurs_criteres.push(...memoryRows);
            localStorage.setItem('ccmvr_custom_valeurs_criteres', JSON.stringify(this.state.valeurs_criteres));
        }

        return fullMemoryDossier;
    },

    async updateDossierInstruction(dossierId, patch) {
        let updated = null;
        if (this.supabase) {
            const isAssoRole = this.currentUser?.role === 'association';
            if (isAssoRole) {
                const rpcPatch = {};
                const allowedAssoCols = [
                    'statut_workflow', 'intitule_projet', 'montant_demande',
                    'nature_demande', 'nature_categories', 'nature_details',
                    'description_projet', 'motivation_demande', 'commentaire_association',
                    'metadata', 'date_depot'
                ];
                for (const k of Object.keys(patch)) {
                    if (allowedAssoCols.includes(k) && patch[k] !== undefined) rpcPatch[k] = patch[k];
                }
                const { error: rpcErr } = await this.supabase.rpc('ccmvr_asso_update_dossier', {
                    p_dossier_id: dossierId,
                    p_patch: rpcPatch
                });
                if (rpcErr) {
                    throw new Error(rpcErr.message || 'Échec de mise à jour du dossier association.');
                }
                const { data: viewRow } = await this.supabase
                    .from('v_dossiers_association')
                    .select('*')
                    .eq('id', dossierId)
                    .maybeSingle();
                updated = viewRow || { id: dossierId, ...rpcPatch };
            } else {
                // Filtrer pour n'envoyer à Supabase que les colonnes réellement existantes dans PostgreSQL
                const cleanPatch = {};
                const allowedSupabaseCols = [
                    'statut_workflow', 'montant_propose_pole', 'montant_vote',
                    'notes_internes_pole', 'notes_internes_cdg', 'intitule_projet', 'montant_demande',
                    'motif_incomplet', 'date_avis_pole', 'date_retour_cdg', 'date_visa_cdg', 'date_commission', 'date_vote_conseil',
                    'nature_demande', 'nature_categories', 'nature_details',
                    'description_projet', 'motivation_demande', 'historique_etapes', 'commentaire_association',
                    'document_complementaire_path', 'document_complementaire_nom', 'metadata'
                ];
                for (const k of Object.keys(patch)) {
                    if (allowedSupabaseCols.includes(k) && patch[k] !== undefined) cleanPatch[k] = patch[k];
                }
                cleanPatch.updated_at = new Date().toISOString();

                const { data, error } = await this.supabase
                    .from('dossiers_subventions')
                    .update(cleanPatch)
                    .eq('id', dossierId)
                    .select()
                    .single();
                if (!error && data) {
                    updated = data;
                } else if (error) {
                    console.warn('[Supabase] update dossier tentative étendue échouée, repli sur colonnes de base:', error);
                    const baseCols = ['statut_workflow', 'montant_propose_pole', 'montant_vote', 'notes_internes_pole', 'notes_internes_cdg', 'intitule_projet', 'montant_demande', 'motif_incomplet', 'date_visa_cdg', 'date_vote_conseil'];
                    const minimalPatch = {};
                    for (const k of baseCols) {
                        if (cleanPatch[k] !== undefined) minimalPatch[k] = cleanPatch[k];
                    }
                    minimalPatch.updated_at = cleanPatch.updated_at;
                    const { data: fbData, error: fbErr } = await this.supabase
                        .from('dossiers_subventions')
                        .update(minimalPatch)
                        .eq('id', dossierId)
                        .select()
                        .single();
                    if (!fbErr && fbData) {
                        updated = fbData;
                    } else {
                        throw new Error(fbErr?.message || error.message || 'Échec de mise à jour du dossier dans Supabase.');
                    }
                }
            }
        }
        const idx = this.state.dossiers_subventions.findIndex(d => d.id === dossierId);
        if (idx >= 0) {
            const current = this.state.dossiers_subventions[idx];
            let history = current.historique_etapes || [];
            if (patch.nouvelle_etape_historique) {
                history = [...history, patch.nouvelle_etape_historique];
            }
            updated = { ...current, ...(updated || {}), ...patch, historique_etapes: history, updated_at: new Date().toISOString() };
            this.state.dossiers_subventions[idx] = updated;
        } else if (updated) {
            if (patch.nouvelle_etape_historique) {
                updated.historique_etapes = [patch.nouvelle_etape_historique];
            }
            this.state.dossiers_subventions.unshift(updated);
        }

        // Sauvegarde immédiate et systématique dans le stockage local persistant
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));

        const targetDossier = updated || (idx >= 0 ? this.state.dossiers_subventions[idx] : null);

        // Si le dossier passe en VOTE_CONSEIL, on crée ou met à jour automatiquement la convention dans le registre
        if (patch.statut_workflow === 'VOTE_CONSEIL' && targetDossier) {
            await this.ensureConventionForVotedDossier(targetDossier);
        }

        // Déclenchement automatique des e-mails transactionnels officiels (Brevo / Supabase)
        if (patch.statut_workflow && targetDossier) {
            this.handleWorkflowNotifications(targetDossier, patch.statut_workflow, patch).catch(e => {
                console.warn('[NotificationService] Échec notification workflow :', e);
            });
        }

        return updated;
    },

    async handleWorkflowNotifications(dossier, newStatus, patch = {}) {
        if (!window.CCMVR || !window.CCMVR.NotificationService) return;
        const structure = this.state.structures.find(s => s.id === dossier.structure_id) || dossier.structure || {};
        const montant = parseFloat(dossier.montant_vote || dossier.montant_propose_pole || dossier.montant_demande) || 0;
        const notes = patch.notes_internes_pole || patch.notes_internes_cdg || patch.nouvelle_etape_historique?.commentaire || '';

        // Notifications ciblées (anti-spam) : seules les décisions finales votées sont envoyées par e-mail ;
        // les étapes intermédiaires internes sont suivies via les pastilles d'action du portail.
        try {
            if (newStatus === 'VOTE_CONSEIL') {
                const convention = this.state.conventions.find(c => c.dossier_id === dossier.id);
                await window.CCMVR.NotificationService.notifyDossierVotedCouncil({
                    dossier,
                    structure,
                    convention,
                    montant,
                    delibRef: notes
                });
            }
        } catch (err) {
            console.warn('[Store] Erreur envoi notification workflow :', err);
        }
    },

    async archiveOrDeleteDossier(dossierId, motif = '') {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId);
        if (!d) throw new Error('Dossier introuvable');
        if (d.statut_workflow === 'VALIDE_COMMISSION' || d.statut_workflow === 'VOTE_CONSEIL') {
            throw new Error('Interdiction juridique : un dossier validé en commission ou voté au Conseil communautaire ne peut pas être supprimé pour préserver la traçabilité des actes publics.');
        }

        const historyEntry = {
            date: new Date().toISOString(),
            acteur: this.currentUser?.nom || this.currentUser?.email || 'Contrôleur de Gestion',
            role: this.currentUser?.role || 'admin',
            etape: 'ARCHIVE_ANNULATION',
            montant: 0,
            commentaire: motif || 'Dossier annulé et archivé par le Contrôle de Gestion'
        };

        return await this.updateDossierInstruction(dossierId, {
            statut_workflow: 'ARCHIVE',
            notes_internes_cdg: motif || 'Annulé et archivé par le CDG',
            nouvelle_etape_historique: historyEntry
        });
    },

    async ensureConventionForVotedDossier(dossier) {
        const existing = this.state.conventions.find(
            c => c.dossier_id === dossier.id && this.normalizeConventionTypeCode(c.type_convention) === 'COM_OBJECTIFS'
        );
        if (existing) return existing;

        const fin = window.CCMVR.FinanceEngine;
        const montant = parseFloat(dossier.montant_vote || dossier.montant_propose_pole || dossier.montant_demande) || 0;
        const isPluriannuelle = this.isDossierSoumisCdg(dossier) || montant >= 23000;
        const annee = Number(dossier.annee) || 2027;
        const dureeAnnees = isPluriannuelle ? 3 : 1;
        const struct = this.state.structures.find(s => s.id === dossier.structure_id);
        const pole = this.state.poles.find(p => p.id === dossier.pole_id);
        const cleanNom = (struct?.nom_dusage || struct?.nom_officiel || 'ASSO').replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
        const codeHexUsed = this.state.conventions.some(c => c.code_hex === dossier.code_hex);
        const codeHex = codeHexUsed ? fin.generateHexId() : dossier.code_hex;

        const convRow = {
            code_hex: codeHex,
            structure_id: dossier.structure_id,
            dossier_id: dossier.id,
            pole_id: dossier.pole_id,
            type_convention: 'COM_OBJECTIFS',
            date_debut: `${annee}-01-01`,
            date_fin: `${annee + dureeAnnees - 1}-12-31`,
            duree_mois: dureeAnnees * 12,
            statut_signature: 'ATTENTE_TRANSMISSION',
            date_signature_asso: null,
            date_signature_ccmvr: null,
            nom_fichier_docx: dossier.intitule_projet || 'Convention d\'Objectifs et de Moyens',
            nom_fichier_pdf: `${annee}_${pole?.code || 'CCMVR'}_${struct?.siret || '000'}_${cleanNom}_${codeHex}.pdf`
        };

        let saved = null;
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('conventions')
                .insert(convRow)
                .select()
                .single();
            if (error) {
                throw new Error(error.message || 'Échec de génération de la convention dans Supabase.');
            }
            if (data) saved = data;
        }
        if (!saved) {
            saved = { id: 'conv-' + Date.now() + '-' + Math.floor(Math.random() * 1000), ...convRow };
        }

        const metaObj = {
            type_code: 'COM_OBJECTIFS',
            intitule: dossier.intitule_projet || 'Convention d\'Objectifs et de Moyens',
            montant_specifique: montant,
            date_vote_conseil: new Date().toISOString(),
            transmis_asso: false
        };
        this.saveConventionCustomMeta(saved.id, saved.code_hex, metaObj);

        this.state.conventions.unshift(saved);
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return saved;
    },

    // Alias de compatibilité
    async saveCustomConvention(payload) {
        return this.createOrUpdateCustomConvention(payload);
    },

    // Création ou édition d'une convention multi-type (COM, Minibus, Locaux, Personnel, ou Hors Cadre)
    async createOrUpdateCustomConvention(payload) {
        const fin = window.CCMVR.FinanceEngine;
        const struct = this.state.structures.find(s => s.id === payload.structure_id) || {};
        const pole = this.state.poles.find(p => p.id === payload.pole_id) || this.state.poles[0] || {};
        const normType = this.normalizeConventionTypeCode(payload.type_convention || payload.type_code);
        const isHorsCadre = normType === 'HORS_CADRE';
        const isAdmin = this.currentUser?.role === 'admin';
        const annee = payload.annee || this.activeMillesime || 2027;
        const cleanNom = (struct.nom_dusage || struct.nom_officiel || 'ASSO').replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
        const intituleText = payload.intitule || payload.objet_specifique || '';

        const start = new Date(payload.date_debut || `${annee}-01-01`);
        const end = new Date(payload.date_fin || `${annee}-12-31`);
        const dureeMois = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 30)));

        let savedConv = null;

        if (payload.id) {
            const existing = this.state.conventions.find(c => c.id === payload.id);
            const patchRow = {
                structure_id: payload.structure_id,
                dossier_id: payload.dossier_id || null,
                pole_id: payload.pole_id,
                type_convention: normType,
                date_debut: payload.date_debut,
                date_fin: payload.date_fin,
                duree_mois: dureeMois,
                nom_fichier_docx: intituleText.slice(0, 250)
            };
            if (isHorsCadre && !isAdmin && existing?.statut_signature !== 'VALIDE') {
                const oldMeta = this.getConventionCustomMeta(existing);
                if (!oldMeta.visa_cdg_valide) {
                    patchRow.statut_signature = 'ATTENTE_VISA_CDG';
                }
            }
            if (this.supabase) {
                const { data, error } = await this.supabase
                    .from('conventions')
                    .update(patchRow)
                    .eq('id', payload.id)
                    .select()
                    .single();
                if (error) throw new Error(error.message || 'Échec de mise à jour de la convention.');
                savedConv = data;
            }
            if (!savedConv) {
                savedConv = { ...(existing || {}), id: payload.id, ...patchRow };
            }
            const idx = this.state.conventions.findIndex(c => c.id === savedConv.id);
            if (idx >= 0) this.state.conventions[idx] = savedConv;
        } else {
            const codeHex = fin.generateHexId();
            const initialStatut = payload.statut_signature || ((isHorsCadre && !isAdmin) ? 'ATTENTE_VISA_CDG' : 'EN_ATTENTE');
            const convRow = {
                code_hex: codeHex,
                structure_id: payload.structure_id,
                dossier_id: payload.dossier_id || null,
                pole_id: payload.pole_id,
                type_convention: normType,
                date_debut: payload.date_debut || `${annee}-01-01`,
                date_fin: payload.date_fin || `${annee}-12-31`,
                duree_mois: dureeMois,
                statut_signature: initialStatut,
                date_signature_asso: null,
                date_signature_ccmvr: payload.date_signature_ccmvr || null,
                visa_cdg_valide: isHorsCadre ? isAdmin : true,
                date_visa_cdg: (isHorsCadre && isAdmin) ? new Date().toISOString() : null,
                nom_fichier_docx: intituleText.slice(0, 250),
                nom_fichier_pdf: `${annee}_${pole.code || 'CCMVR'}_${normType}_${cleanNom}_${codeHex}.pdf`
            };
            if (this.supabase) {
                const { data, error } = await this.supabase
                    .from('conventions')
                    .insert(convRow)
                    .select()
                    .single();
                if (error) throw new Error(error.message || 'Échec de création de la convention.');
                savedConv = data;
            }
            if (!savedConv) {
                savedConv = { id: 'conv-' + Date.now() + '-' + Math.floor(Math.random() * 1000), ...convRow };
            }
            this.state.conventions.unshift(savedConv);
        }

        // Sauvegarde de l'annexe personnalisée et/ou des articles Hors Cadre propres à cette convention
        const existingMeta = this.getConventionCustomMeta(savedConv);
        const clausesArr = payload.annexe_clauses || payload.clauses_specifiques || existingMeta.annexe_clauses || [];
        const visaOk = isHorsCadre ? (isAdmin ? true : Boolean(existingMeta.visa_cdg_valide)) : true;
        const metaObj = {
            ...existingMeta,
            type_code: normType,
            intitule: intituleText,
            objet_specifique: intituleText,
            prescriptions_specifiques: payload.prescriptions_specifiques || '',
            montant_specifique: payload.montant_specifique !== undefined ? Number(payload.montant_specifique) : existingMeta.montant_specifique,
            annexe_intitule: payload.annexe_intitule || '',
            annexe_clauses: clausesArr,
            clauses_specifiques: clausesArr,
            articles_corps: isHorsCadre ? (payload.articles_corps || []) : null,
            visa_cdg_valide: visaOk,
            statut_visa_cdg: visaOk ? 'VISE_CDG' : 'ATTENTE_VISA_CDG',
            date_visa_cdg: (isHorsCadre && isAdmin && !existingMeta.date_visa_cdg) ? new Date().toISOString() : (existingMeta.date_visa_cdg || null),
            updated_at: new Date().toISOString()
        };
        await this.saveConventionCustomMeta(savedConv.id, savedConv.code_hex, metaObj);
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));

        return savedConv;
    },

    async visaHorsCadreConvention(conventionId) {
        const conv = this.state.conventions.find(c => c.id === conventionId);
        if (!conv) return;
        const meta = this.getConventionCustomMeta(conv);
        const nowIso = new Date().toISOString();
        meta.visa_cdg_valide = true;
        meta.statut_visa_cdg = 'VISE_CDG';
        meta.date_visa_cdg = nowIso;
        meta.vise_par = this.currentUser?.nom || 'Contrôleur de Gestion CCMVR';
        await this.saveConventionCustomMeta(conv.id, conv.code_hex, meta);

        const nextStatus = conv.statut_signature === 'ATTENTE_VISA_CDG' ? 'EN_ATTENTE' : conv.statut_signature;
        let updated = { ...conv, statut_signature: nextStatus, visa_cdg_valide: true, date_visa_cdg: nowIso };
        if (this.supabase) {
            const { data, error } = await this.supabase
                .from('conventions')
                .update({ statut_signature: nextStatus, visa_cdg_valide: true, date_visa_cdg: nowIso })
                .eq('id', conventionId)
                .select()
                .single();
            if (error) throw new Error(error.message || 'Échec du visa CDG sur la convention.');
            if (data) updated = { ...data, custom_meta: meta };
        }
        const idx = this.state.conventions.findIndex(c => c.id === conventionId);
        if (idx >= 0) this.state.conventions[idx] = updated;
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return updated;
    },

    // Protection anti-suppression : les données métier liées au SIREN/SIRET ne sont jamais détruites depuis le portail.
    // Seule une suppression manuelle dans Supabase supprime réellement les données.
    async deleteStructureAndRelatedData(structId) {
        throw new Error('Conformément aux règles de conservation CCMVR, les données d\'une association (SIRET/SIREN, dossiers, conventions) sont conservées même si ses comptes sont révoqués. Pour une purge définitive, intervenez directement dans Supabase.');
    },

    // Suppression intégrale d'un dossier (et de tous ses actes/conventions) par le CDG (pour purge des tests)
    async deleteDossierAndRelatedData(dossierId) {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId || (x.code_hex && x.code_hex === dossierId));
        const resolvedId = d ? d.id : dossierId;
        const codeHex = d ? d.code_hex : (typeof dossierId === 'string' && dossierId.length <= 10 ? dossierId : null);
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

        // 1. Suppression dans Supabase
        if (this.supabase) {
            if (this.currentUser?.role === 'association') {
                if (!isUuid(resolvedId)) throw new Error('Identifiant de brouillon invalide.');
                const { error: rpcErr } = await this.supabase.rpc('ccmvr_asso_delete_draft_dossier', { p_dossier_id: resolvedId });
                if (rpcErr) throw new Error(rpcErr.message || 'Impossible de supprimer ce brouillon.');
            } else {
                try {
                    // Repérer les conventions mères liées à ce dossier
                    const convsToPurge = this.state.conventions.filter(c =>
                        c.dossier_id === resolvedId || (c.code_hex && c.code_hex === codeHex)
                    );

                    // 1.1 Supprimer les avenants enfants rattachés par code_hex (ex: #HEX-AV%)
                    if (codeHex) {
                        await this.supabase.from('conventions').delete().like('code_hex', `${codeHex}-AV%`);
                    }
                    for (const c of convsToPurge) {
                        if (c.code_hex && c.code_hex !== codeHex) {
                            await this.supabase.from('conventions').delete().like('code_hex', `${c.code_hex}-AV%`);
                        }
                    }

                    // 1.2 Supprimer les conventions par dossier_id ET par code_hex
                    if (isUuid(resolvedId)) {
                        await this.supabase.from('conventions').delete().eq('dossier_id', resolvedId);
                    }
                    if (codeHex) {
                        await this.supabase.from('conventions').delete().eq('code_hex', codeHex);
                    }

                    // 1.3 Supprimer justificatifs, budgets, prestations et valeurs critères
                    if (isUuid(resolvedId)) {
                        await this.supabase.from('justificatifs_dossiers').delete().eq('dossier_id', resolvedId);
                        await this.supabase.from('prestations_nature_consommees').delete().eq('dossier_id', resolvedId);
                        await this.supabase.from('budgets_exercices').delete().eq('dossier_id', resolvedId);
                        await this.supabase.from('valeurs_criteres').delete().eq('dossier_id', resolvedId);
                        const { error: dErr } = await this.supabase.from('dossiers_subventions').delete().eq('id', resolvedId);
                        if (dErr) throw new Error(dErr.message || 'Échec de suppression du dossier.');
                    }
                    if (codeHex) {
                        await this.supabase.from('dossiers_subventions').delete().eq('code_hex', codeHex);
                    }
                } catch (err) {
                    console.warn('Supabase delete dossier exception :', err);
                    throw err;
                }
            }
        }
        this.state.justificatifs_dossiers = (this.state.justificatifs_dossiers || []).filter(j => j.dossier_id !== resolvedId);

        // 2. Nettoyage mémoire et localStorage des conventions, avenants et documents associés
        const convIdsToDelete = new Set();
        this.state.conventions.forEach(c => {
            if (c.dossier_id === resolvedId || (c.code_hex && c.code_hex === codeHex)) {
                convIdsToDelete.add(c.id);
            }
        });
        this.state.conventions.forEach(c => {
            if (c.parent_convention_id && convIdsToDelete.has(c.parent_convention_id)) {
                convIdsToDelete.add(c.id);
            }
        });

        convIdsToDelete.forEach(cid => {
            localStorage.removeItem(`ccmvr_scan_conv_${cid}`);
            localStorage.removeItem(`ccmvr_custom_meta_conv_${cid}`);
            localStorage.removeItem(`ccmvr_scan_data_${cid}`);
        });

        this.state.conventions = this.state.conventions.filter(c => !convIdsToDelete.has(c.id));
        this.state.budgets_exercices = this.state.budgets_exercices.filter(b => b.dossier_id !== resolvedId);
        this.state.valeurs_criteres = this.state.valeurs_criteres.filter(v => v.dossier_id !== resolvedId);
        this.state.prestations_nature_consommees = (this.state.prestations_nature_consommees || []).filter(p => p.dossier_id !== resolvedId);
        this.state.dossiers_subventions = this.state.dossiers_subventions.filter(x => x.id !== resolvedId && (codeHex ? x.code_hex !== codeHex : true));

        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));
        localStorage.setItem('ccmvr_custom_budgets', JSON.stringify(this.state.budgets_exercices));
        localStorage.setItem('ccmvr_custom_valeurs_criteres', JSON.stringify(this.state.valeurs_criteres));
        localStorage.setItem('ccmvr_prestations_nature_consommees', JSON.stringify(this.state.prestations_nature_consommees));

        return true;
    },

    async deleteConvention(convId) {
        if (!convId) return false;
        const conv = this.state.conventions.find(c => c.id === convId);
        const codeHex = conv?.code_hex;
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

        if (this.supabase) {
            try {
                // Supprimer les avenants enfants liés par leur code_hex (ex: #HEX-AV%)
                if (codeHex) {
                    await this.supabase.from('conventions').delete().like('code_hex', `${codeHex}-AV%`);
                    await this.supabase.from('conventions').delete().eq('code_hex', codeHex);
                }
                if (isUuid(convId)) {
                    await this.supabase.from('conventions').delete().eq('id', convId);
                }
            } catch (err) {
                console.warn('Supabase delete convention exception :', err);
            }
        }

        // Nettoyage mémoire de la convention et de ses avenants
        const idsToRemove = [convId];
        this.state.conventions.forEach(c => {
            if (c.parent_convention_id === convId) idsToRemove.push(c.id);
        });

        idsToRemove.forEach(id => {
            localStorage.removeItem(`ccmvr_scan_conv_${id}`);
            localStorage.removeItem(`ccmvr_custom_meta_conv_${id}`);
            localStorage.removeItem(`ccmvr_scan_data_${id}`);
        });

        this.state.conventions = this.state.conventions.filter(c => !idsToRemove.includes(c.id));
        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return true;
    },

    // 6. Gestion des Critères Métiers Dynamiques par Pôle
    async addCritereMetier(payload) {
        const { data, error } = await this.supabase
            .from('criteres_metiers')
            .insert(payload)
            .select()
            .single();
        if (error) throw error;
        this.state.criteres_metiers.push(data);
        return data;
    },

    async deleteCritereMetier(critereId) {
        if (!critereId) return;
        if (this.supabase) {
            try {
                await this.supabase
                    .from('criteres_metiers')
                    .delete()
                    .eq('id', critereId);
            } catch (err) {
                console.warn('Supabase delete critere exception :', err);
            }
        }
        this.state.criteres_metiers = this.state.criteres_metiers.filter(c => c.id !== critereId);
        localStorage.setItem('ccmvr_custom_criteres', JSON.stringify(this.state.criteres_metiers));
    },

    savePoleFormula(poleCode, expression, description, forfaitSocle = 0, weights = {}) {
        const existing = this.getPoleFormula(poleCode);
        this.state.formules_poles[poleCode] = {
            ...existing,
            expression,
            description,
            forfait_socle: Number(forfaitSocle) || 0,
            weights: { ...(existing.weights || {}), ...(weights || {}) }
        };
        localStorage.setItem('ccmvr_formules_poles', JSON.stringify(this.state.formules_poles));
    },

    getPoleFormula(poleCode) {
        const def = window.CCMVR.CONFIG.FORMULES_POLES[poleCode] || { forfait_socle: 0, weights: {}, expression: '0', description: 'Aucune formule configurée' };
        const saved = this.state.formules_poles[poleCode] || {};
        return {
            ...def,
            ...saved,
            forfait_socle: saved.forfait_socle !== undefined ? saved.forfait_socle : (def.forfait_socle || 0),
            weights: { ...(def.weights || {}), ...(saved.weights || {}) }
        };
    },

    // =========================================================================
    // GESTION DES CATÉGORIES / DISPOSITIFS ET GRILLES PAR PÔLE MÉTIER
    // =========================================================================

    getPoleCategories(poleCode) {
        if (!poleCode) return [];
        let categories = [];
        try {
            const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
            if (savedCustom && savedCustom[poleCode]) {
                const poleData = savedCustom[poleCode];
                if (Array.isArray(poleData.categories)) {
                    categories = poleData.categories;
                } else if (Array.isArray(poleData.volets)) {
                    // Rétrocompatibilité : ancienne structure plate Sport avec volets directs
                    categories = [{
                        id: 'sport_fonct_global',
                        nom: 'Fonctionnement global club',
                        description: 'Dispositif standard de soutien au fonctionnement général des clubs et associations sportives.',
                        mode_calcul: poleData.mode_calcul || 'POINTS',
                        valeur_point: poleData.valeur_point || 5.25,
                        forfait_socle: poleData.forfait_socle || 0,
                        volets: poleData.volets || []
                    }];
                }
            }
        } catch(e){}

        if (categories.length === 0 && window.CCMVR.CONFIG.GRILLES_POLES && window.CCMVR.CONFIG.GRILLES_POLES[poleCode]) {
            const defPole = window.CCMVR.CONFIG.GRILLES_POLES[poleCode];
            if (Array.isArray(defPole.categories)) {
                categories = JSON.parse(JSON.stringify(defPole.categories));
            } else if (Array.isArray(defPole.volets)) {
                categories = [{
                    id: 'sport_fonct_global',
                    nom: 'Fonctionnement global club',
                    description: 'Dispositif standard de soutien au fonctionnement général des clubs et associations sportives.',
                    mode_calcul: defPole.mode_calcul || 'POINTS',
                    valeur_point: defPole.valeur_point || 5.25,
                    forfait_socle: defPole.forfait_socle || 0,
                    volets: defPole.volets || []
                }];
            }
        }

        return categories;
    },

    getPoleCategory(poleCode, categoryId = null) {
        const cats = this.getPoleCategories(poleCode);
        if (cats.length === 0) return null;
        if (categoryId) {
            const found = cats.find(c => c.id === categoryId);
            if (found) return found;
        }
        return cats[0];
    },

    async savePoleCategories(poleCode, categoriesArray) {
        if (!poleCode) return;
        try {
            const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
            savedCustom[poleCode] = {
                pole_code: poleCode,
                categories: categoriesArray
            };
            localStorage.setItem('ccmvr_custom_grilles_poles', JSON.stringify(savedCustom));
        } catch(e){}

        // Persistance et synchronisation temps réel dans Supabase
        if (this.supabase) {
            try {
                const pole = (this.state.poles || []).find(p => p.code === poleCode) || (this.state.poles || [])[0];
                if (pole) {
                    const codeVar = `_SYS_GRILLES_${poleCode}`;
                    const existingConfig = (this.state.criteres_metiers || []).find(c => c.code_variable === codeVar);
                    const payload = {
                        pole_id: pole.id,
                        annee_millesime: 9999,
                        libelle: `Dispositifs & Grilles Métier (${poleCode})`,
                        code_variable: codeVar,
                        type_donnee: 'text',
                        est_obligatoire: true,
                        aide_saisie: JSON.stringify({
                            pole_code: poleCode,
                            categories: categoriesArray
                        }),
                        ordre_affichage: 9998
                    };
                    if (existingConfig && existingConfig.id) {
                        await this.supabase.from('criteres_metiers').update(payload).eq('id', existingConfig.id);
                        existingConfig.aide_saisie = payload.aide_saisie;
                    } else {
                        const { data: newRow } = await this.supabase.from('criteres_metiers').insert(payload).select().single();
                        if (newRow) {
                            if (!this.state.criteres_metiers) this.state.criteres_metiers = [];
                            this.state.criteres_metiers.push(newRow);
                        }
                    }
                }
            } catch (errSync) {
                console.warn(`[CCMVR] Erreur synchronisation Supabase Dispositifs ${poleCode} :`, errSync);
            }
        }
    },

    async savePoleCategory(poleCode, categoryObj) {
        if (!poleCode || !categoryObj) return null;
        const cats = this.getPoleCategories(poleCode);
        const idx = cats.findIndex(c => c.id === categoryObj.id);
        if (idx >= 0) {
            cats[idx] = { ...cats[idx], ...categoryObj };
        } else {
            if (!categoryObj.id) {
                categoryObj.id = 'cat_' + Date.now();
            }
            cats.push(categoryObj);
        }
        await this.savePoleCategories(poleCode, cats);
        return categoryObj;
    },

    async deletePoleCategory(poleCode, categoryId) {
        if (!poleCode || !categoryId) return false;
        const cats = this.getPoleCategories(poleCode).filter(c => c.id !== categoryId);
        await this.savePoleCategories(poleCode, cats);
        return true;
    },

    // Récupération de la grille officielle ou personnalisée du pôle (rétrocompatibilité)
    getPoleGrille(poleCode, categoryId = null) {
        const cat = this.getPoleCategory(poleCode, categoryId);
        if (cat) return cat;
        return window.CCMVR.CONFIG.GRILLES_POLES ? (window.CCMVR.CONFIG.GRILLES_POLES[poleCode] || null) : null;
    },

    savePoleGrille(poleCode, grilleConfig, categoryId = null) {
        try {
            if (grilleConfig && Array.isArray(grilleConfig.categories)) {
                this.savePoleCategories(poleCode, grilleConfig.categories);
            } else if (grilleConfig && (grilleConfig.volets || grilleConfig.nom)) {
                const targetId = categoryId || grilleConfig.id;
                const cat = {
                    ...grilleConfig,
                    id: targetId || 'sport_fonct_global'
                };
                this.savePoleCategory(poleCode, cat);
            } else {
                const savedCustom = JSON.parse(localStorage.getItem('ccmvr_custom_grilles_poles') || '{}');
                savedCustom[poleCode] = grilleConfig;
                localStorage.setItem('ccmvr_custom_grilles_poles', JSON.stringify(savedCustom));
            }
        } catch(e){}
    },

    async updateDossierCategory(dossierId, categorieId, categorieNom) {
        const d = this.state.dossiers_subventions.find(x => x.id === dossierId || x.code_hex === dossierId);
        if (!d) return false;
        d.categorie_id = categorieId;
        d.categorie_nom = categorieNom;

        let meta = (d.metadata && typeof d.metadata === 'object') ? { ...d.metadata } : {};
        if (Object.keys(meta).length === 0 && d.notes_internes_pole) {
            try {
                const parsed = typeof d.notes_internes_pole === 'string' ? JSON.parse(d.notes_internes_pole) : d.notes_internes_pole;
                if (parsed && typeof parsed === 'object') meta = { ...parsed };
            } catch (_) {}
        }
        // Préserver les champs métier déjà extraits par fetchAllFromSupabase()
        if (d.nature_demande && !meta.nature_demande) meta.nature_demande = d.nature_demande;
        if (Array.isArray(d.nature_categories) && d.nature_categories.length > 0 && !meta.nature_categories) meta.nature_categories = d.nature_categories;
        if (d.nature_details && !meta.nature_details) meta.nature_details = d.nature_details;
        if (d.description_projet && !meta.description_projet) meta.description_projet = d.description_projet;
        if (d.motivation_demande && !meta.motivation_demande) meta.motivation_demande = d.motivation_demande;
        if (d.criteres_reponses && !meta.criteres_reponses) meta.criteres_reponses = d.criteres_reponses;

        meta.categorie_id = categorieId;
        meta.categorie_nom = categorieNom;
        d.metadata = meta;

        if (this.supabase) {
            let { error } = await this.supabase
                .from('dossiers_subventions')
                .update({ metadata: meta })
                .eq('id', d.id);
            if (error && /metadata/i.test(error.message || '')) {
                // Repli uniquement si sql/07 non encore appliqué et si notes_internes_pole ne contient pas de texte libre
                const existingNotes = (d.notes_internes_pole || '').trim();
                const safeMeta = existingNotes && !existingNotes.startsWith('{') ? { ...meta, notes: existingNotes } : meta;
                ({ error } = await this.supabase
                    .from('dossiers_subventions')
                    .update({ notes_internes_pole: JSON.stringify(safeMeta) })
                    .eq('id', d.id));
            }
            if (error) {
                console.warn('Erreur Supabase updateDossierCategory:', error);
                throw new Error(error.message || 'Échec de mise à jour de la catégorie.');
            }
        }
        localStorage.setItem('ccmvr_custom_dossiers', JSON.stringify(this.state.dossiers_subventions));
        return true;
    },

    // Téléversement d'un justificatif (Storage Supabase + métadonnées PostgreSQL)
    async uploadJustificatifFile(file, meta = {}) {
        const timestamp = Date.now();
        const safeName = (file.name || 'document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
        const dossierId = meta.dossierId || 'draft';
        const voletId = meta.voletId || 'volet';
        const structureId = meta.structureId || meta.structure_id || this.activeStructureId || this.currentUser?.structure_id || 'common';
        const storagePath = `${structureId}/${dossierId}/${voletId}_${timestamp}_${safeName}`;

        let fileUrl = null;
        let storageSuccess = false;

        if (this.supabase && this.supabase.storage) {
            const { data, error } = await this.supabase.storage
                .from('justificatifs-subventions')
                .upload(storagePath, file, { upsert: true });

            if (error) {
                throw new Error(error.message || 'Échec du téléversement du justificatif vers le stockage sécurisé.');
            }
            if (data) {
                const { data: signedData } = await this.supabase.storage
                    .from('justificatifs-subventions')
                    .createSignedUrl(storagePath, 3600);
                fileUrl = signedData?.signedUrl || null;
                storageSuccess = true;
            }
        }

        // Fallback dataURL uniquement si mode hors-ligne sans client Supabase
        if (!storageSuccess && !this.supabase) {
            fileUrl = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (e) => resolve(e.target.result);
                reader.onerror = () => resolve('');
                reader.readAsDataURL(file);
            });
        }

        const docRecord = {
            id: this._genUuid(),
            dossier_id: dossierId,
            structure_id: structureId,
            volet_id: voletId,
            code_variable: meta.critereCode || null,
            nom_fichier: file.name,
            taille_octets: file.size,
            type_mime: file.type || 'application/pdf',
            url: fileUrl,
            storage_path: storagePath,
            storage_type: storageSuccess ? 'SUPABASE_STORAGE' : 'LOCAL_BLOB',
            date_depot: new Date().toISOString()
        };

        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        if (storageSuccess && this.supabase && isUuid(dossierId) && isUuid(structureId)) {
            const dbRow = {
                id: docRecord.id,
                dossier_id: dossierId,
                structure_id: structureId,
                volet_id: voletId,
                code_variable: docRecord.code_variable,
                nom_fichier: docRecord.nom_fichier,
                taille_octets: docRecord.taille_octets,
                type_mime: docRecord.type_mime,
                storage_path: storagePath,
                storage_type: 'SUPABASE_STORAGE'
            };
            const { data: savedMeta, error: metaErr } = await this.supabase
                .from('justificatifs_dossiers')
                .insert(dbRow)
                .select()
                .single();
            if (!metaErr && savedMeta) {
                Object.assign(docRecord, savedMeta);
                if (!this.state.justificatifs_dossiers) this.state.justificatifs_dossiers = [];
                this.state.justificatifs_dossiers = this.state.justificatifs_dossiers.filter(
                    j => !(j.dossier_id === dossierId && j.volet_id === voletId && j.code_variable === docRecord.code_variable && j.id !== docRecord.id)
                );
                this.state.justificatifs_dossiers.push(docRecord);
            } else if (metaErr) {
                console.warn('[Justificatifs] Erreur enregistrement métadonnées DB:', metaErr);
            }
        } else {
            // Pour un brouillon avant création de l'UUID du dossier, mémoriser les métadonnées légères (sans dataURL si déjà en Storage)
            try {
                const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
                const filtered = existingAll.filter(j => !(j.dossier_id === dossierId && j.volet_id === voletId && j.code_variable === meta.critereCode));
                const cacheRecord = storageSuccess ? { ...docRecord, url: null } : docRecord;
                filtered.push(cacheRecord);
                localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(filtered));
            } catch (_) {}
        }

        return docRecord;
    },

    async bindDraftJustificatifsToDossier(dossierId, structureId) {
        const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        if (!isUuid(dossierId) || !isUuid(structureId)) return;
        let drafts = [];
        try {
            const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
            drafts = existingAll.filter(j => j.dossier_id === 'draft');
            const remaining = existingAll.filter(j => j.dossier_id !== 'draft');
            if (drafts.length === 0) return;
            if (this.supabase) {
                const dbRows = drafts
                    .filter(j => j.storage_path)
                    .map(j => ({
                        id: isUuid(j.id) ? j.id : this._genUuid(),
                        dossier_id: dossierId,
                        structure_id: structureId,
                        volet_id: j.volet_id || 'volet',
                        code_variable: j.code_variable || null,
                        nom_fichier: j.nom_fichier || 'document.pdf',
                        taille_octets: j.taille_octets || null,
                        type_mime: j.type_mime || 'application/pdf',
                        storage_path: j.storage_path,
                        storage_type: 'SUPABASE_STORAGE'
                    }));
                if (dbRows.length > 0) {
                    const { data: inserted, error } = await this.supabase
                        .from('justificatifs_dossiers')
                        .upsert(dbRows, { onConflict: 'id' })
                        .select();
                    if (!error && inserted) {
                        if (!this.state.justificatifs_dossiers) this.state.justificatifs_dossiers = [];
                        this.state.justificatifs_dossiers.push(...inserted);
                    }
                }
            }
            localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(remaining));
        } catch (e) {
            console.warn('[Justificatifs] Erreur liaison brouillons:', e);
        }
    },

    async getSignedStorageUrl(storagePath, expiresIn = 3600) {
        if (!storagePath || !this.supabase || !this.supabase.storage) return null;
        try {
            const { data, error } = await this.supabase.storage
                .from('justificatifs-subventions')
                .createSignedUrl(storagePath, expiresIn);
            if (!error && data?.signedUrl) return data.signedUrl;
        } catch (_) {}
        return null;
    },

    async getJustificatifSignedUrl(justif) {
        if (!justif) return null;
        if (justif.storage_path) {
            const signed = await this.getSignedStorageUrl(justif.storage_path, 3600);
            if (signed) return signed;
        }
        return justif.url || null;
    },

    async uploadConventionScanPdf(convId, structureId, file) {
        if (!file) throw new Error('Aucun fichier sélectionné.');
        if (!this.supabase || !this.supabase.storage) {
            throw new Error('Connexion au stockage sécurisé requise pour déposer un scan PDF.');
        }
        const safeName = (file.name || 'convention_signee.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
        const structPrefix = structureId || this.activeStructureId || this.currentUser?.structure_id || 'common';
        const storagePath = `${structPrefix}/conventions/${convId}_${Date.now()}_${safeName}`;

        const { error: upErr } = await this.supabase.storage
            .from('justificatifs-subventions')
            .upload(storagePath, file, { upsert: true });
        if (upErr) throw new Error(upErr.message || 'Échec du téléversement du scan PDF.');

        const { data: signedData } = await this.supabase.storage
            .from('justificatifs-subventions')
            .createSignedUrl(storagePath, 3600);

        const { data: updatedConv, error: updErr } = await this.supabase
            .from('conventions')
            .update({ scan_storage_path: storagePath, nom_fichier_pdf: safeName })
            .eq('id', convId)
            .select()
            .single();
        if (updErr) throw new Error(updErr.message || 'Échec de mise à jour du chemin scan sur la convention.');

        const idx = this.state.conventions.findIndex(c => c.id === convId);
        if (idx >= 0 && updatedConv) this.state.conventions[idx] = { ...this.state.conventions[idx], ...updatedConv };
        return { storagePath, signedUrl: signedData?.signedUrl || null, convention: updatedConv };
    },

    getJustificatifsForDossier(dossierId) {
        const dbItems = (this.state.justificatifs_dossiers || []).filter(j => j.dossier_id === dossierId);
        let localItems = [];
        try {
            const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
            localItems = existingAll.filter(j => j.dossier_id === dossierId || (dossierId === 'draft' && j.dossier_id === 'draft'));
        } catch (_) {}
        const byId = new Map();
        dbItems.forEach(j => byId.set(j.id, j));
        localItems.forEach(j => { if (!byId.has(j.id)) byId.set(j.id, j); });
        return Array.from(byId.values());
    },

    async deleteJustificatifFile(justifId) {
        const dbItem = (this.state.justificatifs_dossiers || []).find(j => j.id === justifId);
        if (this.supabase) {
            if (dbItem?.storage_path && this.supabase.storage) {
                try {
                    await this.supabase.storage.from('justificatifs-subventions').remove([dbItem.storage_path]);
                } catch (_) {}
            }
            const isUuid = typeof justifId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(justifId);
            if (isUuid) {
                try {
                    await this.supabase.from('justificatifs_dossiers').delete().eq('id', justifId);
                } catch (_) {}
            }
        }
        this.state.justificatifs_dossiers = (this.state.justificatifs_dossiers || []).filter(j => j.id !== justifId);
        try {
            const existingAll = JSON.parse(localStorage.getItem('ccmvr_justificatifs_subventions') || '[]');
            const filtered = existingAll.filter(j => j.id !== justifId);
            localStorage.setItem('ccmvr_justificatifs_subventions', JSON.stringify(filtered));
        } catch (_) {}
    },


    // 8. Signature Numérique et Gestion des Conventions
    async signConvention(conventionId, signataireParty, auditTrail = null) {
        const conv = this.state.conventions.find(c => c.id === conventionId);
        if (!conv) return;

        const scanPres = conv.scan_signe_nom || localStorage.getItem(`ccmvr_scan_conv_${conv.id}`);
        const isPresSigned = Boolean(conv.date_signature_ccmvr || scanPres || conv.statut_signature === 'SIGNE_CCMVR' || (conv.statut_signature === 'VALIDE' && (conv.date_signature_ccmvr || scanPres)));
        const isAssoSigned = Boolean(conv.date_signature_asso || conv.audit_signature_asso || conv.statut_signature === 'SIGNE_ASSO' || (conv.statut_signature === 'VALIDE' && conv.date_signature_asso));

        let newStatus = conv.statut_signature;
        const patch = {};
        if (signataireParty === 'ASSO') {
            patch.date_signature_asso = new Date().toISOString();
            if (auditTrail) patch.audit_signature_asso = auditTrail;
            newStatus = isPresSigned ? 'VALIDE' : 'SIGNE_ASSO';
        } else {
            patch.date_signature_ccmvr = new Date().toISOString();
            if (auditTrail) patch.audit_signature_ccmvr = auditTrail;
            newStatus = isAssoSigned ? 'VALIDE' : 'SIGNE_CCMVR';
        }
        patch.statut_signature = newStatus;

        let updated = null;
        if (this.supabase) {
            let { data, error } = await this.supabase
                .from('conventions')
                .update(patch)
                .eq('id', conventionId)
                .select()
                .single();
            if (error) {
                console.warn('[Supabase] signConvention tentative étendue:', error);
                const minimalSignPatch = { statut_signature: patch.statut_signature };
                if (patch.date_signature_asso) minimalSignPatch.date_signature_asso = patch.date_signature_asso;
                if (patch.date_signature_ccmvr) minimalSignPatch.date_signature_ccmvr = patch.date_signature_ccmvr;
                const { data: fbData, error: fbErr } = await this.supabase
                    .from('conventions')
                    .update(minimalSignPatch)
                    .eq('id', conventionId)
                    .select()
                    .single();
                if (fbErr || !fbData) {
                    throw new Error(fbErr?.message || error.message || 'Échec de l\'enregistrement de la signature.');
                }
                updated = fbData;
            } else if (data) {
                updated = data;
            }
        }
        const idx = this.state.conventions.findIndex(c => c.id === conventionId);
        if (idx >= 0) {
            this.state.conventions[idx] = { ...this.state.conventions[idx], ...(updated || {}), ...patch };
            localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
            return this.state.conventions[idx];
        }
        return updated;
    },

    // Validation par le Pôle Métier de l'envoi de la convention à l'association (après Conseil et signature Présidente)
    async transmettreConventionAsso(conventionId) {
        const conv = this.state.conventions.find(c => c.id === conventionId);
        if (!conv) return null;

        const scanPres = conv.scan_signe_nom || localStorage.getItem(`ccmvr_scan_conv_${conv.id}`);
        const isPresSigned = Boolean(conv.statut_signature === 'SIGNE_CCMVR' || conv.statut_signature === 'VALIDE' || conv.date_signature_ccmvr || scanPres);

        // Si la présidente a déjà signé, le statut reste SIGNE_CCMVR (prêt pour signature asso) sinon TRANSMIS_ASSO
        const newStatus = isPresSigned ? 'SIGNE_CCMVR' : 'TRANSMIS_ASSO';
        const nowIso = new Date().toISOString();
        const patch = {
            statut_signature: newStatus,
            transmis_asso: true,
            date_transmission_asso: nowIso,
            transmis_par_agent: this.currentUser?.nom || this.currentUser?.email || 'Pôle Métier'
        };

        if (this.supabase) {
            const { error: trErr } = await this.supabase.from('conventions').update({ statut_signature: newStatus }).eq('id', conventionId);
            if (trErr) {
                throw new Error(trErr.message || 'Échec de la transmission de la convention.');
            }
        }

        const idx = this.state.conventions.findIndex(c => c.id === conventionId);
        const merged = { ...(this.state.conventions[idx] || conv), ...patch };
        if (idx >= 0) this.state.conventions[idx] = merged;

        const meta = this.getConventionCustomMeta(conv);
        await this.saveConventionCustomMeta(conv.id, conv.code_hex, {
            ...meta,
            transmis_asso: true,
            date_transmission_asso: nowIso
        });

        localStorage.setItem('ccmvr_custom_conventions', JSON.stringify(this.state.conventions));
        return merged;
    },

    // Gestion modulaire des Socles Juridiques Institutionnels par Type de Convention (Réservé Contrôle de Gestion)
    getSocleCommunArticles(typeCode = 'COM_OBJECTIFS') {
        const normType = this.normalizeConventionTypeCode(typeCode);
        if (this.state.socles_communs && Array.isArray(this.state.socles_communs[normType]) && this.state.socles_communs[normType].length > 0) {
            return JSON.parse(JSON.stringify(this.state.socles_communs[normType]));
        }
        const cfgSocles = window.CCMVR.CONFIG.SOCLES_COMMUNS_PAR_TYPE;
        if (cfgSocles && Array.isArray(cfgSocles[normType]) && cfgSocles[normType].length > 0) {
            return JSON.parse(JSON.stringify(cfgSocles[normType]));
        }
        if (normType === 'COM_OBJECTIFS' && Array.isArray(this.state.tronc_commun_articles) && this.state.tronc_commun_articles.length > 0) {
            return JSON.parse(JSON.stringify(this.state.tronc_commun_articles));
        }
        return [];
    },

    async saveSocleCommunArticles(typeCode, articlesArray) {
        const normType = this.normalizeConventionTypeCode(typeCode);
        if (!this.state.socles_communs) this.state.socles_communs = {};
        this.state.socles_communs[normType] = JSON.parse(JSON.stringify(articlesArray));
        localStorage.setItem('ccmvr_socles_communs', JSON.stringify(this.state.socles_communs));

        if (normType === 'COM_OBJECTIFS') {
            this.state.tronc_commun_articles = JSON.parse(JSON.stringify(articlesArray));
            localStorage.setItem('ccmvr_tronc_commun', JSON.stringify(articlesArray));
        }

        // Sauvegarde immédiate dans Supabase pour répercussion instantanée multi-postes
        if (this.supabase) {
            // 1. Essai table conventions_socles si existante
            try {
                await this.supabase.from('conventions_socles').upsert({
                    id: normType,
                    type_code: normType,
                    libelle: 'Socle Juridique ' + normType,
                    articles: articlesArray,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'id' });
            } catch (_) {}

            // 2. Persistance universelle dans criteres_metiers (_SYS_SOCLES_CONFIG)
            try {
                const cdgPole = (this.state.poles || []).find(p => p.code === 'CDG') || (this.state.poles || [])[0];
                const poleId = cdgPole?.id;
                if (!poleId) throw new Error('Aucun pôle disponible pour enregistrer _SYS_SOCLES_CONFIG.');
                const existingConfig = (this.state.criteres_metiers || []).find(c => c.code_variable === '_SYS_SOCLES_CONFIG');
                const payload = {
                    pole_id: poleId,
                    annee_millesime: 9999,
                    libelle: 'Configuration Socles Juridiques (CDG Sync)',
                    code_variable: '_SYS_SOCLES_CONFIG',
                    type_donnee: 'text',
                    est_obligatoire: true,
                    aide_saisie: JSON.stringify(this.state.socles_communs),
                    ordre_affichage: 9999
                };
                if (existingConfig && existingConfig.id) {
                    await this.supabase.from('criteres_metiers').update(payload).eq('id', existingConfig.id);
                    existingConfig.aide_saisie = payload.aide_saisie;
                } else {
                    const { data: newRow } = await this.supabase.from('criteres_metiers').insert(payload).select().single();
                    if (newRow) {
                        if (!this.state.criteres_metiers) this.state.criteres_metiers = [];
                        this.state.criteres_metiers.push(newRow);
                    }
                }
            } catch (errSync) {
                console.warn('[CCMVR] Erreur synchronisation Supabase socles :', errSync);
            }
        }
    },

    async resetSocleCommunArticles(typeCode) {
        const normType = this.normalizeConventionTypeCode(typeCode);
        const cfgSocles = window.CCMVR.CONFIG.SOCLES_COMMUNS_PAR_TYPE;
        let defaultArticles = [];
        if (cfgSocles && Array.isArray(cfgSocles[normType])) {
            defaultArticles = JSON.parse(JSON.stringify(cfgSocles[normType]));
        } else if (normType === 'COM_OBJECTIFS') {
            defaultArticles = JSON.parse(JSON.stringify(window.CCMVR.CONFIG.TRONC_COMMUN_ARTICLES || []));
        }
        await this.saveSocleCommunArticles(typeCode, defaultArticles);
        return defaultArticles;
    },

    async updateProfileRole(email, newRole, permissions = null, poleCode = undefined) {
        const cleanEmail = (email || '').trim().toLowerCase();
        if (!cleanEmail) throw new Error('Email requis');

        const patch = { role: newRole };
        if (permissions) patch.permissions = permissions;
        if (poleCode !== undefined) patch.pole_code = poleCode || null;

        if (this.supabase) {
            let { data, error } = await this.supabase
                .from('profiles')
                .update(patch)
                .ilike('email', cleanEmail)
                .select();
            if (error && /permissions/i.test(error.message || '')) {
                const fallbackPatch = { role: newRole };
                if (poleCode !== undefined) fallbackPatch.pole_code = poleCode || null;
                ({ data, error } = await this.supabase.from('profiles').update(fallbackPatch).ilike('email', cleanEmail).select());
            }
            if (error) {
                throw new Error(error.message || 'Échec de mise à jour du profil.');
            }
            if (!data || data.length === 0) {
                throw new Error(`Aucun profil trouvé dans la base Supabase pour ${cleanEmail}.`);
            }
        }

        if (this.state.profiles) {
            const p = this.state.profiles.find(x => (x.email || '').toLowerCase() === cleanEmail);
            if (p) {
                p.role = newRole;
                if (permissions) p.permissions = permissions;
                if (poleCode !== undefined) p.pole_code = poleCode || null;
            }
        }

        if (this.currentUser && this.currentUser.email && this.currentUser.email.toLowerCase() === cleanEmail) {
            this.currentUser.role = newRole;
            if (permissions) this.currentUser.permissions = permissions;
            if (poleCode !== undefined) this.currentUser.pole_code = poleCode || null;
        }

        return true;
    },


    getTroncCommunArticles() {
        return this.getSocleCommunArticles('COM_OBJECTIFS');
    },


    // Récupère le modèle d'Annexe (ou d'articles Hors Cadre) pour un Pôle et un Type de convention donné
    getPoleAnnexeTemplate(poleCode, convType = 'COM_OBJECTIFS') {
        const normType = this.normalizeConventionTypeCode(convType);
        const key = normType === 'COM_OBJECTIFS' ? poleCode : `${poleCode}__${normType}`;
        if (this.state.annexes_poles_modeles && this.state.annexes_poles_modeles[key]) {
            return JSON.parse(JSON.stringify(this.state.annexes_poles_modeles[key]));
        }
        if (normType === 'COM_OBJECTIFS') {
            const def = (window.CCMVR.CONFIG.ANNEXES_POLES_MODELES && window.CCMVR.CONFIG.ANNEXES_POLES_MODELES[poleCode])
                || window.CCMVR.CONFIG.ANNEXES_POLES_MODELES.SPORT;
            return JSON.parse(JSON.stringify(def));
        }
        const typeDef = (window.CCMVR.CONFIG.ANNEXES_PAR_TYPE_DEFAUT && window.CCMVR.CONFIG.ANNEXES_PAR_TYPE_DEFAUT[normType])
            || { intitule: `Annexe Métier (${poleCode})`, clauses: [] };
        return JSON.parse(JSON.stringify(typeDef));
    },

    savePoleAnnexeTemplate(poleCode, templateObj, convType = 'COM_OBJECTIFS') {
        if (!this.state.annexes_poles_modeles) this.state.annexes_poles_modeles = {};
        const normType = this.normalizeConventionTypeCode(convType);
        const key = normType === 'COM_OBJECTIFS' ? poleCode : `${poleCode}__${normType}`;
        this.state.annexes_poles_modeles[key] = templateObj;
        localStorage.setItem('ccmvr_annexes_poles', JSON.stringify(this.state.annexes_poles_modeles));
    },

    // 9. Calcul en temps réel des pastilles rouges d'actions requises par onglet
    getActionBadgesCount() {
        const annee = this.activeMillesime;
        const dossiers = this.getEnrichedDossiers(null, annee);
        const conventions = this.getEnrichedConventions();
        const prestations = this.getEnrichedPrestations(null, annee);
        const poleCode = this.currentUser?.pole_code;

        const horsCadreVisasPending = conventions.filter(c => c.visaCdgHorsCadrePending).length;
        const avenantsVisasPending = conventions.filter(c => c.visaCdgAvenantPending).length;
        const cdgVisasPending = dossiers.filter(d => this.isDossierSoumisCdg(d) && !['VISE_CDG', 'AVIS_POLE_FAVORABLE', 'VALIDE_COMMISSION', 'VOTE_CONSEIL', 'REJETE', 'REFUSE', 'ARCHIVE'].includes(d.statut_workflow)).length + horsCadreVisasPending + avenantsVisasPending;
        const convAlerts = conventions.filter(c => c.progress.daysLeft <= 90 || c.statut_signature !== 'VALIDE' || c.visaCdgHorsCadrePending).length;

        const poleDossiersPending = dossiers.filter(d => d.pole?.code === poleCode && (
            (!this.isDossierSoumisCdg(d) && ['DEPOSE', 'EN_INSTRUCTION', 'INCOMPLET', 'RETOUR_INCOMPLET_SOUMIS'].includes(d.statut_workflow)) ||
            (this.isDossierSoumisCdg(d) && d.statut_workflow === 'VISE_CDG') ||
            d.statut_workflow === 'RETOUR_CDG_POLE'
        )).length;
        const poleCommissionPending = dossiers.filter(d => d.pole?.code === poleCode && d.statut_workflow === 'AVIS_POLE_FAVORABLE').length;

        const minibusPending = prestations.filter(p => p.type_code === 'MINIBUS_KM' && p.statut !== 'VALIDE').length;
        const assoConvPending = conventions.filter(c => c.structure_id === this.activeStructureId && c.statut_signature !== 'VALIDE' && c.statut_signature !== 'SIGNE_ASSO').length;
        const assoAccessPending = (this.state.profiles || []).filter(p => p.role === 'association' && p.structure_id === this.activeStructureId && p.access_status === 'en_attente').length;
        const techPrevisionnels = (this.state.interventions_techniques || []).filter(it => Number(it.annee) === Number(annee) && it.statut === 'PREVISIONNEL').length;

        return {
            cdg_dashboard: cdgVisasPending,
            cdg_registre: convAlerts,
            pole_instruction: poleDossiersPending,
            pole_commission: poleCommissionPending,
            nat_calendrier: minibusPending,
            asso_conventions: assoConvPending,
            asso_parametres: assoAccessPending,
            tech_agenda: techPrevisionnels
        };
    },

};
