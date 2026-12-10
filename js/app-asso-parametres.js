// ==============================================================================
// MODULE CCMVR: ASSO PARAMÈTRES & ACCÈS MULTI-COMPTES (PAR SIREN)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.AssoParametres = {
    _assoAccessState: null,

    _permLabels() {
        return [
            { key: 'edit_profil', label: 'Modifier fiche identité, IBAN & signataires' },
            { key: 'edit_dossiers', label: 'Saisir & modifier les dossiers / brouillons' },
            { key: 'submit_dossiers', label: 'Valider & transmettre définitivement' },
            { key: 'sign_and_minibus', label: 'Signer conventions (OTP) & réserver minibus' }
        ];
    },

    async renderAssoParametres(container) {
        const store = window.CCMVR.Store;
        const esc = window.CCMVR.escapeHtml;
        const s = store.state.structures.find(x => x.id === store.activeStructureId)
            || store.state.structures[0]
            || null;

        if (!s || !s.id) {
            container.innerHTML = `<div class="card-minimal p-8 text-center text-xs text-slate-500">Aucune association sélectionnée.</div>`;
            return;
        }

        const isAdmin = Boolean(store.isSuperAdmin);
        const isPrincipal = store.isAssoPrincipal();
        const siren = String(s.siret || '').replace(/\D/g, '').slice(0, 9);

        if (!isPrincipal && !isAdmin) {
            const myPerms = store.currentProfile?.asso_permissions || store.currentUser?.asso_permissions || {};
            const permItems = this._permLabels().map(p => {
                const ok = myPerms[p.key] !== false;
                return `
                    <div class="flex items-center justify-between p-3 rounded-xl border ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-600'}">
                        <span class="font-bold text-xs">${esc(p.label)}</span>
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${ok ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'}">
                            ${ok ? '✓ Autorisé' : '🔒 Restreint'}
                        </span>
                    </div>
                `;
            }).join('');

            container.innerHTML = `
                <div class="space-y-6">
                    <div class="p-6 rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-xl">
                        <span class="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 text-[10px] font-black uppercase tracking-widest">
                            Compte Secondaire • SIREN ${esc(siren)}
                        </span>
                        <h1 class="text-2xl font-black mt-2">${esc(s.nom_officiel)}</h1>
                        <p class="text-xs text-slate-300 mt-1">
                            Connecté avec <strong class="font-mono-code text-white">${esc(store.currentUser?.email || '')}</strong> (Compte Secondaire).
                        </p>
                    </div>
                    <div class="card-minimal p-6 space-y-4">
                        <div>
                            <h2 class="text-sm font-black text-slate-900">Vos autorisations sur cet espace associatif</h2>
                            <p class="text-xs text-slate-500 mt-0.5">Seul le <strong>Compte Principal</strong> de votre association (ou l'administrateur CCMVR) peut modifier ces habilitations ou valider de nouveaux comptes.</p>
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${permItems}</div>
                    </div>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        container.innerHTML = `
            <div class="card-minimal p-8 text-center text-xs text-slate-500">
                Chargement des comptes et pré-autorisations pour ${esc(s.nom_officiel)}...
            </div>
        `;

        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'list',
                structure_id: s.id
            });
            if (!res || !res.success) {
                throw new Error(res?.error || 'Impossible de charger la liste des comptes.');
            }
            this._assoAccessState = {
                structureId: s.id,
                accounts: res.accounts || [],
                preauthorizations: res.preauthorizations || []
            };
            if (Array.isArray(store.state.profiles)) {
                const others = store.state.profiles.filter(p => !(p.role === 'association' && p.structure_id === s.id));
                store.state.profiles = [
                    ...others,
                    ...(res.accounts || []).map(a => ({ ...a, role: 'association', structure_id: s.id }))
                ];
                this.renderNavigation?.();
            }
        } catch (err) {
            container.innerHTML = `
                <div class="card-minimal p-6 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                    ⚠️ ${esc(err.message || 'Erreur lors du chargement des accès.')}
                </div>
            `;
            return;
        }

        this._paintAssoParametres(container, s, isAdmin);
    },

    _paintAssoParametres(container, s, isAdmin) {
        const store = window.CCMVR.Store;
        const esc = window.CCMVR.escapeHtml;
        const data = this._assoAccessState || { accounts: [], preauthorizations: [] };
        const accounts = data.accounts || [];
        const preauths = data.preauthorizations || [];
        const pendingAccounts = accounts.filter(a => a.access_status === 'en_attente');
        const managedAccounts = accounts.filter(a => a.access_status !== 'en_attente');
        const siren = String(s.siret || '').replace(/\D/g, '').slice(0, 9);
        const permDefs = this._permLabels();

        const renderPermCheckboxes = (prefix, permsObj = {}, disabled = false) => {
            return permDefs.map(p => {
                const checked = permsObj?.[p.key] !== false;
                return `
                    <label class="flex items-center gap-1.5 text-[11px] text-slate-700 bg-slate-50 px-2 py-1 rounded border border-slate-200 ${disabled ? 'opacity-60' : 'cursor-pointer hover:bg-slate-100'}">
                        <input type="checkbox" class="rounded text-indigo-600 ${prefix}-perm" data-perm="${p.key}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}/>
                        <span>${esc(p.label)}</span>
                    </label>
                `;
            }).join('');
        };

        const pendingHtml = pendingAccounts.length === 0 ? '' : `
            <div class="card-minimal border-2 border-amber-300 bg-amber-50/40 overflow-hidden">
                <div class="px-5 py-3.5 border-b border-amber-200 bg-amber-100/70 flex items-center justify-between">
                    <div class="flex items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-full bg-amber-600 animate-ping"></span>
                        <h2 class="text-xs font-black uppercase tracking-wider text-amber-950">
                            Demandes d'accès en attente de votre validation (${pendingAccounts.length})
                        </h2>
                    </div>
                    <span class="text-[11px] font-semibold text-amber-900">Choisissez les droits avant d'accepter</span>
                </div>
                <div class="divide-y divide-amber-200/70">
                    ${pendingAccounts.map(acc => `
                        <div class="p-4 space-y-3 bg-white/80" id="pending-acc-${esc(acc.id)}">
                            <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                <div>
                                    <div class="text-xs font-black text-slate-900">${esc(acc.nom_complet || 'Demandeur')}</div>
                                    <div class="text-[11px] font-mono-code text-blue-700">${esc(acc.email)}</div>
                                    <div class="text-[10px] text-slate-500">Demandé le ${acc.requested_at ? new Date(acc.requested_at).toLocaleString('fr-FR') : '—'}</div>
                                </div>
                                <div class="flex items-center gap-2">
                                    <button type="button" onclick="CCMVR.App.handleApprovePendingAssoAccount('${esc(s.id)}', '${esc(acc.id)}')" class="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold shadow-xs transition">
                                        ✓ Accepter l'accès
                                    </button>
                                    <button type="button" onclick="CCMVR.App.handleRejectPendingAssoAccount('${esc(s.id)}', '${esc(acc.id)}')" class="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-xl text-xs font-bold transition">
                                        ✕ Refuser
                                    </button>
                                </div>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                ${renderPermCheckboxes(`pending-${acc.id}`, acc.asso_permissions || {})}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;

        const hasActiveSuccessor = managedAccounts.some(a => (a.access_status || 'actif') === 'actif' && a.account_tier !== 'principal');
        const accountsRowsHtml = managedAccounts.length === 0
            ? `<tr><td colspan="3" class="py-8 text-center text-xs text-slate-400">Aucun compte actif rattaché pour le moment.</td></tr>`
            : managedAccounts.map(acc => {
                const isPrin = acc.account_tier === 'principal';
                const status = acc.access_status || 'actif';
                const isSelf = String(acc.email || '').toLowerCase() === String(store.currentProfile?.email || store.loggedInEmail || '').toLowerCase();
                const blockSelfDeactivate = isSelf && isPrin && !hasActiveSuccessor && !isAdmin;
                const statusBadge = status === 'actif'
                    ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">✓ Actif</span>`
                    : status === 'suspendu'
                        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">⏸ Suspendu</span>`
                        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200">⛔ Révoqué</span>`;

                const tierBadge = isPrin
                    ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-900 border border-indigo-300">👑 Principal</span>`
                    : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">👤 Secondaire</span>`;

                return `
                    <tr class="border-b border-slate-100 align-top hover:bg-slate-50/70 transition" id="managed-acc-${esc(acc.id)}">
                        <td class="py-3.5 px-4">
                            <div class="font-bold text-xs text-slate-900">${esc(acc.nom_complet || acc.email)} ${isSelf ? '<span class="ml-1 px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 text-[9px] font-extrabold">Vous</span>' : ''}</div>
                            <div class="text-[11px] font-mono-code text-blue-700">${esc(acc.email)}</div>
                            <div class="mt-1 flex flex-wrap items-center gap-1.5">${tierBadge} ${statusBadge}</div>
                        </td>
                        <td class="py-3.5 px-4">
                            ${isPrin ? `
                                <span class="text-[11px] text-indigo-800 font-semibold">Tous droits complets + gestion des accès</span>
                            ` : `
                                <div class="grid grid-cols-1 gap-1">
                                    ${renderPermCheckboxes(`acc-${acc.id}`, acc.asso_permissions || {}, status !== 'actif')}
                                </div>
                                ${status === 'actif' ? `
                                    <button type="button" onclick="CCMVR.App.handleSaveAssoAccountPerms('${esc(s.id)}', '${esc(acc.id)}')" class="mt-1.5 px-2.5 py-1 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-[10px] font-bold">
                                        Enregistrer les droits
                                    </button>
                                ` : ''}
                            `}
                        </td>
                        <td class="py-3.5 px-4 text-right whitespace-nowrap space-y-1.5">
                            <div class="flex flex-wrap justify-end gap-1.5">
                                ${!isPrin && status === 'actif' ? `
                                    <button type="button" onclick="CCMVR.App.handlePromoteToPrincipal('${esc(s.id)}', '${esc(acc.id)}', null)" class="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-[11px] font-extrabold">
                                        👑 Passer en Principal
                                    </button>
                                ` : ''}
                                ${status === 'actif' ? `
                                    <button type="button" ${blockSelfDeactivate ? 'disabled title="Impossible de vous désactiver tant qu\'aucun autre compte secondaire actif n\'existe pour prendre le relais."' : ''} onclick="CCMVR.App.handleSetAssoAccountStatus('${esc(s.id)}', '${esc(acc.id)}', 'suspendu', ${isPrin})" class="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold">
                                        ⏸ Suspendre
                                    </button>
                                    <button type="button" ${blockSelfDeactivate ? 'disabled title="Impossible de révoquer l\'unique compte principal actif sans successeur."' : ''} onclick="CCMVR.App.handleSetAssoAccountStatus('${esc(s.id)}', '${esc(acc.id)}', 'revoque', ${isPrin})" class="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold">
                                        ⛔ Révoquer
                                    </button>
                                ` : `
                                    <button type="button" onclick="CCMVR.App.handleSetAssoAccountStatus('${esc(s.id)}', '${esc(acc.id)}', 'actif', false)" class="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-extrabold">
                                        ↻ Réactiver
                                    </button>
                                `}
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

        const preauthRowsHtml = preauths.length === 0
            ? `<tr><td colspan="3" class="py-6 text-center text-xs text-slate-400">Aucune invitation / pré-autorisation en attente d'inscription.</td></tr>`
            : preauths.map(pa => {
                const isFuturPrin = pa.target_tier === 'principal';
                return `
                    <tr class="border-b border-slate-100 align-top">
                        <td class="py-3 px-4">
                            <div class="text-xs font-bold text-slate-900">${esc(pa.nom_complet || 'Utilisateur invité')} <span class="text-[10px] text-slate-500 font-normal">(${esc(pa.fonction || 'Membre')})</span></div>
                            <div class="text-[11px] font-mono-code text-blue-700">${esc(pa.email)}</div>
                            <div class="mt-1">
                                ${isFuturPrin
                                    ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-900 border border-indigo-300">👑 Futur Compte Principal</span>`
                                    : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">👤 Futur Compte Secondaire</span>`}
                            </div>
                        </td>
                        <td class="py-3 px-4 text-[11px] text-slate-600">
                            ${isFuturPrin ? 'Droits complets dès création de son compte avec ce SIREN + e-mail.' : permDefs.filter(p => pa.asso_permissions?.[p.key] !== false).map(p => `✓ ${esc(p.label)}`).join('<br>')}
                        </td>
                        <td class="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                            ${!isFuturPrin ? `
                                <button type="button" onclick="CCMVR.App.handlePromoteToPrincipal('${esc(s.id)}', null, '${esc(pa.id)}')" class="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-extrabold shadow-2xs">
                                    👑 Passer en futur Principal
                                </button>
                            ` : ''}
                            <button type="button" onclick="CCMVR.App.handleCancelPreauth('${esc(s.id)}', '${esc(pa.id)}')" class="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold">
                                Annuler
                            </button>
                        </td>
                    </tr>
                `;
            }).join('');

        container.innerHTML = `
            <div class="space-y-6">
                ${isAdmin && store.currentUser?.role === 'association' ? `
                    <div class="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div class="font-bold text-amber-950">
                            🛡️ Vous consultez et administrez cet espace associatif en mode <strong>Administrateur CCMVR</strong>.
                        </div>
                        <button type="button" onclick="CCMVR.App.returnToCdgFromAdminAssoAccess()" class="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-extrabold transition shadow-xs">
                            ← Retour au Contrôle de Gestion
                        </button>
                    </div>
                ` : ''}
                <div class="p-6 rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 text-[10px] font-black uppercase tracking-widest">
                                ${isAdmin ? '🛡️ Pilotage Admin CCMVR' : '👑 Gestion Compte Principal'} • SIREN ${esc(siren)}
                            </span>
                        </div>
                        <h1 class="text-2xl font-black text-white mt-2">Paramètres &amp; Accès — ${esc(s.nom_officiel)}</h1>
                        <p class="text-xs text-slate-300 mt-1 max-w-2xl">
                            Gérez les accès rattachés à votre SIREN, validez les demandes de comptes secondaires avec leurs restrictions, pré-autorisez de nouveaux membres ou transférez le rôle de Compte Principal. Les données de l'association restent toujours conservées même si un compte est révoqué.
                        </p>
                    </div>
                </div>

                ${pendingHtml}

                <!-- Comptes rattachés -->
                <div class="card-minimal overflow-hidden">
                    <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                        <h2 class="text-xs font-black uppercase tracking-wider text-slate-900">Comptes utilisateurs rattachés au SIREN ${esc(siren)} (${managedAccounts.length})</h2>
                        <span class="text-[11px] text-slate-500">Aucun compte n'est détruit en base : la révocation bloque uniquement l'accès.</span>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[10px] font-extrabold text-slate-500 uppercase bg-slate-50/70">
                                    <th class="py-2.5 px-4">Compte &amp; Statut</th>
                                    <th class="py-2.5 px-4">Habilitations &amp; Restrictions</th>
                                    <th class="py-2.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>${accountsRowsHtml}</tbody>
                        </table>
                    </div>
                </div>

                <!-- Pré-autoriser / Inviter un nouveau compte -->
                <div class="card-minimal p-6 space-y-4">
                    <div>
                        <h2 class="text-sm font-black text-slate-900">Pré-autoriser / Créer un nouvel accès pour cette association</h2>
                        <p class="text-xs text-slate-500 mt-0.5">
                            L'adresse e-mail pré-autorisée pourra créer son compte librement sur le portail avec le SIREN <code>${esc(siren)}</code> (validation OTP) et obtiendra immédiatement les droits ci-dessous.
                            ${isAdmin ? '<strong class="text-indigo-700"> En cas de démission d\'un président, pré-autorisez son remplaçant puis passez-le en futur Compte Principal.</strong>' : ''}
                        </p>
                    </div>

                    <form onsubmit="CCMVR.App.handleCreatePreauthorization(event, '${esc(s.id)}')" class="space-y-4 text-xs" id="preauth-form">
                        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                            <div class="sm:col-span-2">
                                <label class="block font-bold text-slate-700 mb-1">Adresse e-mail à pré-autoriser *</label>
                                <input type="email" id="preauth-email" required placeholder="directeur@association.fr" class="input-clean font-semibold"/>
                            </div>
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Nom &amp; Prénom</label>
                                <input type="text" id="preauth-nom" placeholder="Ex : Jean MARTIN" class="input-clean"/>
                            </div>
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Fonction</label>
                                <input type="text" id="preauth-fonction" value="Membre habilité(e)" class="input-clean"/>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                            <div class="sm:col-span-2 flex flex-wrap items-center gap-4">
                                <span class="font-bold text-slate-800">Rôle attribué à l'inscription :</span>
                                <label class="flex items-center gap-1.5 font-semibold cursor-pointer">
                                    <input type="radio" name="preauth-tier" value="secondaire" checked onchange="document.getElementById('preauth-perms-box').classList.remove('hidden')"/>
                                    <span>👤 Compte Secondaire (avec restrictions configurables)</span>
                                </label>
                                <label class="flex items-center gap-1.5 font-semibold text-indigo-800 cursor-pointer">
                                    <input type="radio" name="preauth-tier" value="principal" onchange="document.getElementById('preauth-perms-box').classList.add('hidden')"/>
                                    <span>👑 Futur Compte Principal (prendra le relais dès activation de son compte)</span>
                                </label>
                            </div>
                            <div id="preauth-perms-box" class="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-200">
                                ${renderPermCheckboxes('preauth-new', {})}
                            </div>
                        </div>

                        <div class="flex justify-end">
                            <button type="submit" class="px-5 py-2.5 btn-accent text-xs font-extrabold rounded-xl shadow-md">
                                + Pré-autoriser et envoyer l'invitation par e-mail
                            </button>
                        </div>
                    </form>

                    <div class="border-t border-slate-200 pt-4 overflow-x-auto">
                        <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-2">Invitations pré-autorisées en attente d'inscription (${preauths.length})</h3>
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[10px] font-extrabold text-slate-500 uppercase bg-slate-50/70">
                                    <th class="py-2 px-4">Personne invitée</th>
                                    <th class="py-2 px-4">Droits prévus</th>
                                    <th class="py-2 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>${preauthRowsHtml}</tbody>
                        </table>
                    </div>
                </div>

                <!-- Sécurité du compte connecté : changement de mot de passe -->
                ${!isAdmin ? `
                <div class="card-minimal p-6 space-y-4">
                    <div>
                        <h2 class="text-sm font-black text-slate-900">Sécurité de mon compte personnel (${esc(store.loggedInEmail || store.currentUser?.email || '')})</h2>
                        <p class="text-xs text-slate-500 mt-0.5">Modifiez votre mot de passe d'accès au portail (8 caractères minimum recommandés).</p>
                    </div>
                    <form onsubmit="CCMVR.App.handleUpdateOwnAssoPassword(event)" class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs">
                        <div>
                            <label for="own-new-pwd" class="block font-bold text-slate-700 mb-1">Nouveau mot de passe *</label>
                            <input type="password" id="own-new-pwd" minlength="8" required placeholder="8 caractères minimum" class="input-clean"/>
                        </div>
                        <div>
                            <label for="own-new-pwd-confirm" class="block font-bold text-slate-700 mb-1">Confirmer le mot de passe *</label>
                            <input type="password" id="own-new-pwd-confirm" minlength="8" required placeholder="Répéter le mot de passe" class="input-clean"/>
                        </div>
                        <div>
                            <button type="submit" class="w-full px-4 py-2.5 btn-primary text-xs font-extrabold rounded-xl">
                                🔐 Mettre à jour mon mot de passe
                            </button>
                        </div>
                    </form>
                </div>
                ` : ''}
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    async handleUpdateOwnAssoPassword(e) {
        e.preventDefault();
        const pwd1 = document.getElementById('own-new-pwd')?.value || '';
        const pwd2 = document.getElementById('own-new-pwd-confirm')?.value || '';
        if (pwd1.length < 8) {
            this.toast('Le mot de passe doit contenir au moins 8 caractères.', 'warning');
            return;
        }
        if (pwd1 !== pwd2) {
            this.toast('Les deux mots de passe ne correspondent pas.', 'error');
            return;
        }
        this.showLoader(true);
        try {
            await window.CCMVR.Store.updateLoggedUserPassword(pwd1);
            if (document.getElementById('own-new-pwd')) document.getElementById('own-new-pwd').value = '';
            if (document.getElementById('own-new-pwd-confirm')) document.getElementById('own-new-pwd-confirm').value = '';
            this.toast('✓ Votre mot de passe a été mis à jour avec succès.', 'success');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    _readPermsFromPrefix(prefix) {
        const perms = {};
        this._permLabels().forEach(p => {
            const el = document.querySelector(`.${prefix}-perm[data-perm="${p.key}"]`);
            perms[p.key] = el ? Boolean(el.checked) : true;
        });
        return perms;
    },

    async handleApprovePendingAssoAccount(structId, profileId) {
        const perms = this._readPermsFromPrefix(`pending-${profileId}`);
        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'approve_pending',
                structure_id: structId,
                target_profile_id: profileId,
                asso_permissions: perms
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur lors de la validation.');
            this.toast('✓ Compte secondaire validé et notifié par e-mail !', 'success');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    async handleRejectPendingAssoAccount(structId, profileId) {
        if (!window.confirm('Refuser cette demande d\'accès ? Le demandeur sera informé par e-mail.')) return;
        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'reject_pending',
                structure_id: structId,
                target_profile_id: profileId
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur lors du refus.');
            this.toast('Demande d\'accès refusée.', 'info');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    async handleSaveAssoAccountPerms(structId, profileId) {
        const perms = this._readPermsFromPrefix(`acc-${profileId}`);
        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'update_permissions',
                structure_id: structId,
                target_profile_id: profileId,
                asso_permissions: perms
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur mise à jour droits.');
            this.toast('✓ Permissions du compte secondaire mises à jour.', 'success');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    async handleSetAssoAccountStatus(structId, profileId, nextStatus, isPrincipalTarget = false) {
        const verb = nextStatus === 'actif' ? 'réactiver' : (nextStatus === 'suspendu' ? 'suspendre' : 'révoquer');
        const extra = isPrincipalTarget && nextStatus !== 'actif'
            ? '\n\nS\'il existe un compte secondaire actif, il sera automatiquement promu Compte Principal. Les données de l\'association restent conservées.'
            : '\n\nToutes les données de l\'association restent conservées.';
        if (!window.confirm(`Confirmer l'action : ${verb} ce compte ?${extra}`)) return;

        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'set_status',
                structure_id: structId,
                target_profile_id: profileId,
                next_status: nextStatus
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur changement de statut.');
            await window.CCMVR.Store.refreshCurrentProfile();
            this.toast(`Statut du compte mis à jour (${nextStatus}).`, 'info');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    async handlePromoteToPrincipal(structId, targetProfileId = null, targetPreauthId = null) {
        if (!window.confirm('Transférer le rôle de Compte Principal à cette personne ?\n\nL\'actuel Compte Principal passera automatiquement en Compte Secondaire. L\'adresse e-mail de contact de la fiche structure ne sera pas modifiée.')) {
            return;
        }
        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'promote_to_principal',
                structure_id: structId,
                target_profile_id: targetProfileId,
                target_preauth_id: targetPreauthId
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur promotion en Compte Principal.');
            await window.CCMVR.Store.refreshCurrentProfile();
            this.renderHeader?.();
            this.renderNavigation?.();
            this.toast('✓ Compte Principal transféré avec succès !', 'success');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    async handleCreatePreauthorization(e, structId) {
        e.preventDefault();
        const email = (document.getElementById('preauth-email')?.value || '').trim().toLowerCase();
        const nom_complet = (document.getElementById('preauth-nom')?.value || '').trim();
        const fonction = (document.getElementById('preauth-fonction')?.value || '').trim() || 'Membre habilité(e)';
        const target_tier = document.querySelector('input[name="preauth-tier"]:checked')?.value || 'secondaire';
        const asso_permissions = target_tier === 'principal'
            ? { edit_profil: true, edit_dossiers: true, submit_dossiers: true, sign_and_minibus: true }
            : this._readPermsFromPrefix('preauth-new');

        if (!email || !email.includes('@')) {
            this.toast('Adresse e-mail invalide.', 'warning');
            return;
        }
        if (target_tier === 'principal' && !window.confirm(`Désigner ${email} comme futur Compte Principal ? Vous resterez Compte Principal jusqu'à ce qu'il active son compte.`)) {
            return;
        }

        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'preauthorize',
                structure_id: structId,
                email,
                nom_complet,
                fonction,
                target_tier,
                asso_permissions
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur pré-autorisation.');
            this.toast(`✓ Invitation pré-autorisée envoyée à ${email} !`, 'success');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    },

    async handleCancelPreauth(structId, preauthId) {
        if (!window.confirm('Annuler cette pré-autorisation en attente ?')) return;
        this.showLoader(true);
        try {
            const res = await window.CCMVR.NotificationService.manageAssoAccount({
                sub_action: 'cancel_preauthorization',
                structure_id: structId,
                target_preauth_id: preauthId
            });
            if (!res?.success) throw new Error(res?.error || 'Erreur annulation.');
            this.toast('Pré-autorisation annulée.', 'info');
            await this.renderAssoParametres(document.getElementById('app-main'));
        } catch (err) {
            this.toast(err.message, 'error');
        } finally {
            this.showLoader(false);
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.CCMVR.Modules.AssoParametres;
}
