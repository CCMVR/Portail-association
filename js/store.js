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
        conventions_custom_meta: {},
        avances_campagnes_config: [],
        demandes_avances: []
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
        this.state.avances_campagnes_config = [];
        this.state.demandes_avances = [];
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
                    const sportFrame = document.getElementById('sport-module-iframe');
                    const moduleFrames = [enfFrame, sportFrame].filter(f => f && f.contentWindow);
                    if (session?.access_token) {
                        this._syncDesktopBridgeAuth();
                        if (event === 'TOKEN_REFRESHED' && window.location.origin !== 'null') {
                            moduleFrames.forEach((frm) => {
                                try {
                                    frm.contentWindow.postMessage({
                                        type: 'CCMVR_TOKEN_REFRESHED',
                                        access_token: session.access_token
                                    }, window.location.origin);
                                } catch (_) {}
                            });
                        }
                    } else if (event === 'SIGNED_OUT') {
                        this._clearDesktopBridgeAuth();
                        if (window.location.origin !== 'null') {
                            moduleFrames.forEach((frm) => {
                                try {
                                    frm.contentWindow.postMessage({ type: 'CCMVR_SIGNED_OUT' }, window.location.origin);
                                } catch (_) {}
                            });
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
        // Synchronisation des campagnes et demandes d'avance (25 % N-1)
        try {
            const [resAvCfg, resAvDem] = await Promise.all([
                this.supabase.from('avances_campagnes_config').select('*').order('annee', { ascending: false }),
                this.supabase.from('demandes_avances').select('*').order('date_demande', { ascending: false })
            ]);
            if (resAvCfg && !resAvCfg.error && Array.isArray(resAvCfg.data)) {
                this.state.avances_campagnes_config = resAvCfg.data;
            }
            if (resAvDem && !resAvDem.error && Array.isArray(resAvDem.data)) {
                this.state.demandes_avances = resAvDem.data;
            }
        } catch (_) {}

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
        const avancesPending = (this.state.demandes_avances || []).filter(a => Number(a.annee) === Number(annee) && a.statut === 'DEMANDEE').length;

        return {
            cdg_dashboard: cdgVisasPending,
            cdg_avances: avancesPending,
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
