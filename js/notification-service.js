// ==============================================================================
// SERVICE DE NOTIFICATIONS & E-MAILS TRANSACTIONNELS CCMVR
// Communauté de Communes Marches du Velay Rochebaron
// ==============================================================================
// Gère l'envoi des avis officiels, confirmations d'instruction, notifications de
// vote au Conseil Communautaire, invitations à signature et réinitialisation de mdp.
// Passerelle : Supabase Edge Function "send-email" -> Relais SMTP Brevo
// ==============================================================================

window.CCMVR = window.CCMVR || {};

window.CCMVR.NotificationService = {

    _esc(val) {
        if (window.CCMVR && typeof window.CCMVR.escapeHtml === 'function') {
            return window.CCMVR.escapeHtml(val);
        }
        return String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    _getAuthBearer(requireUserJwt = false) {
        const config = window.CCMVR.CONFIG || {};
        const jwt = window.CCMVR?.Store?.accessToken || null;
        if (requireUserJwt && !jwt) return null;
        return jwt || config.SUPABASE_ANON_KEY;
    },

    async _callEmailEdge(payload, requireUserJwt = false) {
        const config = window.CCMVR.CONFIG;
        if (!config || !config.SUPABASE_URL || !config.SUPABASE_ANON_KEY) {
            return { success: false, error: 'Configuration Supabase manquante' };
        }
        const bearer = this._getAuthBearer(requireUserJwt);
        if (!bearer) {
            return { success: false, error: 'Session utilisateur authentifiée requise.' };
        }
        const endpoint = `${config.SUPABASE_URL}/functions/v1/send-email`;
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
                    'apikey': config.SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${bearer}`
                },
                body: JSON.stringify(payload)
            });
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.success) {
                return data;
            }
            return { success: false, error: data.error || `Erreur serveur (${response.status})` };
        } catch (err) {
            return { success: false, error: err.message || 'Erreur réseau' };
        }
    },

    /**
     * Envoi bas-niveau vers l'Edge Function Supabase (réservé au staff authentifié)
     */
    async sendEmail({ to, recipientName, subject, htmlContent, textContent }) {
        const cleanTo = (to || '').trim();
        if (!cleanTo || !cleanTo.includes('@')) {
            console.warn('[NotificationService] Adresse destinataire invalide :', to);
            return { success: false, error: 'Adresse e-mail destinataire invalide' };
        }
        const res = await this._callEmailEdge({
            action: 'send_notification',
            to: cleanTo,
            recipientName: recipientName || cleanTo,
            subject,
            htmlContent,
            textContent: textContent || undefined
        }, true);
        if (res.success) {
            console.log(`[NotificationService] ✓ E-mail envoyé avec succès à ${cleanTo} (ID: ${res.messageId})`);
        } else {
            console.warn(`[NotificationService] ⚠️ Échec d'envoi à ${cleanTo} :`, res);
        }
        return res;
    },

    async requestSignupOtp({ email, nomAsso }) {
        return await this._callEmailEdge({
            action: 'request_signup_otp',
            email,
            nomAsso
        }, false);
    },

    async completeSignupWithOtp({ payload, code }) {
        return await this._callEmailEdge({
            action: 'complete_signup_with_otp',
            payload,
            code
        }, false);
    },

    async checkSirenStatus(siret) {
        return await this._callEmailEdge({
            action: 'check_siren_status',
            siret
        }, false);
    },

    async manageAssoAccount(params = {}) {
        return await this._callEmailEdge({
            action: 'manage_asso_account',
            portal_url: `${window.location.origin}${window.location.pathname}`,
            ...params
        }, true);
    },

    async requestSignatureOtp({ conventionId, signataireId, montant }) {
        return await this._callEmailEdge({
            action: 'request_signature_otp',
            convention_id: conventionId,
            signataire_id: signataireId,
            montant: Number(montant) || 0
        }, true);
    },

    async verifySignatureOtp({ conventionId, code, repName, repFonction }) {
        return await this._callEmailEdge({
            action: 'verify_signature_otp',
            convention_id: conventionId,
            code,
            repName,
            repFonction
        }, true);
    },

    /**
     * Matrice HTML institutionnelle CCMVR aux couleurs de la collectivité
     */
    buildEmailTemplate({ badgeText, title, subtitle, contentHtml, ctaText, ctaUrl, noticeText }) {
        const esc = (v) => this._esc(v);
        const safeCtaUrl = (ctaUrl && /^https?:\/\//i.test(ctaUrl)) ? ctaUrl : '';
        const primaryColor = '#0f766e'; // Vert sarcelle officiel CCMVR
        const darkColor = '#0f172a';
        const lightBg = '#f8fafc';

        return `<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 20px; background-color: ${lightBg}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #334155;">
    <table width="100%" border="0" cellspacing="0" cellpadding="0">
        <tr>
            <td align="center">
                <table width="620" border="0" cellspacing="0" cellpadding="0" style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
                    <!-- Entête Institutionnelle -->
                    <tr>
                        <td style="background: ${primaryColor}; padding: 24px 30px; color: #ffffff;">
                            <table width="100%" border="0" cellspacing="0" cellpadding="0">
                                <tr>
                                    <td>
                                        <div style="font-size: 11px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: #99f6e4; margin-bottom: 4px;">
                                            Communauté de Communes Marches du Velay Rochebaron
                                        </div>
                                        <h1 style="margin: 0; font-size: 19px; font-weight: 800; color: #ffffff; line-height: 1.3;">
                                            ${esc(title)}
                                        </h1>
                                        ${subtitle ? `<p style="margin: 4px 0 0 0; font-size: 13px; color: #ccfbf1;">${esc(subtitle)}</p>` : ''}
                                    </td>
                                    ${badgeText ? `
                                    <td align="right" valign="top">
                                        <span style="display: inline-block; background: rgba(255,255,255,0.2); color: #ffffff; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.3);">
                                            ${esc(badgeText)}
                                        </span>
                                    </td>` : ''}
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Corps du message -->
                    <tr>
                        <td style="padding: 28px 30px;">
                            ${contentHtml}

                            ${ctaText && safeCtaUrl ? `
                            <table border="0" cellspacing="0" cellpadding="0" style="margin: 28px 0 16px 0;">
                                <tr>
                                    <td align="center" style="border-radius: 8px; background: ${primaryColor};">
                                        <a href="${esc(safeCtaUrl)}" target="_blank" style="font-size: 14px; font-weight: bold; color: #ffffff; text-decoration: none; padding: 12px 26px; display: inline-block;">
                                            ${esc(ctaText)} &rarr;
                                        </a>
                                    </td>
                                </tr>
                            </table>` : ''}

                            <!-- Signature officielle -->
                            <div style="margin-top: 32px; padding-top: 20px; border-top: 1px solid #f1f5f9; font-size: 12px; color: #64748b; line-height: 1.6;">
                                <strong style="color: ${darkColor};">Pôle Contrôle de Gestion & Vie Associative</strong><br>
                                Communauté de Communes Marches du Velay Rochebaron<br>
                                ZA La Borie 1, 9 rue de l'Épée, BP 7060, 43120 Monistrol-sur-Loire<br>
                                Tél. : 04 71 61 74 34 &bull; Courriel : contact@marchesduvelayrochebaron.fr
                            </div>
                        </td>
                    </tr>

                    <!-- Pied de page mentions légales & RGPD -->
                    <tr>
                        <td style="background: #f8fafc; padding: 14px 30px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5;">
                            ${noticeText || 'Cet avis est une notification officielle automatisée émise par la CCMVR dans le cadre de l\'instruction des conventions de subventions. Conformément au RGPD et à la loi Informatique et Libertés, vous disposez d\'un droit d\'accès et de rectification auprès de la collectivité.'}
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;
    },

    // =========================================================================
    // 1. VOTE EN CONSEIL COMMUNAUTAIRE & CONVENTION PRÊTE POUR SIGNATURE
    // =========================================================================
    async notifyDossierVotedCouncil({ dossier, structure, convention, montant, delibRef }) {
        const esc = (v) => this._esc(v);
        const recipientEmail = structure?.email_contact || dossier?.email_demandeur || 'contact@marchesduvelayrochebaron.fr';
        const nomAsso = structure?.nom_officiel || 'Association';
        const formattedMontant = window.CCMVR.FinanceEngine.formatCurrency(montant);
        const codeDossier = dossier.code_hex || dossier.id?.substring(0, 8);
        const anneeExercice = dossier?.annee || window.CCMVR.CONFIG.ANNEE_PAR_DEFAUT || new Date().getFullYear();
        const refDelib = delibRef || window.CCMVR.CONFIG.DELIBERATION_CADRE || `Délibération du Conseil Communautaire ${anneeExercice}`;

        const subject = `[CCMVR] Subvention adoptée en Conseil Communautaire — ${nomAsso} (${formattedMontant})`;
        const contentHtml = `
            <p style="font-size: 15px; color: #1e293b; margin-top: 0;">Madame, Monsieur le Président,</p>
            <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Nous avons le plaisir de vous informer que le <b>Conseil Communautaire de la Communauté de Communes Marches du Velay Rochebaron</b> 
                a officiellement adopté l'attribution de votre concours public pour l'exercice <b>${esc(anneeExercice)}</b>.
            </p>

            <div style="background: #f0fdfa; border-left: 4px solid #0f766e; padding: 18px; border-radius: 8px; margin: 20px 0;">
                <p style="margin: 0; font-size: 14px; font-weight: bold; color: #0f766e;">Décision officielle du Conseil Communautaire :</p>
                <ul style="margin: 10px 0 0 0; padding-left: 20px; font-size: 13px; color: #334155; line-height: 1.8;">
                    <li><b>Association bénéficiaire :</b> ${esc(nomAsso)}</li>
                    <li><b>Montant définitif voté :</b> <span style="font-size: 16px; font-weight: 800; color: #0f766e;">${esc(formattedMontant)}</span></li>
                    <li><b>Référence de délibération :</b> ${esc(refDelib)}</li>
                    <li><b>Acte contractuel :</b> Convention d'objectifs et de moyens ou avenant annuel</li>
                </ul>
            </div>

            <div style="background: #eff6ff; border: 1px solid #bfdbfe; padding: 14px 18px; border-radius: 6px; margin: 20px 0; font-size: 13px; color: #1e40af; line-height: 1.5;">
                ℹ️ <b>Prochaine étape — Finalisation et signature de la convention :</b><br>
                Votre convention est actuellement en cours de formalisation par le Pôle Métier compétent et de signature par Madame la Présidente de la CCMVR.<br>
                <b>Dès que les services auront validé son envoi officiel</b>, vous recevrez un courriel vous invitant à vous connecter pour procéder à sa signature électronique sécurisée (code OTP).
            </div>
        `;

        const html = this.buildEmailTemplate({
            badgeText: 'Voté en Conseil',
            title: 'Subvention Adoptée en Conseil',
            subtitle: `Délibération officielle de la CCMVR — ${nomAsso}`,
            contentHtml
        });

        return await this.sendEmail({
            to: recipientEmail,
            recipientName: nomAsso,
            subject,
            htmlContent: html
        });
    },

    // =========================================================================
    // 2. NOTIFICATION DE RETOUR DU CDG VERS LE PÔLE MÉTIER (RÉSERVES / RÉGULARISATION)
    // =========================================================================
    async notifyCdgReturnToPole({ dossier, pole, structure, montant, notes }) {
        const esc = (v) => this._esc(v);
        const poleEmail = pole?.email_referent || `${(pole?.code || 'pole').toLowerCase()}@ccmvr.fr`;
        const codeHex = dossier.code_hex || 'ACTE';
        const formattedMontant = montant ? window.CCMVR.FinanceEngine.formatCurrency(montant) : '';
        const nomAsso = structure?.nom_officiel || structure?.nom || 'Association';

        const subject = `[CCMVR] Réserves Contrôle de Gestion — Dossier #${codeHex} (${nomAsso})`;
        const contentHtml = `
            <p style="font-size: 15px; color: #1e293b; margin-top: 0;">Bonjour à l'équipe du <b>${esc(pole?.libelle || 'Pôle Métier')}</b>,</p>
            <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Le Contrôle de Gestion a examiné la demande de subvention <b>#${esc(codeHex)}</b> de l'association <b>${esc(nomAsso)}</b>${formattedMontant ? ` (${esc(formattedMontant)})` : ''} 
                et a émis des <b>réserves d'instruction</b> nécessitant une régularisation de votre part et/ou un retour vers l'association.
            </p>

            <div style="background: #fffbeb; border-left: 4px solid #f59e0b; padding: 16px; border-radius: 6px; margin: 20px 0;">
                <p style="margin: 0; font-size: 13px; font-weight: bold; color: #92400e;">Observations & Réserves du Contrôle de Gestion :</p>
                <p style="margin: 8px 0 0 0; font-size: 13px; color: #78350f; font-style: italic; white-space: pre-line;">« ${esc(notes || 'Veuillez réexaminer les pièces du dossier avec l\'association.')} »</p>
            </div>

            <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Le dossier est de nouveau disponible dans votre console d'instruction avec le statut <b>Réserves CDG</b>. Vous pouvez contacter l'association pour demander des compléments ou ajuster votre proposition.
            </p>
        `;

        const html = this.buildEmailTemplate({
            badgeText: '⚠️ Réserves CDG',
            title: 'Retour d\'Instruction du Contrôle de Gestion',
            subtitle: `Dossier #${codeHex} — ${nomAsso}`,
            contentHtml
        });

        return await this.sendEmail({
            to: poleEmail,
            recipientName: pole?.libelle || 'Pôle Métier',
            subject,
            htmlContent: html
        });
    },

    // =========================================================================
    // 9. CONVENTION VALIDÉE PAR LE PÔLE & OUVERTE À LA SIGNATURE ÉLECTRONIQUE
    // =========================================================================
    async notifyConventionReadyForSignature({ convention, structure, pole, montant }) {
        const esc = (v) => this._esc(v);
        const recipientEmail = structure?.email_contact || 'contact@marchesduvelayrochebaron.fr';
        const nomAsso = structure?.nom_officiel || 'Association';
        const codeHex = convention?.code_hex || 'ACTE';
        const formattedMontant = montant ? window.CCMVR.FinanceEngine.formatCurrency(montant) : '';
        const baseAppUrl = window.CCMVR.CONFIG.APP_BASE_URL || (window.location.origin + window.location.pathname.replace(/\/[^/]*$/, ''));
        const subject = `[CCMVR] Votre convention est validée & prête pour signature électronique — ${nomAsso}`;

        const contentHtml = `
            <p style="font-size: 15px; color: #1e293b; margin-top: 0;">Madame, Monsieur le Président,</p>
            <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Nous avons le plaisir de vous informer que votre convention de concours public <b>#${esc(codeHex)}</b> 
                a été formellement validée par le <b>Pôle ${esc(pole?.libelle || 'Instructeur')}</b> 
                et la <b>Présidence de la Communauté de Communes Marches du Velay Rochebaron</b> suite au vote du Conseil Communautaire.
            </p>

            <div style="background: #f0fdf4; border-left: 4px solid #16a34a; padding: 18px; border-radius: 8px; margin: 20px 0;">
                <p style="margin: 0; font-size: 14px; font-weight: bold; color: #166534;">Détails de l'acte juridique validé :</p>
                <ul style="margin: 10px 0 0 0; padding-left: 20px; font-size: 13px; color: #334155; line-height: 1.8;">
                    <li><b>Association bénéficiaire :</b> ${esc(nomAsso)}</li>
                    <li><b>Référence de l'acte :</b> #${esc(codeHex)}</li>
                    ${formattedMontant ? `<li><b>Montant du concours public :</b> <span style="font-size: 15px; font-weight: 800; color: #166534;">${esc(formattedMontant)}</span></li>` : ''}
                    <li><b>Statut :</b> Validé par le Pôle Métier & ouvert à votre signature électronique sécurisée (SES)</li>
                </ul>
            </div>

            <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Vous pouvez dès à présent vous connecter à votre espace extranet associatif pour consulter l'acte et apposer votre signature électronique en validant le code secret à 6 chiffres envoyé par e-mail.
            </p>

            <div style="text-align: center; margin: 30px 0;">
                <a href="${esc(baseAppUrl)}" style="background: #16a34a; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">
                    ✍️ Signer ma Convention en ligne →
                </a>
            </div>
        `;

        const html = this.buildEmailTemplate({
            badgeText: '✍️ Signature Électronique Requise',
            title: 'Convention Validée & Prête pour Signature',
            subtitle: `Convention #${codeHex} — ${nomAsso}`,
            contentHtml
        });

        return await this.sendEmail({
            to: recipientEmail,
            recipientName: nomAsso,
            subject,
            htmlContent: html
        });
    }
};
