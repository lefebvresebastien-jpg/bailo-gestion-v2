// ════════════════════════════════════════════════════════════════════
// Bailo — compte de DÉMONSTRATION (faux investisseur « Marc Durand »)
//
// Crée (ou remet à zéro) un compte démo complet sur les deux bases :
//   • Gestion  (nltuysmnxsomlhgvbtwz) : biens, lots, baux, loyers, quittances
//   • Chantier/Finance/Patrimoine/Bnb (hvkguyddmhqbvarujlyr) : chantiers,
//     jalons, artisans, devis/factures (PDF), dossier banquier, patrimoine,
//     location courte durée, abonnement « complet »
//
// Toutes les données sont INVENTÉES. Aucune donnée réelle d'un client ou
// du propriétaire de Bailo ne doit apparaître ici.
//
// Appel : POST /.netlify/functions/seed-demo avec le jeton Gestion d'un
// administrateur (Authorization: Bearer …). Rejouable : tout ce qui
// appartient au compte démo est effacé puis recréé.
// ════════════════════════════════════════════════════════════════════

const GESTION_URL = 'https://nltuysmnxsomlhgvbtwz.supabase.co';
const CHANTIER_URL = 'https://hvkguyddmhqbvarujlyr.supabase.co';
const G_KEY = process.env.SUPABASE_GESTION_SERVICE_KEY;
const C_KEY = process.env.SUPABASE_CHANTIER_SERVICE_KEY;

const DEMO_EMAIL = 'demo@bailo.pro';
const DEMO_PASSWORD = 'BailoDemo2026!';
// Comptes administrateurs Bailo (mêmes identifiants que le lien « Dashboard admin »)
const ADMIN_IDS = ['543d6b8b-8dac-4597-a63b-fd83e44bd9f9', 'd762ecb9-c06d-49b6-b058-f0aacfa7952c'];

const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };

// ── Petits utilitaires REST ─────────────────────────────────────────
async function call(base, key, method, path, body, extraHeaders) {
  const res = await fetch(base + path, {
    method,
    headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, extraHeaders || {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const txt = await res.text();
  let data; try { data = txt ? JSON.parse(txt) : null } catch (e) { data = txt }
  if (!res.ok) { const err = new Error(method + ' ' + path + ' → ' + res.status + ' ' + (data && (data.message || data.msg || data.error) || txt).toString().slice(0, 200)); err.status = res.status; throw err }
  return data;
}
const G = (m, p, b, h) => call(GESTION_URL, G_KEY, m, p, b, h);
const C = (m, p, b, h) => call(CHANTIER_URL, C_KEY, m, p, b, h);
const insert = (fn, table, rows) => fn('POST', '/rest/v1/' + table, rows, { Prefer: 'return=representation' });
// Effacement « au mieux » : une table ou colonne absente ne bloque pas la remise à zéro
async function softDelete(fn, path, log) { try { await fn('DELETE', path) } catch (e) { log.push('(ignoré) ' + e.message) } }

async function ensureUser(fn, nom) {
  const list = await fn('GET', '/auth/v1/admin/users?per_page=1000');
  const users = (list && list.users) || (Array.isArray(list) ? list : []);
  const found = users.find(u => (u.email || '').toLowerCase() === DEMO_EMAIL);
  if (found) {
    await fn('PUT', '/auth/v1/admin/users/' + found.id, { password: DEMO_PASSWORD, email_confirm: true });
    return found.id;
  }
  const created = await fn('POST', '/auth/v1/admin/users', {
    email: DEMO_EMAIL, password: DEMO_PASSWORD, email_confirm: true, user_metadata: { full_name: nom, demo: true }
  });
  return created.id;
}

// ── PDF minimal (une page, texte) pour les devis / factures de démo ──
function pdfEscape(s) { return String(s).replace(/[\\()]/g, m => '\\' + m).replace(/[^\x20-\x7E]/g, c => ({ 'é': '\\351', 'è': '\\350', 'ê': '\\352', 'à': '\\340', 'ç': '\\347', 'ô': '\\364', 'û': '\\373', 'î': '\\356', 'É': '\\311', '€': 'EUR', '—': '-', '’': "'" })[c] || '?') }
function makePdf(lines) {
  let y = 790, content = 'BT\n';
  lines.forEach((l, i) => {
    const size = i === 0 ? 18 : (l.startsWith('TOTAL') ? 13 : 11);
    content += '/F1 ' + size + ' Tf 1 0 0 1 56 ' + y + ' Tm (' + pdfEscape(l) + ') Tj\n';
    y -= i === 0 ? 34 : 20;
  });
  content += 'ET\n0.85 0.2 0.2 rg BT /F1 10 Tf 1 0 0 1 56 40 Tm (' + pdfEscape('DOCUMENT FICTIF - compte de demonstration Bailo') + ') Tj ET\n';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + Buffer.byteLength(content, 'latin1') + ' >>\nstream\n' + content + 'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n' });
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(out, 'latin1');
}
async function uploadPdf(path, buf, base, key) {
  base = base || CHANTIER_URL; key = key || C_KEY;
  const res = await fetch(base + '/storage/v1/object/documents/' + path, {
    method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/pdf', 'x-upsert': 'true' }, body: buf
  });
  if (!res.ok) throw new Error('upload ' + path + ' → ' + res.status + ' ' + (await res.text()).slice(0, 150));
}
// Préfixe horodaté = date du document (lu par Finance pour l'année fiscale)
const ts = (iso, n) => new Date(iso + 'T10:00:00Z').getTime() + (n || 0);
const months = (from, to) => { const r = []; let [y, m] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number); while (y < ty || (y === ty && m <= tm)) { r.push(y + '-' + String(m).padStart(2, '0')); m++; if (m > 12) { m = 1; y++ } } return r };
const uuid = () => require('crypto').randomUUID();

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: { ...cors, 'Access-Control-Allow-Headers': 'Content-Type, Authorization' } };
  const log = [];
  try {
    if (!G_KEY || !C_KEY) return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Clés service manquantes sur le site Netlify' }) };
    // Seul un administrateur connecté à Gestion peut lancer la (ré)initialisation
    const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
    const me = token ? await fetch(GESTION_URL + '/auth/v1/user', { headers: { apikey: G_KEY, Authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null) : null;
    if (!me || !ADMIN_IDS.includes(me.id)) return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Réservé à l\'administrateur Bailo' }) };

    // 1. Comptes démo dans les deux bases
    const [gid, cid] = await Promise.all([ensureUser(G, 'Marc Durand'), ensureUser(C, 'Marc Durand')]);

    // 2. Remise à zéro — Gestion
    const oldLeases = await G('GET', '/rest/v1/leases?select=id&bailleur_id=eq.' + gid);
    if (oldLeases.length) await softDelete(G, '/rest/v1/messages?lease_id=in.(' + oldLeases.map(l => l.id).join(',') + ')', log);
    for (const l of oldLeases) {
      try {
        const files = await G('POST', '/storage/v1/object/list/documents', { prefix: l.id, limit: 100 });
        if (files && files.length) await G('DELETE', '/storage/v1/object/documents', { prefixes: files.map(f => l.id + '/' + f.name) });
      } catch (e) { log.push('(ignoré) ' + e.message) }
    }
    await softDelete(G, '/rest/v1/leases?bailleur_id=eq.' + gid, log);
    const oldProps = await G('GET', '/rest/v1/properties?select=id&bailleur_id=eq.' + gid);
    if (oldProps.length) await softDelete(G, '/rest/v1/units?property_id=in.(' + oldProps.map(p => p.id).join(',') + ')', log);
    await softDelete(G, '/rest/v1/properties?bailleur_id=eq.' + gid, log);
    await softDelete(G, '/rest/v1/settings?bailleur_id=eq.' + gid, log);

    // 3. Remise à zéro — Chantier / Finance / Patrimoine / Bnb
    const oldCh = await C('GET', '/rest/v1/chantiers?select=id&user_id=eq.' + cid);
    for (const ch of oldCh) {
      try {
        const files = await C('POST', '/storage/v1/object/list/documents', { prefix: 'chantier-' + ch.id, limit: 200 });
        if (files && files.length) await C('DELETE', '/storage/v1/object/documents', { prefixes: files.map(f => 'chantier-' + ch.id + '/' + f.name) });
      } catch (e) { log.push('(ignoré) ' + e.message) }
    }
    if (oldCh.length) {
      const ids = oldCh.map(c => c.id).join(',');
      for (const t of ['jalons', 'artisans', 'rendez_vous_artisans', 'messages', 'documents']) await softDelete(C, '/rest/v1/' + t + '?chantier_id=in.(' + ids + ')', log);
    }
    await softDelete(C, '/rest/v1/chantiers?user_id=eq.' + cid, log);
    for (const t of ['finance_dossiers', 'patrimoine_details', 'patrimoine_profil', 'bnb_bookings', 'bnb_properties', 'bnb_settings'])
      await softDelete(C, '/rest/v1/' + t + '?user_id=eq.' + cid, log);
    await softDelete(C, '/rest/v1/quittances_sync?bailleur_id=eq.' + cid, log);

    // 4. Abonnement « complet » (tous les modules) — lu par check-plan et Finance
    await softDelete(C, '/rest/v1/subscriptions?user_id=eq.' + cid, log);
    await insert(C, 'subscriptions', [{ user_id: cid, email: DEMO_EMAIL, plan: 'complet', active: true, modules: ['gestion', 'chantier', 'finance', 'patrimoine', 'bnb'] }]);

    // ══ 5. GESTION ═════════════════════════════════════════════════════
    const [pJaures, pBethune] = await insert(G, 'properties', [
      { name: 'SCI DURAND PATRIMOINE', type: 'SCI', address: '18 rue Jean Jaurès', postal_code: '59500', city: 'DOUAI', description: JSON.stringify({ siret: '', buildingType: 'Immeuble', representative: 'Marc Durand' }), bailleur_id: gid, updated_at: new Date().toISOString() },
      { name: 'Maison Béthune', type: 'Particulier', address: '7 rue des Lilas', postal_code: '62400', city: 'BÉTHUNE', description: JSON.stringify({ siret: '', buildingType: 'Maison', representative: '' }), bailleur_id: gid, updated_at: new Date().toISOString() }
    ]);
    const units = await insert(G, 'units', [
      { property_id: pJaures.id, label: 'T2 — 1er étage', type: 'Appartement', surface: '48', floor: '1', furnished: false, description: '' },
      { property_id: pJaures.id, label: 'T3 — 2e étage', type: 'Appartement', surface: '67', floor: '2', furnished: false, description: '' },
      { property_id: pJaures.id, label: 'T1 — RDC', type: 'Appartement', surface: '31', floor: '0', furnished: false, description: '' },
      { property_id: pJaures.id, label: 'Studio — combles', type: 'Studio', surface: '24', floor: '3', furnished: false, description: 'En travaux' },
      { property_id: pBethune.id, label: 'Maison entière', type: 'Maison', surface: '95', floor: '', furnished: false, description: '' }
    ]);
    const [uT2, uT3, uT1, uStudio, uMaison] = units;
    const adrJ = '18 rue Jean Jaurès 59500 DOUAI', adrB = '7 rue des Lilas 62400 BÉTHUNE';
    const bail = (o) => ({
      id: uuid(), bailleur_id: gid, unit_id: o.unit, updated_at: new Date().toISOString(),
      data: Object.assign({ formData: {
        leaseLabel: o.nom + ' — ' + o.adr, leaseStatus: o.status || 'Actif', leaseType: 'Location vide',
        landlordName: o.sci ? 'SCI DURAND PATRIMOINE' : 'Marc Durand', landlordRepresentative: o.sci ? 'Marc Durand, gérant' : '',
        landlordAddress: '3 allée des Saules 59130 LAMBERSART', landlordEmail: DEMO_EMAIL,
        signatureCity: 'Douai', signatureDate: o.debut, effectiveDate: o.debut, propertyAddress: o.adr + (o.lot ? ' (' + o.lot + ')' : ''),
        surface: o.surface, rooms: o.pieces, dpeClass: o.dpe || 'D', keysCount: '2', heatingType: 'Individuel électrique', hotWaterType: 'Ballon électrique',
        tenantName: o.nom, tenantEmail: o.email, tenantPhone: '06 00 00 00 ' + o.tel,
        rent: String(o.loyer), charges: String(o.charges), deposit: String(o.loyer), rentDueDay: 'Le 1 de chaque mois',
        duration: '3 ans renouvelables par tacite reconduction', irlType: 'IRL', noticePeriodTenant: '3 mois', noticePeriodLandlord: '6 mois',
        clauseRentReview: 'on', clauseResolutory: 'on', clauseInsurance: 'on'
      } }, o.extra || {})
    });
    const leases = [
      bail({ unit: uT2.id, nom: 'MOREAU Camille', email: 'camille.moreau@example.com', tel: '01', adr: adrJ, lot: 'T2', sci: true, debut: '2024-09-01', loyer: 580, charges: 40, surface: '48', pieces: '2', dpe: 'D' }),
      bail({ unit: uT3.id, nom: 'LEFORT Thomas', email: 'thomas.lefort@example.com', tel: '02', adr: adrJ, lot: 'T3', sci: true, debut: '2023-03-15', loyer: 690, charges: 50, surface: '67', pieces: '3', dpe: 'C' }),
      bail({ unit: uT1.id, nom: 'GARNIER Inès', email: 'ines.garnier@example.com', tel: '03', adr: adrJ, lot: 'T1', sci: true, debut: '2026-04-01', loyer: 430, charges: 30, surface: '31', pieces: '1', dpe: 'E' }),
      bail({ unit: uStudio.id, nom: 'PETIT Lucas', email: 'lucas.petit@example.com', tel: '04', adr: adrJ, lot: 'Studio', sci: true, debut: '2022-10-01', loyer: 390, charges: 30, surface: '24', pieces: '1', dpe: 'F', status: 'Terminé', extra: { exitDate: '2026-02-28' } }),
      bail({ unit: uMaison.id, nom: 'ROUSSEL Antoine et Claire', email: 'famille.roussel@example.com', tel: '05', adr: adrB, sci: false, debut: '2022-06-01', loyer: 820, charges: 0, surface: '95', pieces: '4', dpe: 'D' })
    ];
    await insert(G, 'leases', leases);
    const [lCamille, lThomas, lInes, lLucas, lRoussel] = leases;

    // Loyers 2026 : tout est payé, sauf décembre pour Thomas (en attente) et Inès (retard)
    const status = {}, quittances = [], sync = [];
    const plan = [[lCamille, '2026-01'], [lThomas, '2026-01'], [lInes, '2026-04'], [lLucas, '2026-01', '2026-02'], [lRoussel, '2026-01']];
    plan.forEach(([l, from, to]) => {
      const f = l.data.formData;
      months(from, to || '2026-12').forEach(m => {
        const paye = !(m === '2026-12' && (l === lThomas || l === lInes));
        status[l.id + '_' + m] = paye ? 'paye' : 'attente';
        if (!paye) return;
        sync.push({ id: l.id + '_' + m, lease_id: l.id, bailleur_id: cid, tenant_name: f.tenantName, month: m, rent: Number(f.rent), charges: Number(f.charges) });
        if (m >= '2026-10') {
          const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(m + '-01T12:00:00'));
          quittances.push({ lease_id: l.id, sender: 'Bailleur', kind: 'Quittance', subject: 'Quittance de loyer — ' + label,
            body: '<div style="font-family:Arial,sans-serif"><h2>Quittance de loyer — ' + label + '</h2><p>Locataire : <b>' + f.tenantName + '</b><br>Logement : ' + f.propertyAddress + '</p><p>Loyer : ' + f.rent + ' €<br>Charges : ' + f.charges + ' €<br><b>Total : ' + (Number(f.rent) + Number(f.charges)) + ' €</b></p><p style="color:#b91c1c;font-size:12px">Document fictif — compte de démonstration Bailo</p></div>' });
        }
      });
    });
    quittances.push({ lease_id: lThomas.id, sender: 'Locataire', kind: 'Incident', subject: 'Radiateur de la chambre en panne', body: 'Bonjour, le radiateur de la chambre ne chauffe plus depuis hier soir. Pouvez-vous envoyer quelqu\'un ? Merci, Thomas' });
    quittances.push({ lease_id: lInes.id, sender: 'Bailleur', kind: 'Information', subject: 'Rappel loyer de décembre', body: 'Bonjour Inès, sauf erreur de ma part, le loyer de décembre n\'est pas encore arrivé. Pouvez-vous me tenir au courant ? Bonne journée, Marc Durand' });
    await insert(G, 'messages', quittances);

    // Pièces des locataires (page Documents) : PDF fictifs dans le stockage Gestion
    const pieces = [
      [lCamille, 'Assurance', 'Attestation assurance habitation 2026-2027', 'Locataire', ['ATTESTATION D ASSURANCE HABITATION', 'Assure : MOREAU Camille', 'Logement : T2, 18 rue Jean Jaures, 59500 Douai', 'Garanties : incendie, degats des eaux, responsabilite civile locative', 'Periode : du 01/09/2026 au 31/08/2027', 'Assureur : Assurances Exemple (fictif)']],
      [lThomas, 'Assurance', 'Attestation assurance habitation 2026', 'Locataire', ['ATTESTATION D ASSURANCE HABITATION', 'Assure : LEFORT Thomas', 'Logement : T3, 18 rue Jean Jaures, 59500 Douai', 'Periode : du 15/03/2026 au 14/03/2027', 'Assureur : Mutuelle Exemple (fictif)']],
      [lInes, 'Caution', 'Acte de cautionnement — M. Garnier', 'Bailleur', ['ACTE DE CAUTIONNEMENT SOLIDAIRE', 'Caution : M. Philippe Garnier (pere de la locataire)', 'Locataire : GARNIER Ines', 'Logement : T1, 18 rue Jean Jaures, 59500 Douai', 'Loyer : 430 EUR + 30 EUR de charges par mois', 'Duree : duree du bail et ses renouvellements']],
      [lInes, 'EDL', 'État des lieux d\'entrée — T1', 'Bailleur', ['ETAT DES LIEUX D ENTREE', 'Logement : T1, 18 rue Jean Jaures, 59500 Douai', 'Date : 01/04/2026', 'Sejour : bon etat, peinture refaite', 'Cuisine : bon etat, plaques et hotte fonctionnelles', 'Salle d eau : bon etat', 'Compteur electricite : 012345 kWh']],
      [lRoussel, 'Contrat', 'Bail signé — maison Béthune', 'Bailleur', ['CONTRAT DE LOCATION - LOGEMENT VIDE', 'Bailleur : Marc Durand', 'Locataires : ROUSSEL Antoine et Claire', 'Logement : maison, 7 rue des Lilas, 62400 Bethune', 'Loyer : 820 EUR par mois', 'Prise d effet : 01/06/2022, duree 3 ans renouvelable']]
    ];
    const docRows = [];
    for (const [l, type, titre, sender, lines] of pieces) {
      const path = l.id + '/' + Date.now() + '_' + titre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_') + '.pdf';
      try {
        await uploadPdf(path, makePdf(lines), GESTION_URL, G_KEY);
        docRows.push({ lease_id: l.id, sender, kind: 'Document', subject: type, body: titre, file_name: titre + '.pdf', file_type: 'application/pdf',
          file_data: GESTION_URL + '/storage/v1/object/public/documents/' + path, status: 'traité', replies: [] });
      } catch (e) { log.push('pièce locataire : ' + e.message) }
    }
    if (docRows.length) { try { await insert(G, 'messages', docRows) } catch (e) { log.push('pièces : ' + e.message) } }
    await insert(G, 'settings', [
      { bailleur_id: gid, key: 'loyers_status', value: JSON.stringify(status) },
      { bailleur_id: gid, key: 'landlord_profile', value: JSON.stringify({ name: 'Marc Durand', company: 'SCI DURAND PATRIMOINE', address: '3 allée des Saules 59130 LAMBERSART', email: DEMO_EMAIL, phone: '06 00 00 00 00' }) }
    ]);
    // ══ 6. FINANCE : loyers encaissés (Récap fiscal) ═══════════════════
    await insert(C, 'quittances_sync', sync);

    // ══ 7. CHANTIER ════════════════════════════════════════════════════
    const [chStudio, chSdb] = await insert(C, 'chantiers', [
      { nom: 'Douai — rénovation du studio (combles)', description: 'Remise à neuf du studio libéré en février : électricité, plomberie, isolation, sols, peinture.', avancement: 33, statut: 'en-cours', livraison: 'Mars 2027', user_id: cid },
      { nom: 'Béthune — salle de bain', description: 'Remplacement baignoire par douche italienne, faïence, VMC.', avancement: 100, statut: 'en-cours', livraison: 'Octobre 2026', user_id: cid }
    ]);
    await insert(C, 'jalons', [
      { chantier_id: chStudio.id, titre: 'Démolition / curage', date_prevue: '2026-10-05', statut: 'done', metier: 'general', ordre: 0 },
      { chantier_id: chStudio.id, titre: 'Électricité', date_prevue: '2026-11-10', statut: 'done', metier: 'electricite', ordre: 1 },
      { chantier_id: chStudio.id, titre: 'Plomberie', date_prevue: '2026-12-18', statut: 'progress', metier: 'plomberie', ordre: 2 },
      { chantier_id: chStudio.id, titre: 'Plâtrerie / isolation', date_prevue: '2027-01-20', statut: 'todo', metier: 'plaquisterie', ordre: 3 },
      { chantier_id: chStudio.id, titre: 'Sols', date_prevue: '2027-02-10', statut: 'todo', metier: 'carrelage', ordre: 4 },
      { chantier_id: chStudio.id, titre: 'Peinture / finitions (moi-même)', date_prevue: '2027-03-01', statut: 'todo', metier: 'peinture', ordre: 5 },
      { chantier_id: chSdb.id, titre: 'Dépose baignoire', date_prevue: '2026-09-14', statut: 'done', metier: 'plomberie', ordre: 0 },
      { chantier_id: chSdb.id, titre: 'Douche italienne + faïence', date_prevue: '2026-09-28', statut: 'done', metier: 'plomberie', ordre: 1 },
      { chantier_id: chSdb.id, titre: 'VMC', date_prevue: '2026-10-05', statut: 'done', metier: 'electricite', ordre: 2 }
    ]);
    try {
      await insert(C, 'artisans', [
        { chantier_id: chStudio.id, nom: 'Élec Services Nord', email: 'contact@elec-nord.example.com', metier: 'electricite' },
        { chantier_id: chStudio.id, nom: 'Plomberie Duval', email: 'duval.plomberie@example.com', metier: 'plomberie' },
        { chantier_id: chStudio.id, nom: 'Plâtrerie Martin', email: 'platrerie.martin@example.com', metier: 'plaquisterie' },
        { chantier_id: chSdb.id, nom: 'Plomberie Duval', email: 'duval.plomberie@example.com', metier: 'plomberie' }
      ]);
    } catch (e) { log.push('artisans : ' + e.message) }

    // Devis et factures (PDF fictifs) — nom : {date}_{type}_{métier}_{montant}_{fournisseur}.pdf
    const docs = [
      [chStudio, '2026-09-20', 'devis', 'electricite', 6840, 'Elec_Services_Nord', ['DEVIS - Elec Services Nord', 'Client : SCI DURAND PATRIMOINE', 'Chantier : studio combles, 18 rue Jean Jaures, Douai', 'Mise aux normes tableau, circuits, prises, eclairage', 'Montant HT : 5 700,00 EUR', 'TVA 20 % : 1 140,00 EUR', 'TOTAL TTC : 6 840,00 EUR']],
      [chStudio, '2026-09-22', 'devis', 'plaquisterie', 4950, 'Platrerie_Martin', ['DEVIS - Platrerie Martin', 'Client : SCI DURAND PATRIMOINE', 'Isolation rampants + doublage placo, 38 m2', 'Montant HT : 4 500,00 EUR', 'TVA 10 % : 450,00 EUR', 'TOTAL TTC : 4 950,00 EUR']],
      [chStudio, '2026-09-25', 'devis', 'plomberie', 3300, 'Plomberie_Duval', ['DEVIS - Plomberie Duval', 'Client : SCI DURAND PATRIMOINE', 'Salle d eau : douche, lavabo, WC, chauffe-eau 100 L', 'Montant HT : 3 000,00 EUR', 'TVA 10 % : 300,00 EUR', 'TOTAL TTC : 3 300,00 EUR']],
      [chStudio, '2026-10-02', 'facture', 'general', 412.6, 'Leroy_Merlin', ['FACTURE - Leroy Merlin', 'Sacs gravats, bache, outillage de demolition', 'TOTAL TTC : 412,60 EUR']],
      [chStudio, '2026-11-14', 'facture', 'electricite', 6840, 'Elec_Services_Nord', ['FACTURE - Elec Services Nord', 'Travaux d electricite termines (devis du 20/09/2026)', 'Montant HT : 5 700,00 EUR', 'TVA 20 % : 1 140,00 EUR', 'TOTAL TTC : 6 840,00 EUR']],
      [chStudio, '2026-12-08', 'facture', 'plomberie', 990, 'Plomberie_Duval_acompte', ['FACTURE D ACOMPTE (30 %) - Plomberie Duval', 'Acompte sur devis du 25/09/2026', 'TOTAL TTC : 990,00 EUR']],
      [chSdb, '2026-08-30', 'devis', 'plomberie', 3850, 'Plomberie_Duval', ['DEVIS - Plomberie Duval', 'Client : Marc Durand', 'Salle de bain : douche italienne, faience, VMC', 'TOTAL TTC : 3 850,00 EUR']],
      [chSdb, '2026-10-06', 'facture', 'plomberie', 3980, 'Plomberie_Duval', ['FACTURE - Plomberie Duval', 'Salle de bain terminee (+ remplacement siphon de sol)', 'TOTAL TTC : 3 980,00 EUR']]
    ];
    await Promise.all(docs.map(([ch, d, type, metier, montant, four, lines], i) =>
      uploadPdf('chantier-' + ch.id + '/' + ts(d, i) + '_' + type + '_' + metier + '_' + montant + '_' + four + '.pdf', makePdf(lines))
        .catch(e => log.push('document : ' + e.message))));

    // ══ 8. FINANCE : dossier banquier (projet d'achat) ══════════════════
    const dossier = {
      'b-nom': 'Marc Durand', 'b-dob': '1981-05-12', 'b-situation': 'CDI', 'b-anciennete': '12', 'b-revenus': '3200', 'b-autres-revenus': '1764', 'b-charges': '2740', 'b-epargne': '25000',
      'b-nom2': 'Julie Durand', 'b-dob2': '1983-09-03', 'b-situation2': 'Fonctionnaire', 'b-revenus2': '2100', 'b-charges2': '0', 'b-lien': 'Conjoint(e)',
      'b-patrimoine': '1015000', 'b-encours': '412000', 'b-apport': '60000', 'b-origine-apport': 'Épargne personnelle',
      'b-adresse': '25 rue Victor Hugo 59500 DOUAI', 'b-type-bien': 'Immeuble', 'b-surface': '240', 'b-annee': '1930',
      'b-prix-achat': '210000', 'b-prix-bien': '210000', 'b-frais-notaire': '16800', 'b-frais-agence': '0', 'b-budget-travaux': '38000', 'b-loyer': '2150',
      'b-description': 'Immeuble de 4 logements (2 T2, 1 T3, 1 studio), 3 loués, 1 à rénover. Proche gare et centre-ville.',
      'b-montant': '204800', 'b-duree': '20', 'b-taux': '3.6', 'b-type-pret': 'Amortissable classique', 'b-assurance-emprunt': '0.3',
      'b-charges-loc': '120', 'b-taxe-fonciere': '1900', 'b-charges-copro': '0', 'b-assurance-pno': '600', 'b-gestion-loc': '0', 'b-vacance': '5'
    };
    await insert(C, 'finance_dossiers', [{ user_id: cid, dossier_id: 'default', label: 'Immeuble Victor Hugo — Douai', data: dossier, updated_at: new Date().toISOString() }]);

    // ══ 9. PATRIMOINE ══════════════════════════════════════════════════
    await insert(C, 'patrimoine_profil', [{ user_id: cid, salaire: 5300, autre_revenu: 0 }]);
    const pat = [
      { user_id: cid, property_id: pJaures.id, nom: 'SCI DURAND PATRIMOINE', adresse: '18 rue Jean Jaurès, 59500, DOUAI', type: 'sci', valeur_achat: 260000, valeur_estimee: 315000, annee_achat: 2019, credit: 1150, tf: 210, assurance: 45, charges: 60, duree_credit_restante: 13, banque_nom: 'Banque Exemple', updated_at: new Date().toISOString() },
      { user_id: cid, property_id: pBethune.id, nom: 'Maison Béthune', adresse: '7 rue des Lilas, 62400, BÉTHUNE', type: 'perso', valeur_achat: 118000, valeur_estimee: 160000, annee_achat: 2017, credit: 610, tf: 85, assurance: 22, charges: 0, duree_credit_restante: 10, banque_nom: 'Banque Exemple', updated_at: new Date().toISOString() },
      { user_id: cid, property_id: null, nom: 'Résidence principale', adresse: '3 allée des Saules, 59130 Lambersart', type: 'rp', valeur_achat: 285000, valeur_estimee: 340000, annee_achat: 2015, credit: 980, tf: 120, assurance: 40, charges: 0, duree_credit_restante: 9, updated_at: new Date().toISOString() }
    ];
    try { await insert(C, 'patrimoine_details', pat) }
    catch (e) { // colonne optionnelle absente : on réessaie sans banque_nom
      log.push('patrimoine : ' + e.message);
      await insert(C, 'patrimoine_details', pat.map(p => { const q = Object.assign({}, p); delete q.banque_nom; return q }));
    }

    // ══ 10. BNB ════════════════════════════════════════════════════════
    try {
      await insert(C, 'bnb_settings', [{ user_id: cid, nom: 'Marc Durand', email: DEMO_EMAIL, adresse: '3 allée des Saules 59130 LAMBERSART', tel: '06 00 00 00 00', regime: 'micro' }]);
      const [gite] = await insert(C, 'bnb_properties', [{
        user_id: cid, nom: 'Gîte de la Baie', adresse: '12 rue de la Digue, 62930 Wimereux', type: 'maison', capacite: 6, chambres: 3, prix_nuit: 135,
        classement: '3', num_declaration: 'DEMO-62893-000123', description: 'Maison de pêcheur rénovée à 200 m de la plage, jardin clos, 3 chambres.',
        code_cle: '0000', loc_cle: 'Boîte à clés à gauche de la porte', acces: 'Parking gratuit dans la rue', maps_url: '',
        bons_plans_resto: 'Le Bistrot de la Digue (fictif)', bons_plans_activites: 'Balade au cap, char à voile', infos_pratiques: 'Wifi : BailoDemo / mot de passe : demo2026', photos: []
      }]);
      const resa = (nom, arr, dep, montant, nb, plat, statut, depot, dstat) => ({
        user_id: cid, bailleur_nom: 'Marc Durand', bailleur_email: DEMO_EMAIL, bien_id: gite.id, guest_nom: nom, guest_email: nom.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com', guest_tel: '',
        arrivee: arr, depart: dep, montant, nb_voyageurs: nb, plateforme: plat, statut, notes: '', taxe_taux: 0.9, depot_garantie: depot, depot_statut: dstat,
        docs_recus: JSON.stringify({ piece: true, contrat: true, acompte: true, assurance: statut !== 'confirmee' }), token_voyageur: uuid()
      });
      await insert(C, 'bnb_bookings', [
        resa('Famille Lambert', '2026-07-04', '2026-07-11', 945, 5, 'airbnb', 'terminee', 300, 'restitue'),
        resa('Sophie Marchand', '2026-07-18', '2026-07-25', 1050, 4, 'direct', 'terminee', 300, 'restitue'),
        resa('Groupe Vasseur', '2026-08-08', '2026-08-15', 1120, 6, 'booking', 'terminee', 400, 'restitue'),
        resa('Julien Caron', '2026-10-23', '2026-10-27', 480, 2, 'airbnb', 'terminee', 200, 'en_attente'),
        resa('Famille Dubois', '2027-02-14', '2027-02-21', 910, 4, 'direct', 'confirmee', 300, 'en_attente')
      ]);
    } catch (e) { log.push('bnb : ' + e.message) }

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, email: DEMO_EMAIL, password: DEMO_PASSWORD, notes: log }) };
  } catch (e) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: e.message, notes: log }) };
  }
};
