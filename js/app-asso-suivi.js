// ==============================================================================
// MODULE CCMVR: ASSO SUIVI (MINIBUS, CONVENTIONS & COMPLÉMENTS)
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================

window.CCMVR = window.CCMVR || {};
window.CCMVR.Modules = window.CCMVR.Modules || {};

window.CCMVR.Modules.AssoSuivi = {
    startMinibusOrNatureDemand(cat = 'MINIBUS') {
        this._demandeHubSelected = true;
        this.switchTab('asso_demande', { preserveDraft: true });
        setTimeout(() => {
            this.selectNatureDemande('NATURE');
            const mb = document.getElementById('nat-cat-minibus');
            if (mb) mb.checked = (cat === 'MINIBUS');
            const loc = document.getElementById('nat-cat-locaux');
            if (loc) loc.checked = (cat === 'LOCAUX');
            const mat = document.getElementById('nat-cat-materiel');
            if (mat) mat.checked = (cat === 'MATERIEL');
            const pers = document.getElementById('nat-cat-personnel');
            if (pers) pers.checked = (cat === 'PERSONNEL');

            const det = document.getElementById('dem-nature-details');
            if (det && !det.value) {
                det.value = "Demande de mise à disposition d'un minibus intercommunal 9 places pour les déplacements des adhérents et tournois de la saison.";
            }
            const intitule = document.getElementById('dem-intitule');
            if (intitule && !intitule.value) {
                intitule.value = `Convention de mise à disposition Minibus & Concours en nature — Exercice ${window.CCMVR.Store.activeMillesime}`;
            }
            const poleSelect = document.getElementById('dem-pole');
            if (poleSelect && !poleSelect.value) {
                const opt = Array.from(poleSelect.options).find(o => (o.getAttribute('data-code') === 'SPORT' || o.text.includes('Sport')));
                if (opt) {
                    poleSelect.value = opt.value;
                    this.onPoleSelectionChange();
                }
            }
            this.applyFormVisualFeedback();
            window.scrollTo({ top: 0, behavior: 'smooth' });
            this.toast("Formulaire configuré : complétez votre demande pour établir la convention Minibus.", "info");
        }, 80);
    },

    // Réservation Minibus & Suivi des Aides en Nature côté Association (Conditionné à une Convention signée)
    renderAssoMinibusAndNature(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const annee = store.activeMillesime;
        let s = store.state.structures.find(x => x.id === store.activeStructureId)
            || (store.currentUser?.siret_attache ? store.state.structures.find(x => x.siret === store.currentUser.siret_attache) : null)
            || (store.loggedInEmail ? store.state.structures.find(x => (x.email_contact || '').toLowerCase() === store.loggedInEmail.toLowerCase()) : null)
            || (store.currentUser?.email ? store.state.structures.find(x => (x.email_contact || '').toLowerCase() === store.currentUser.email.toLowerCase()) : null)
            || (store.isSuperAdmin ? store.state.structures[0] : null)
            || store.state.structures[0]
            || {};

        if (s.id && !store.activeStructureId) {
            store.activeStructureId = s.id;
        }

        const conventions = store.getEnrichedConventions().filter(c => c.structure_id === s.id);
        const dossiers = store.getEnrichedDossiers().filter(d => d.structure_id === s.id);
        const prestations = store.getEnrichedPrestations(s.id, annee);
        const totalNature = prestations.reduce((acc, p) => acc + p.montant_total_valorise, 0);
        const minibusType = store.state.types_prestations_nature.find(t => t.code === 'MINIBUS_KM') || store.state.types_prestations_nature[0];

        const esc = window.CCMVR.escapeHtml || ((x) => String(x ?? ''));
        const signedMinibusConv = conventions.find(c => {
            const cats = c.customMeta?.nature_categories || c.dossier?.nature_categories || c.dossier?.categories_nature || [];
            const isMb = (c.normType === 'CONV_MINIBUS') ||
                (c.type_convention || '').toUpperCase().includes('MINIBUS') ||
                (c.intitule || '').toUpperCase().includes('MINIBUS') ||
                cats.includes('MINIBUS');
            const isSigned = (c.statut_signature === 'VALIDE') ||
                (c.isSignePresidente && c.isSigneAsso);
            return isMb && isSigned;
        });

        // 2. Détection d'une convention MINIBUS en cours de signature
        const pendingMinibusConv = conventions.find(c => {
            const cats = c.customMeta?.nature_categories || c.dossier?.nature_categories || c.dossier?.categories_nature || [];
            const isMb = (c.normType === 'CONV_MINIBUS') ||
                (c.type_convention || '').toUpperCase().includes('MINIBUS') ||
                (c.intitule || '').toUpperCase().includes('MINIBUS') ||
                cats.includes('MINIBUS');
            const isSigned = (c.statut_signature === 'VALIDE') ||
                (c.isSignePresidente && c.isSigneAsso);
            return isMb && !isSigned;
        });

        // 3. Détection d'un dossier de subvention en nature demandant le minibus en cours d'instruction
        const pendingNatureDossier = dossiers.find(d => {
            const isNature = (d.nature_demande === 'NATURE' || d.nature_demande === 'MIXTE');
            const cats = d.nature_categories || d.categories_nature || [];
            const hasMb = cats.includes('MINIBUS') || (d.nature_details || '').toUpperCase().includes('MINIBUS') || isNature;
            return hasMb && !['REFUSE', 'REJETE', 'ARCHIVE'].includes(d.statut_workflow);
        });

        // Construction du bloc de gauche : Débloqué OU Verrouillé selon statut conventionnel
        let leftPanelHtml = '';

        if (signedMinibusConv) {
            // ACCÈS DÉBLOQUÉ : Convention Minibus signée et valide
            leftPanelHtml = `
                <div class="card-minimal p-5 space-y-4 border-2 border-emerald-300 bg-white shadow-sm">
                    <div class="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-start gap-2.5">
                        <div class="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0 text-xs">
                            ✓
                        </div>
                        <div class="text-xs">
                            <div class="font-extrabold text-emerald-950">Convention Minibus Active (#${signedMinibusConv.code_hex})</div>
                            <div class="text-emerald-800 text-[11px] mt-0.5">
                                Signée des 2 parties • Valide du ${fin.formatDate(signedMinibusConv.date_debut)} au ${fin.formatDate(signedMinibusConv.date_fin)}.
                            </div>
                        </div>
                    </div>

                    <div class="flex items-center justify-between border-b border-slate-100 pb-2">
                        <h2 class="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                            <i data-lucide="calendar-plus" class="w-4 h-4 text-emerald-600"></i>
                            Réserver un Créneau Minibus
                        </h2>
                        <span class="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-100 text-emerald-800">
                            Autorisé
                        </span>
                    </div>

                    <form onsubmit="CCMVR.App.handleAssoReserveMinibus(event, '${s.id}', '${minibusType ? minibusType.id : ''}')" novalidate class="space-y-3 text-xs">
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label class="block font-semibold text-slate-700 mb-1">Date de départ *</label>
                                <input type="date" id="asso-mb-deb" required value="" placeholder="AAAA-MM-JJ" class="input-clean bg-white"/>
                            </div>
                            <div>
                                <label class="block font-semibold text-slate-700 mb-1">Date de retour *</label>
                                <input type="date" id="asso-mb-fin" required value="" placeholder="AAAA-MM-JJ" class="input-clean bg-white"/>
                            </div>
                        </div>
                        <div>
                            <label class="block font-semibold text-slate-700 mb-1">Distance aller-retour estimée (km) *</label>
                            <input type="number" id="asso-mb-km" required value="" placeholder="Ex: 180" class="input-clean font-mono-code font-bold bg-white"/>
                        </div>
                        <div>
                            <label class="block font-semibold text-slate-700 mb-1">Destination & Objet du déplacement *</label>
                            <input type="text" id="asso-mb-obs" required placeholder="Ex: Déplacement championnat jeunes à Lyon" class="input-clean bg-white"/>
                        </div>
                        <button type="submit" class="w-full py-2.5 btn-accent text-xs font-bold shadow-md flex items-center justify-center gap-2">
                            <i data-lucide="send" class="w-4 h-4"></i> Envoyer la Demande de Réservation
                        </button>
                    </form>
                </div>
            `;
        } else if (pendingMinibusConv) {
            // CONVENTION EN COURS DE SIGNATURE
            const presSigned = pendingMinibusConv.isSignePresidente;
            const assoSigned = pendingMinibusConv.isSigneAsso;
            leftPanelHtml = `
                <div class="card-minimal p-6 space-y-5 border-2 border-amber-300 bg-amber-50/30">
                    <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center text-2xl mx-auto shadow-xs">
                        ⏳
                    </div>
                    <div class="text-center space-y-1">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                            Convention en cours de signature
                        </span>
                        <h2 class="text-sm font-black text-slate-900 pt-1">Convention Minibus #${pendingMinibusConv.code_hex}</h2>
                        <p class="text-[11.5px] text-slate-600 leading-relaxed">
                            Votre convention a été rédigée suite à votre demande. Pour que le droit de réservation soit actif, les 2 signatures sont requises :
                        </p>
                    </div>

                    <div class="p-3 bg-white rounded-xl border border-amber-200 space-y-2 text-xs">
                        <div class="flex items-center justify-between">
                            <span class="font-semibold text-slate-700">1. Présidente CCMVR :</span>
                            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${presSigned ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
                                ${presSigned ? '✓ Signé CCMVR' : 'En attente signature'}
                            </span>
                        </div>
                        <div class="flex items-center justify-between">
                            <span class="font-semibold text-slate-700">2. Association :</span>
                            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${assoSigned ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900 animate-pulse'}">
                                ${assoSigned ? '✓ Signé Asso' : '✍️ Votre signature requise'}
                            </span>
                        </div>
                    </div>

                    <div class="space-y-2 pt-1">
                        ${!assoSigned ? `
                            <button onclick="CCMVR.App.openElectronicSignatureModal('${pendingMinibusConv.id}')" class="w-full py-2.5 btn-accent text-xs font-black flex items-center justify-center gap-2 shadow-md">
                                ✍️ Signer ma Convention en Ligne (Code OTP) →
                            </button>
                        ` : ''}
                        <button onclick="CCMVR.App.switchTab('asso_conventions')" class="w-full py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition">
                            Voir le suivi dans mes conventions
                        </button>
                    </div>
                    <div class="text-[10.5px] text-slate-500 text-center italic">
                        Le calendrier et le formulaire de réservation s'ouvriront automatiquement dès la validation des signatures.
                    </div>
                </div>
            `;
        } else if (pendingNatureDossier) {
            // DOSSIER EN COURS D'INSTRUCTION
            leftPanelHtml = `
                <div class="card-minimal p-6 space-y-5 border-2 border-blue-200 bg-blue-50/30">
                    <div class="w-12 h-12 rounded-2xl bg-blue-100 text-blue-800 flex items-center justify-center text-2xl mx-auto shadow-xs">
                        📋
                    </div>
                    <div class="text-center space-y-1">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-900 border border-blue-300">
                            Demande en cours d'instruction
                        </span>
                        <h2 class="text-sm font-black text-slate-900 pt-1">Dossier #${pendingNatureDossier.code_hex || pendingNatureDossier.id}</h2>
                        <p class="text-[11.5px] text-slate-600 leading-relaxed">
                            Votre demande de subvention en nature (minibus) est actuellement instruite par le Pôle <strong>${pendingNatureDossier.pole?.libelle || 'CCMVR'}</strong>.
                        </p>
                    </div>

                    <div class="p-3 bg-white rounded-xl border border-blue-200 text-xs space-y-1.5">
                        <div class="text-[11px] text-blue-950 font-bold">Cycle d'approbation :</div>
                        <div class="text-[10.5px] text-slate-600 leading-relaxed">
                            1. Instruction technique par le service<br>
                            2. Validation en Commission<br>
                            3. Édition de la Convention et signatures conjointe
                        </div>
                    </div>

                    <button onclick="CCMVR.App.switchTab('asso_conventions')" class="w-full py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-extrabold transition shadow-sm">
                        Suivre l'avancement de ma demande →
                    </button>
                </div>
            `;
        } else {
            // AUCUNE DEMANDE NI CONVENTION : ACCÈS VERROUILLÉ & EXPLICATION RÉGLEMENTAIRE
            leftPanelHtml = `
                <div class="card-minimal p-6 space-y-5 border-2 border-slate-300 bg-slate-50/60 shadow-sm">
                    <div class="w-14 h-14 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center text-3xl mx-auto shadow-xs">
                        🔒
                    </div>

                    <div class="text-center space-y-1.5">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-300">
                            Convention Préalable Obligatoire
                        </span>
                        <h2 class="text-base font-black text-slate-900">Réservation Minibus Verrouillée</h2>
                        <p class="text-xs text-slate-600 leading-relaxed">
                            Pour pouvoir réserver un minibus intercommunal, votre association doit impérativement avoir conclu une <strong>Convention de mise à disposition</strong> avec la Communauté de Communes.
                        </p>
                    </div>

                    <div class="p-4 bg-white rounded-2xl border border-slate-200 space-y-2 text-xs">
                        <div class="font-extrabold text-slate-800 flex items-center gap-1.5">
                            <i data-lucide="shield-alert" class="w-4 h-4 text-amber-600"></i>
                            Cadre Juridique (Art. L. 1611-4 CGCT) :
                        </div>
                        <p class="text-[11px] text-slate-600 leading-relaxed">
                            Toute mise à disposition d'un équipement ou véhicule de la collectivité constitue un concours en nature réglementé. La réservation directe n'est accessible qu'une fois la convention établie et signée des deux parties.
                        </p>
                    </div>

                    <div class="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-2 text-xs">
                        <div class="font-extrabold text-indigo-950 text-center uppercase tracking-wider text-[11px]">
                            Comment obtenir l'accès à la réservation ?
                        </div>
                        <ol class="list-decimal list-inside space-y-1 text-[11px] text-indigo-900 leading-relaxed">
                            <li>Déposez une <strong>demande en nature</strong> (option Minibus 9 places).</li>
                            <li>Le Pôle instructeur valide votre demande et édite la convention.</li>
                            <li>Vous signez la convention en ligne avec le code OTP.</li>
                            <li>L'accès au calendrier de réservation s'ouvre immédiatement !</li>
                        </ol>
                    </div>

                    <button onclick="CCMVR.App.startMinibusOrNatureDemand('MINIBUS')" class="w-full py-3 btn-accent text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-2">
                        <span>🚐 Déposer une Demande de Convention Minibus →</span>
                    </button>
                </div>
            `;
        }

        container.innerHTML = `
            <div class="space-y-6">
                <!-- En-tête de section -->
                <div class="p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                        <div class="flex items-center gap-2">
                            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${signedMinibusConv ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'}">
                                ${signedMinibusConv ? '✓ Convention Minibus Validée' : '🔒 Convention Minibus Requise'}
                            </span>
                            <span class="text-xs text-indigo-200">• Exercice ${annee}</span>
                        </div>
                        <h1 class="text-xl font-extrabold text-white mt-1">Réservation Minibus & Aides en Nature — ${esc(s.nom_officiel)}</h1>
                        <p class="text-xs text-slate-300 mt-0.5">Accès au parc minibus et suivi de la valorisation de vos concours en nature (Art. L. 2313-1 CGCT).</p>
                    </div>
                    <button onclick="CCMVR.App.openAttestationPreviewModal('${s.id}')" class="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-xs font-bold flex items-center gap-2 shadow transition shrink-0">
                        <i data-lucide="download" class="w-4 h-4 text-emerald-400"></i> Télécharger mon Attestation (${annee})
                    </button>
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <!-- Colonne gauche : Réservation (si convention signée) OU Écran d'état/verrouillé -->
                    <div>
                        ${leftPanelHtml}
                    </div>

                    <!-- Colonne droite : Tableau des Prestations Consommées & Valorisation -->
                    <div class="lg:col-span-2 card-minimal overflow-hidden">
                        <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/50 flex flex-wrap justify-between items-center gap-2">
                            <div class="flex items-center gap-2">
                                <i data-lucide="award" class="w-4 h-4 text-indigo-600"></i>
                                <span class="text-xs font-bold text-slate-900 uppercase">Mes Concours en Nature Consommés (${annee})</span>
                            </div>
                            <span class="font-mono-code text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                                Total valorisé : ${fin.formatCurrency(totalNature)}
                            </span>
                        </div>
                        <div class="overflow-x-auto">
                            <table class="w-full text-left border-collapse">
                                <thead>
                                    <tr class="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase bg-slate-50/40">
                                        <th class="py-2.5 px-4">Date</th>
                                        <th class="py-2.5 px-4">Prestation</th>
                                        <th class="py-2.5 px-4">Détail</th>
                                        <th class="py-2.5 px-4 text-center">Volume</th>
                                        <th class="py-2.5 px-4 text-right">Valeur Équivalente</th>
                                        <th class="py-2.5 px-4 text-center">Statut</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${prestations.map(p => `
                                        <tr class="border-b border-slate-100 hover:bg-slate-50/50 transition">
                                            <td class="py-3 px-4 text-xs font-medium text-slate-700">${fin.formatDate(p.date_debut)}</td>
                                            <td class="py-3 px-4 text-xs font-bold text-slate-900">${p.type_libelle}</td>
                                            <td class="py-3 px-4 text-xs text-slate-500">${(window.CCMVR.escapeHtml || (x => x))(p.observations || '—')}</td>
                                            <td class="py-3 px-4 text-center font-mono-code text-xs font-semibold">${p.quantite} ${p.unite}</td>
                                            <td class="py-3 px-4 text-right font-mono-code text-xs font-bold text-emerald-700">${fin.formatCurrency(p.montant_total_valorise)}</td>
                                            <td class="py-3 px-4 text-center">
                                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${p.statut === 'VALIDE' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${p.statut}</span>
                                            </td>
                                        </tr>
                                    `).join('') || `<tr><td colspan="6" class="py-12 text-center text-xs text-slate-400">Aucune prestation en nature consommée pour l'exercice ${annee}.</td></tr>`}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;
        if (window.lucide) window.lucide.createIcons();
    },

    async handleAssoReserveMinibus(e, structId, typeId) {
        e.preventDefault();
        const store = window.CCMVR.Store;
        if (!store.hasAssoPermission('sign_and_minibus')) {
            this.toast('Votre compte secondaire n\'est pas habilité à réserver les minibus.', 'warning');
            return;
        }
        // Vérification de sécurité : existence d'une convention minibus signée des 2 parties
        const conventions = store.getEnrichedConventions().filter(c => c.structure_id === structId);
        const signedMb = conventions.some(c => {
            const cats = c.customMeta?.nature_categories || c.dossier?.nature_categories || c.dossier?.categories_nature || [];
            const isMb = (c.normType === 'CONV_MINIBUS') ||
                (c.type_convention || '').toUpperCase().includes('MINIBUS') ||
                (c.intitule || '').toUpperCase().includes('MINIBUS') ||
                cats.includes('MINIBUS');
            return isMb && (c.statut_signature === 'VALIDE' || (c.isSignePresidente && c.isSigneAsso));
        });
        if (!signedMb) {
            this.toast("Réservation impossible : aucune convention minibus validée et signée par les 2 parties.", "error");
            return;
        }
        try {
            await store.addPrestationNature({
                structure_id: structId,
                type_prestation_id: typeId,
                annee: store.activeMillesime,
                date_debut: document.getElementById('asso-mb-deb').value,
                date_fin: document.getElementById('asso-mb-fin').value,
                quantite: parseFloat(document.getElementById('asso-mb-km').value) || 100,
                observations: document.getElementById('asso-mb-obs').value.trim(),
                statut: 'DEMANDE_RESERVATION'
            });
            this.renderMainView();
            this.toast('Demande de réservation minibus transmise au service logistique !');
        } catch (err) {
            this.toast('Erreur : ' + err.message, 'error');
        }
    },

    renderAssoConventions(container) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const typesMap = window.CCMVR.Config?.TYPES_CONVENTIONS || window.CCMVR.CONFIG?.TYPES_CONVENTIONS || {};
        const s = store.state.structures.find(x => x.id === store.activeStructureId) || store.state.structures[0] || { id: 'temp', nom_officiel: 'Mon Association' };
        const dossiers = store.getEnrichedDossiers(null, null, true).filter(d => s.id && d.structure_id === s.id);
        const conventions = store.state.conventions.filter(c => s.id && c.structure_id === s.id);

        const rowsHtml = dossiers.map(d => {
            const palier = fin.getPalierForAmount(d.montant_demande);
            const isIncomplet = d.statut_workflow === 'INCOMPLET';
            const isRefuse = d.statut_workflow === 'REJETE' || d.statut_workflow === 'REFUSE';
            const isVote = d.statut_workflow === 'VOTE_CONSEIL';
            const isArchive = d.statut_workflow === 'ARCHIVE';

            let rowClass = 'border-b border-slate-100 hover:bg-slate-50 transition text-xs';
            if (isIncomplet) {
                rowClass = 'bg-amber-50/80 hover:bg-amber-100/70 border-l-4 border-l-amber-500 border-b border-amber-200 transition text-xs font-medium';
            } else if (isRefuse) {
                rowClass = 'bg-rose-50/80 hover:bg-rose-100/70 border-l-4 border-l-rose-500 border-b border-rose-200 transition text-xs';
            }

            const isBrouillon = d.statut_workflow === 'BROUILLON';
            return `
            <tr class="${rowClass}">
                <td class="py-3.5 px-4 font-mono-code text-xs font-bold text-slate-900">#${d.code_hex || 'BROUILLON'}</td>
                <td class="py-3.5 px-4 text-xs">
                    <div class="font-bold text-slate-900">${(window.CCMVR.escapeHtml || (x => x))(d.intitule_projet)}</div>
                    <span class="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold ${palier.color}">${palier.label}</span>
                    ${(d.description_projet || d.motivation_demande) ? `
                        <div class="mt-1 text-[11px] text-slate-600 line-clamp-2 italic" title="${(window.CCMVR.escapeHtml || (x => x))(d.description_projet || d.motivation_demande)}">
                            « ${(window.CCMVR.escapeHtml || (x => x))((d.description_projet || d.motivation_demande).slice(0, 150))}${(d.description_projet || d.motivation_demande).length > 150 ? '...' : ''} »
                        </div>
                    ` : ''}
                    ${d.commentaire_association ? `
                        <div class="mt-2 text-[11px] font-medium ${isRefuse ? 'text-rose-900 bg-rose-50 border-rose-300' : isIncomplet ? 'text-amber-900 bg-amber-50 border-amber-300' : 'text-blue-900 bg-blue-50 border-blue-200'} p-2 rounded border">
                            <strong>📢 Message du service instructeur :</strong> ${(window.CCMVR.escapeHtml || (x => x))(d.commentaire_association)}
                        </div>
                    ` : ''}
                    ${(() => {
                        const compJustifs = (store.getJustificatifsForDossier(d.id) || []).filter(j => j.volet_id === 'complement_instruction' || j.storage_path === d.metadata?.document_complementaire_path);
                        const compDoc = compJustifs[0];
                        if (compDoc) {
                            return `<div class="mt-1.5"><button type="button" onclick="CCMVR.App.openJustificatifById('${compDoc.id}', '${d.id}')" class="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded text-[11px] font-bold inline-flex items-center gap-1">📎 Ouvrir la pièce complémentaire (${(window.CCMVR.escapeHtml || (x => x))(compDoc.nom_fichier)})</button></div>`;
                        }
                        if (d.metadata?.document_complementaire_path) {
                            return `<div class="mt-1.5"><button type="button" onclick="CCMVR.App.openDossierComplementDoc('${d.id}')" class="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded text-[11px] font-bold inline-flex items-center gap-1">📎 Ouvrir la pièce complémentaire (${(window.CCMVR.escapeHtml || (x => x))(d.metadata.document_complementaire_nom || 'Pièce jointe')})</button></div>`;
                        }
                        return '';
                    })()}
                </td>
                <td class="py-3.5 px-4 text-xs">${d.pole.libelle || 'Pôle'}</td>
                <td class="py-3.5 px-4 text-right font-mono-code text-xs font-bold">${fin.formatCurrency(d.montant_demande)}</td>
                <td class="py-3.5 px-4 text-right font-mono-code text-xs font-extrabold text-emerald-700">${(isVote && d.montant_vote) ? fin.formatCurrency(d.montant_vote) : '— (Instruction en cours)'}</td>
                <td class="py-3.5 px-4 text-center">
                    <div class="space-y-1 inline-flex flex-col items-center">
                        ${
                            isBrouillon
                                ? '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">🟡 Brouillon (non transmis)</span>'
                                : (typeof this.getWorkflowBadge === 'function'
                                    ? this.getWorkflowBadge(d.statut_workflow, d)
                                    : '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">' + d.statut_workflow + '</span>')
                        }
                        <div class="text-[9px] text-slate-500 font-medium">
                            ${d.statut_workflow === 'DEPOSE' ? (store.isDossierSoumisCdg(d) ? 'Étape 1 : En attente du visa Contrôle de Gestion' : 'Étape 1 : Instruction Pôle métier') :
                              d.statut_workflow === 'EN_INSTRUCTION' ? (store.isDossierSoumisCdg(d) ? 'Étape 1 : En instruction Contrôle de Gestion' : 'Étape 1 : En instruction Pôle métier') :
                              d.statut_workflow === 'RETOUR_INCOMPLET_SOUMIS' ? 'Compléments reçus : En cours de traitement' :
                              d.statut_workflow === 'INCOMPLET' ? 'Action requise : complétez votre demande' :
                              d.statut_workflow === 'VISE_CDG' ? 'Étape 2 : Instruction technique Pôle métier' :
                              d.statut_workflow === 'AVIS_POLE_FAVORABLE' ? 'Étape 3 : Arbitrage Commission' :
                              d.statut_workflow === 'VALIDE_COMMISSION' ? 'Étape 4 : Vote du Conseil Communautaire' :
                              d.statut_workflow === 'VOTE_CONSEIL' ? (() => {
                                  const conv = store.getEnrichedConventions().find(c => c.dossier_id === d.id);
                                  if (conv?.isSigneAsso) return '✓ Dossier acté — Convention signée';
                                  if (conv?.isTransmisAsso) return '🔔 Convention transmise — Prête pour signature';
                                  return '✓ Voté en Conseil — En attente du traitement par le pôle métier';
                              })() :
                              isRefuse ? 'Dossier non retenu' : isArchive ? 'Dossier archivé' : 'En instruction'}
                        </div>
                    </div>
                </td>
                <td class="py-3.5 px-4 text-right">
                    ${isBrouillon ? `
                        <div class="inline-flex items-center gap-1.5 justify-end">
                            <button type="button" onclick="CCMVR.App.resumeDraftDemande('${d.id}')" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-extrabold shadow-2xs inline-flex items-center gap-1">
                                ✏️ Reprendre et compléter
                            </button>
                            <button type="button" onclick="CCMVR.App.deleteDraftDemande('${d.id}')" class="px-2 py-1.5 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 rounded text-xs transition" title="Supprimer ce brouillon">
                                🗑️
                            </button>
                        </div>
                    ` : isVote ? `
                        ${(() => {
                            const conv = store.getEnrichedConventions().find(c => c.dossier_id === d.id);
                            const isTransmis = conv?.isTransmisAsso;
                            const isSigneAsso = conv?.isSigneAsso;
                            if (isSigneAsso) {
                                return `
                                    <button onclick="CCMVR.App.openConventionPreviewModal('${d.id}')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-bold shadow-2xs inline-flex items-center gap-1">
                                        ✓ Convention Signée
                                    </button>
                                `;
                            }
                            const isPresOrTransmis = Boolean(conv?.isSignePresidente || conv?.scan_signe_nom || conv?.isTransmisAsso);
                            if (isPresOrTransmis) {
                                return `
                                    <button onclick="CCMVR.App.openConventionPreviewModal('${d.id}')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-extrabold shadow-2xs inline-flex items-center gap-1 animate-pulse" title="Consulter la convention signée par Madame la Présidente et apposer la signature de l'association">
                                        ✍️ Convention à signer
                                    </button>
                                `;
                            }
                            return `
                                <button onclick="CCMVR.App.openConventionPreviewModal('${d.id}')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition" title="Consulter l'état de préparation de la convention">
                                    ⏳ Convention en cours d'édition
                                </button>
                            `;
                        })()}
                    ` : isIncomplet ? `
                        <button onclick="CCMVR.App.openCompleteIncompleteDossier('${d.id}')" class="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-extrabold shadow-2xs inline-flex items-center gap-1">
                            ✏️ Compléter ma demande
                        </button>
                    ` : isRefuse ? `
                        <span class="px-2.5 py-1 text-xs font-semibold text-rose-700">Demande non retenue</span>
                    ` : isArchive ? `
                        <span class="px-2.5 py-1 text-xs text-slate-400 italic">Demande annulée</span>
                    ` : `
                        <span class="text-xs text-slate-400 italic">Instruction en cours</span>
                    `}
                </td>
            </tr>
            `;
        }).join('');

        container.innerHTML = `
            <div class="space-y-6">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h1 class="text-xl font-bold text-slate-900">Mes Demandes de Subventions & Mes Conventions — ${(window.CCMVR.escapeHtml || (x => x))(s.nom_officiel || 'Mon Association')}</h1>
                        <p class="text-xs text-slate-500">Suivez l'instruction de vos dossiers par palier de contrôle et signez vos différentes conventions (Objectifs et Moyens, Minibus, Locaux, Personnel, Hors Cadre).</p>
                    </div>
                    <button onclick="CCMVR.App.switchTab('asso_demande')" class="px-4 py-2 btn-primary text-xs font-bold flex items-center gap-1.5 self-start">
                        + Déposer un nouveau dossier
                    </button>
                </div>

                <!-- Sous-vue 1 : Mes Conventions Actives & Signées (2/2 Exécutoires) -->
                <div class="card-minimal overflow-hidden border-2 border-emerald-300 shadow-sm">
                    <div class="px-5 py-3.5 border-b border-emerald-200 bg-emerald-50/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-xs font-extrabold shadow-2xs">✓</span>
                            <span class="text-xs font-extrabold uppercase tracking-wider text-emerald-950">Mes Conventions Actives & Signées (2/2 Exécutoires)</span>
                        </div>
                        <span class="text-[11px] text-emerald-800 font-semibold">Contrats bilatéraux signés et juridiquement applicables</span>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-emerald-200 text-[11px] font-semibold text-emerald-900 uppercase bg-emerald-50/30">
                                    <th class="py-2.5 px-4">Code Acte</th>
                                    <th class="py-2.5 px-4">Type de Convention</th>
                                    <th class="py-2.5 px-4">Objet & Période d'Effet</th>
                                    <th class="py-2.5 px-4">Pôle Référent</th>
                                    <th class="py-2.5 px-4 text-center">Statut Juridique</th>
                                    <th class="py-2.5 px-4 text-right">Document & Prestations</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${(() => {
                                    const enriched = store.getEnrichedConventions().filter(c => c.structure_id === s.id);
                                    const activeConvs = enriched.filter(c => c.statut_signature === 'VALIDE' || (c.isSignePresidente && c.isSigneAsso));
                                    if (activeConvs.length === 0) {
                                        return `<tr><td colspan="6" class="py-8 text-center text-xs text-slate-400">Aucune convention activement signée (2/2) pour le moment. Dès signature réciproque, vos conventions apparaîtront ici.</td></tr>`;
                                    }
                                    return activeConvs.map(c => {
                                        const typeConf = c.typeInfo || typesMap.COM_OBJECTIFS || { shortLabel: c.normType, badgeClass: 'bg-emerald-100 text-emerald-800' };
                                        const isMb = (c.normType === 'CONV_MINIBUS') || (c.type_convention || '').toUpperCase().includes('MINIBUS');
                                        return `
                                            <tr class="border-b border-slate-100 hover:bg-emerald-50/30 transition">
                                                <td class="py-3.5 px-4 font-mono-code text-xs font-extrabold text-emerald-800">#${c.code_hex}</td>
                                                <td class="py-3.5 px-4 text-xs">
                                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${typeConf.badgeClass}">${typeConf.shortLabel}</span>
                                                </td>
                                                <td class="py-3.5 px-4 text-xs font-bold text-slate-900">
                                                    ${c.is_avenant ? `<strong>${(window.CCMVR.escapeHtml || (x => x))(c.objet_avenant || 'Avenant modificateur')}</strong> (Mère #${(window.CCMVR.escapeHtml || (x => x))(c.parentConvention?.code_hex || (c.code_hex.split('-AV')[0]))})` : (window.CCMVR.escapeHtml || (x => x))(c.intitule || typeConf.label || 'Convention CCMVR')}
                                                    <div class="text-[10px] text-slate-500 font-normal">Effet : du ${fin.formatDate(c.date_debut)} au ${fin.formatDate(c.date_fin)}</div>
                                                </td>
                                                <td class="py-3.5 px-4 text-xs text-slate-600">${c.pole?.libelle || 'CCMVR'}</td>
                                                <td class="py-3.5 px-4 text-center text-xs">
                                                    <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold">🟢 2/2 Validé & Exécutoire</span>
                                                </td>
                                                <td class="py-3.5 px-4 text-right">
                                                    <div class="inline-flex items-center gap-1.5 justify-end">
                                                        <button onclick="CCMVR.App.openConventionPreviewModal('${c.dossier_id || ''}', '${c.id}')" class="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold shadow-2xs flex items-center gap-1">
                                                            <i data-lucide="file-check" class="w-3.5 h-3.5"></i> PDF Scellé
                                                        </button>
                                                        ${isMb && store.hasAssoPermission('sign_and_minibus') ? `
                                                            <button onclick="CCMVR.App.switchTab('asso_minibus')" class="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1" title="Accéder au planning de réservation du minibus">
                                                                🚐 Réserver Minibus
                                                            </button>
                                                        ` : ''}
                                                        ${(() => {
                                                            const anneeAv = Number(store.activeMillesime || new Date().getFullYear());
                                                            const existingAv = store.getDemandeAvanceForConvention ? store.getDemandeAvanceForConvention(c.id, anneeAv) : null;
                                                            if (existingAv) {
                                                                const stLabel = existingAv.statut === 'PAYEE' ? '🟢 Avance payée' : existingAv.statut === 'VALIDEE' ? '✓ Avance validée' : existingAv.statut === 'REFUSEE' ? '✕ Avance refusée' : '⏳ Avance demandée';
                                                                return `<span class="px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold bg-indigo-50 text-indigo-800 border border-indigo-200" title="Demande d'avance ${anneeAv} : ${fin.formatCurrency(existingAv.montant_avance)}">${stLabel} (${fin.formatCurrency(existingAv.montant_avance)})</span>`;
                                                            }
                                                            if (store.isAvanceCampagneOpen && store.isAvanceCampagneOpen(anneeAv) && store.isConventionEligibleForAvance && store.isConventionEligibleForAvance(c) && store.hasAssoPermission('edit_dossiers')) {
                                                                const cfgAv = store.getAvanceCampagneConfig(anneeAv);
                                                                return `
                                                                    <button type="button" onclick="CCMVR.App.openAssoDemandeAvanceModal('${c.id}')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1" title="${(window.CCMVR.escapeHtml || (x => x))(cfgAv.message_associations || 'Demander une avance de trésorerie')}">
                                                                        💶 Demander l'avance (${cfgAv.taux_avance || 25} %)
                                                                    </button>
                                                                `;
                                                            }
                                                            return '';
                                                        })()}
                                                    </div>
                                                </td>
                                            </tr>
                                        `;
                                    }).join('');
                                })()}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Sous-vue 2 : Demandes en Cours d'Instruction & Conventions en Attente -->
                <div class="card-minimal overflow-hidden">
                    <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-extrabold shadow-2xs">📝</span>
                            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-900">Demandes en Cours d'Instruction (${dossiers.length})</span>
                        </div>
                        <span class="text-[11px] text-slate-500">Suivi des étapes d'avis Pôle, Commission et Vote</span>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase bg-slate-50/40">
                                    <th class="py-2.5 px-4">Réf.</th>
                                    <th class="py-2.5 px-4">Intitulé & Palier de Contrôle</th>
                                    <th class="py-2.5 px-4">Pôle</th>
                                    <th class="py-2.5 px-4 text-right">Montant Demandé</th>
                                    <th class="py-2.5 px-4 text-right">Montant Alloué</th>
                                    <th class="py-2.5 px-4 text-center">Statut Workflow</th>
                                    <th class="py-2.5 px-4 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rowsHtml || `<tr><td colspan="7" class="py-8 text-center text-xs text-slate-400">Aucune demande en cours d'instruction. Cliquez sur « + Déposer un nouveau dossier ».</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Sous-vue 3 : Conventions en Attente de Signature -->
                <div class="card-minimal overflow-hidden">
                    <div class="px-5 py-3.5 border-b border-slate-200 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div class="flex items-center gap-2">
                            <span class="w-6 h-6 rounded-lg bg-amber-500 text-white flex items-center justify-center text-xs font-extrabold shadow-2xs">✍️</span>
                            <span class="text-xs font-extrabold uppercase tracking-wider text-amber-950">Conventions en Attente de Signature ou Transmission</span>
                        </div>
                        <span class="text-[11px] text-amber-800 font-semibold">Paraphes en attente (Association ou Présidente CCMVR)</span>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase bg-slate-50/40">
                                    <th class="py-2.5 px-4">Code Acte</th>
                                    <th class="py-2.5 px-4">Type de Convention</th>
                                    <th class="py-2.5 px-4">Objet / Dispositif</th>
                                    <th class="py-2.5 px-4">Pôle Référent</th>
                                    <th class="py-2.5 px-4 text-center">État des Signatures</th>
                                    <th class="py-2.5 px-4 text-right">Action Requise</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${(() => {
                                    const enriched = store.getEnrichedConventions().filter(c => c.structure_id === s.id);
                                    const pendingConvs = enriched.filter(c => !(c.statut_signature === 'VALIDE' || (c.isSignePresidente && c.isSigneAsso)));
                                    if (pendingConvs.length === 0) {
                                        return `<tr><td colspan="6" class="py-6 text-center text-xs text-slate-400">Aucune convention en attente de signature. Toutes vos conventions sont signées ou en cours de préparation.</td></tr>`;
                                    }
                                    return pendingConvs.map(c => {
                                        const typeConf = c.typeInfo || typesMap.COM_OBJECTIFS || { shortLabel: c.normType, badgeClass: 'bg-amber-100 text-amber-800' };
                                        const isTransmis = Boolean(c.isTransmisAsso);
                                        const isSigneAsso = Boolean(c.isSigneAsso);
                                        return `
                                            <tr class="border-b border-slate-100 hover:bg-amber-50/20 transition">
                                                <td class="py-3 px-4 font-mono-code text-xs font-bold text-blue-700">#${c.code_hex}</td>
                                                <td class="py-3 px-4 text-xs">
                                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${typeConf.badgeClass}">${typeConf.shortLabel}</span>
                                                </td>
                                                <td class="py-3 px-4 text-xs font-semibold text-slate-900">
                                                    ${c.is_avenant ? `<strong>${(window.CCMVR.escapeHtml || (x => x))(c.objet_avenant || 'Avenant modificateur')}</strong> (Convention mère #${(window.CCMVR.escapeHtml || (x => x))(c.parentConvention?.code_hex || (c.code_hex.split('-AV')[0]))})` : (window.CCMVR.escapeHtml || (x => x))(c.intitule || typeConf.label || 'Convention CCMVR')}
                                                </td>
                                                <td class="py-3 px-4 text-xs text-slate-600">${c.pole?.libelle || 'Intercommunalité'}</td>
                                                <td class="py-3 px-4 text-center text-xs">
                                                    ${isSigneAsso
                                                        ? `<span class="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">✍️ 1/2 Signé Asso (Attente Présidente)</span>`
                                                        : !isTransmis
                                                            ? (c.visaCdgAvenantPending
                                                                ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">⏳ En attente Visa CdG (Avenant)</span>`
                                                                : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">⏳ En cours d'instruction Pôle</span>`)
                                                            : c.visaCdgHorsCadrePending
                                                                ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">Attente Visa CdG (Hors Cadre)</span>`
                                                                : `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold">🔔 Prêt pour Signature</span>`}
                                                </td>
                                                <td class="py-3 px-4 text-right">
                                                    ${!isTransmis ? `
                                                        <span class="text-xs text-slate-400 italic">En attente de transmission</span>
                                                    ` : !isSigneAsso ? (store.hasAssoPermission('sign_and_minibus') ? `
                                                        <button onclick="CCMVR.App.openConventionPreviewModal('${c.dossier_id || ''}', '${c.id}')" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-extrabold shadow-sm animate-pulse">
                                                            ✍️ ${c.is_avenant ? 'Signer l\'Avenant' : 'Signer la Convention'}
                                                        </button>
                                                    ` : `
                                                        <button onclick="CCMVR.App.openConventionPreviewModal('${c.dossier_id || ''}', '${c.id}')" class="px-3 py-1.5 bg-slate-600 hover:bg-slate-700 text-white rounded text-xs font-bold" title="Votre compte secondaire n'est pas habilité à signer">
                                                            👁️ Consulter (Signature réservée)
                                                        </button>
                                                    `) : `
                                                        <button onclick="CCMVR.App.openConventionPreviewModal('${c.dossier_id || ''}', '${c.id}')" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-bold">
                                                            📄 ${c.is_avenant ? 'Consulter l\'Avenant' : 'Consulter la Convention'}
                                                        </button>
                                                    `}
                                                </td>
                                            </tr>
                                        `;
                                    }).join('');
                                })()}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
    },

    openCompleteIncompleteDossier(dossierId) {
        const store = window.CCMVR.Store;
        const d = store.getEnrichedDossiers().find(x => x.id === dossierId);
        if (!d) return;

        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.innerHTML = `
            <div class="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-lg w-full mx-auto overflow-hidden animate-scale-in">
                <div class="p-5 border-b border-slate-200 bg-amber-50 flex items-center justify-between">
                    <div class="flex items-center gap-3">
                        <div class="w-10 h-10 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-lg">
                            <i data-lucide="edit-3" class="w-5 h-5"></i>
                        </div>
                        <div>
                            <h3 id="universal-modal-title" class="font-extrabold text-slate-900 text-base">Compléter ma demande de subvention</h3>
                            <p class="text-xs text-slate-500">Dossier #${(window.CCMVR.escapeHtml || (x => x))(d.code_hex)} — ${(window.CCMVR.escapeHtml || (x => x))(d.structure.nom_officiel || 'Association')}</p>
                        </div>
                    </div>
                    <button onclick="CCMVR.App.closeModal()" class="text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-200 transition">
                        <i data-lucide="x" class="w-5 h-5"></i>
                    </button>
                </div>

                <div class="p-6 space-y-4">
                    <div class="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs space-y-1.5">
                        <div class="font-bold text-amber-900 flex items-center gap-1.5">
                            <i data-lucide="alert-circle" class="w-4 h-4 text-amber-700"></i>
                            <span>Demande de régularisation & compléments :</span>
                        </div>
                        <p class="text-amber-800 leading-relaxed font-medium pl-5 whitespace-pre-wrap">${(window.CCMVR.escapeHtml || (x => x))(d.commentaire_association || 'Veuillez préciser vos éléments, ajuster votre demande ou transmettre des pièces complémentaires.')}</p>
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-slate-700 mb-1">Intitulé du projet :</label>
                        <input type="text" id="complete-dossier-intitule" value="${(window.CCMVR.escapeHtml || (x => x))(d.intitule_projet || '')}" class="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none font-semibold">
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-slate-700 mb-1">Montant demandé (€) :</label>
                        <input type="number" id="complete-dossier-montant" step="1" min="0" value="${d.montant_demande || 0}" class="w-full px-3 py-2 text-xs font-bold font-mono-code border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none">
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-slate-700 mb-1">📝 Motivation & Descriptif du projet (Fonctionnement / Projet / Locaux) :</label>
                        <textarea id="complete-dossier-description" rows="4" class="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none" placeholder="Précisez les motivations de votre demande (soutien au fonctionnement, achat de matériel, locaux, etc.)...">${(window.CCMVR.escapeHtml || (x => x))(d.description_projet || d.motivation_demande || '')}</textarea>
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-slate-700 mb-1">Vos explications et compléments détaillés : *</label>
                        <textarea id="complete-dossier-complements" rows="3" placeholder="Ex : Nous avons mis à jour le budget prévisionnel ci-joint, ajusté le montant de subvention demandé selon les consignes..." class="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none"></textarea>
                    </div>

                    <div>
                        <label class="block text-xs font-bold text-slate-700 mb-1">Pièce justificative complémentaire (optionnel) :</label>
                        <input type="file" id="complete-dossier-file" accept=".pdf,.doc,.docx" class="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200">
                    </div>
                </div>

                <div class="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100 transition">
                        Annuler
                    </button>
                    <button type="button" id="btn-submit-incomplete-complements" onclick="CCMVR.App.submitIncompleteComplements('${d.id}')" class="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 disabled:cursor-wait text-white rounded-lg text-xs font-extrabold transition shadow-sm flex items-center gap-1.5">
                        <i data-lucide="send" class="w-3.5 h-3.5"></i> Transmettre les compléments
                    </button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
        if (window.lucide) window.lucide.createIcons();
    },

    async submitIncompleteComplements(dossierId) {
        const store = window.CCMVR.Store;
        if (!store.hasAssoPermission('edit_dossiers')) {
            this.toast('Votre compte secondaire est en lecture seule pour la modification des dossiers.', 'warning');
            return;
        }
        const d = store.state.dossiers_subventions.find(x => x.id === dossierId);
        if (!d) return;

        const intitule = document.getElementById('complete-dossier-intitule')?.value.trim() || d.intitule_projet;
        const montant = parseFloat(document.getElementById('complete-dossier-montant')?.value) || d.montant_demande;
        const description = document.getElementById('complete-dossier-description')?.value.trim() || d.description_projet || d.motivation_demande || '';
        const complements = document.getElementById('complete-dossier-complements')?.value.trim();
        const fileInput = document.getElementById('complete-dossier-file');

        if (!complements) {
            this.toast('Veuillez renseigner vos explications ou compléments.', 'warning');
            return;
        }

        const handleSave = async (storagePath, fileName) => {
            let pieceInfo = fileName ? ` (Pièce jointe : ${fileName})` : '';

            const historyEntry = {
                date: new Date().toISOString(),
                acteur: store.currentUser?.nom || 'Association',
                role: 'association',
                etape: 'RETOUR_INCOMPLET_SOUMIS',
                montant: montant,
                commentaire: complements + pieceInfo
            };

            const existingMeta = (d.metadata && typeof d.metadata === 'object') ? { ...d.metadata } : {};
            const nextMeta = {
                ...existingMeta,
                description_projet: description,
                motivation_demande: description,
                dernier_complement_asso: `[${new Date().toLocaleDateString('fr-FR')}] ${complements}${pieceInfo}`,
                ...(storagePath ? { document_complementaire_path: storagePath, document_complementaire_nom: fileName || 'complement.pdf' } : {})
            };

            const patch = {
                intitule_projet: intitule,
                montant_demande: montant,
                description_projet: description,
                motivation_demande: description,
                commentaire_association: `[Compléments association le ${new Date().toLocaleDateString('fr-FR')}] : ${complements}${pieceInfo}`,
                statut_workflow: 'RETOUR_INCOMPLET_SOUMIS',
                metadata: nextMeta,
                nouvelle_etape_historique: historyEntry
            };

            if (storagePath) {
                patch.document_complementaire_path = storagePath;
                patch.document_complementaire_nom = fileName;
            }

            try {
                await store.updateDossierInstruction(dossierId, patch);
                this.closeModal();
                this.renderMainView();
                this.toast('✓ Vos compléments ont été transmis au Pôle instructeur avec succès !', 'success');
            } catch (err) {
                this.toast('Erreur lors de la transmission : ' + err.message, 'error');
            }
        };

        const btn = document.getElementById('btn-submit-incomplete-complements');
        const origBtnHtml = btn ? btn.innerHTML : '';
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Transmission en cours...';
        }

        try {
            if (fileInput && fileInput.files && fileInput.files[0]) {
                const file = fileInput.files[0];
                try {
                    const uploaded = await store.uploadJustificatifFile(file, {
                        dossierId: d.id,
                        structureId: d.structure_id,
                        voletId: 'complement_instruction'
                    });
                    await handleSave(uploaded.storage_path || null, uploaded.nom_fichier || file.name);
                } catch (err) {
                    this.toast('Erreur téléversement pièce complémentaire : ' + (err.message || err), 'error');
                }
            } else {
                await handleSave(null, null);
            }
        } finally {
            if (btn && document.body.contains(btn)) {
                btn.disabled = false;
                btn.innerHTML = origBtnHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    },

    openAssoDemandeAvanceModal(convId) {
        const store = window.CCMVR.Store;
        const fin = window.CCMVR.FinanceEngine;
        const esc = window.CCMVR.escapeHtml || ((v) => String(v ?? ''));
        const conv = store.getEnrichedConventions().find(c => c.id === convId);
        if (!conv) return;

        const annee = Number(store.activeMillesime || new Date().getFullYear());
        const cfg = store.getAvanceCampagneConfig(annee);
        const baseN1 = store.getConventionBaseAmountN1(conv);
        const taux = Number(cfg.taux_avance) || 25;
        const montantAvance = Math.round((baseN1 * taux) / 100 * 100) / 100;

        const modal = document.getElementById('universal-modal');
        const content = document.getElementById('universal-modal-content');
        if (!modal || !content) return;

        content.className = 'bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden my-6';
        content.innerHTML = `
            <div class="p-6 space-y-4">
                <div class="flex items-start justify-between border-b border-slate-200 pb-3">
                    <div>
                        <span class="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-extrabold uppercase">Avance de Trésorerie ${annee}</span>
                        <h2 class="text-base font-extrabold text-slate-900 mt-1">Demande d'avance (${taux} % de la subvention N-1)</h2>
                        <p class="text-xs text-slate-500">Convention #${esc(conv.code_hex)} • ${esc(conv.intitule || 'Convention financière CCMVR')}</p>
                    </div>
                    <button type="button" onclick="CCMVR.App.closeModal()" class="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg">✕</button>
                </div>

                ${cfg.message_associations ? `
                    <div class="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 font-medium">
                        ${esc(cfg.message_associations)}
                    </div>
                ` : ''}

                <div class="grid grid-cols-2 gap-3 text-xs">
                    <div class="p-3 bg-slate-50 rounded-xl border border-slate-200">
                        <span class="text-[10px] uppercase font-bold text-slate-500 block">Subvention N-1 (Référence)</span>
                        <strong class="text-base font-mono-code font-black text-slate-900">${fin.formatCurrency(baseN1)}</strong>
                    </div>
                    <div class="p-3 bg-emerald-50 rounded-xl border border-emerald-300">
                        <span class="text-[10px] uppercase font-bold text-emerald-800 block">Avance calculée (${taux} %)</span>
                        <strong class="text-base font-mono-code font-black text-emerald-700">${fin.formatCurrency(montantAvance)}</strong>
                    </div>
                </div>

                <p class="text-[11px] text-slate-600 leading-relaxed">
                    En confirmant cette demande, vous sollicitez auprès de la CCMVR le versement anticipé de <strong>${fin.formatCurrency(montantAvance)}</strong> (paiement prévu en <strong>${esc(cfg.mois_paiement_prevu || 'Mars')} ${annee}</strong>), à valoir sur votre subvention annuelle.
                </p>

                <div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                    <button type="button" onclick="CCMVR.App.closeModal()" class="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold">Annuler</button>
                    <button type="button" id="btn-confirm-asso-avance" onclick="CCMVR.App.confirmAssoDemandeAvance('${conv.id}')" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold shadow-sm">
                        ✓ Confirmer la demande d'avance
                    </button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        modal.setAttribute('aria-hidden', 'false');
    },

    async confirmAssoDemandeAvance(convId) {
        const store = window.CCMVR.Store;
        const btn = document.getElementById('btn-confirm-asso-avance');
        if (btn) { btn.disabled = true; btn.textContent = 'Envoi en cours...'; }
        try {
            const annee = Number(store.activeMillesime || new Date().getFullYear());
            await store.requestConventionAvance(convId, annee);
            this.closeModal();
            this.renderMainView();
            this.toast('✓ Votre demande d\'avance (25 %) a bien été enregistrée et transmise au Contrôle de Gestion !', 'success');
        } catch (err) {
            this.toast('Erreur : ' + (err.message || err), 'error');
            if (btn) { btn.disabled = false; btn.textContent = '✓ Confirmer la demande d\'avance'; }
        }
    },

};
