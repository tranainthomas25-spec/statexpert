// Robot GitHub de La Stat de l'Expert : range dans data/ les joueurs de foot (ESPN)
// et les feuilles de match de basket (EuroLeague, LNB, ACB, BBL), lus ensuite par l'appli.
import fs from 'node:fs';
const pause = ms => new Promise(r => setTimeout(r, ms));
const lire = f => { try { return JSON.parse(fs.readFileSync(`data/${f}.json`, 'utf8')); } catch (e) { return null; } };
fs.mkdirSync('data', { recursive: true });
const now = Date.now(), JOUR = 864e5;
const an = new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1;
async function txt(u, ok404) {
  for (let k = 0; k < 3; k++) {
    await pause(250);
    try {
      const r = await fetch(u, { headers: { 'accept-language': 'fr,en;q=0.8', 'user-agent': 'Mozilla/5.0 (compatible; StatExpert/1.0; +https://github.com/tranainthomas25-spec/statexpert)' }, signal: AbortSignal.timeout(40000) });
      if (r.ok) return await r.text();
      if ([400, 404].includes(r.status) && ok404) return null;
      if ([401, 403].includes(r.status)) throw new Error('refus ' + r.status);
      console.log('HTTP', r.status, u);
    } catch (e) { if (/refus/.test(e.message)) throw e; console.log('erreur', e.message, u); }
    await pause(4000);
  }
  throw new Error('abandon ' + u);
}
const js = async u => JSON.parse(await txt(u));
const r1 = v => Math.round(v * 10) / 10, i0 = v => Math.round(+v || 0);

/* ---------- Basket ---------- */
// tm : équipes ; m : matchs [id, date, dom, ext, 'pre'|'post', score, score] ; p : joueurs, g = [match, extérieur, min, pts, reb, pas, 3pts]
const neuf = () => ({ an, tm: {}, m: [], p: {}, fait: [] });
function ajoute(o, id, n, tm, img, ligne) {
  const P = o.p[id] ||= { g: [] };
  P.n = n; P.tm = tm; if (img) P.i = img;
  if (!P.g.some(x => x[0] === ligne[0])) P.g.push(ligne);
}
const propre = n => { const c = x => (x || '').toLowerCase().replace(/(^|[\s'’.-])\p{L}/gu, m => m.toUpperCase()); const [a, b] = n.split(', '); return b ? c(b) + ' ' + c(a) : c(a); };

async function el(o) {
  const B = `https://api-live.euroleague.net/v2/competitions/E/seasons/E${an}/games`;
  o.m = (await js(B)).data.map(x => {
    for (const s of [x.local, x.road]) o.tm[s.club.code] = { ab: s.club.tvCode || s.club.code, n: s.club.abbreviatedName || s.club.name, l: s.club.images?.crest };
    return [String(x.gameCode), x.utcDate, x.local.club.code, x.road.club.code, x.played ? 'post' : 'pre', x.local.score, x.road.score];
  });
  for (const m of o.m.filter(m => m[4] === 'post' && !o.fait.includes(m[0]))) {
    const s = await js(`${B}/${m[0]}/stats`);
    [s.local, s.road].forEach((t, k) => (t.players || []).forEach(({ player: p, stats: v }) => {
      if (!v.timePlayed) return;
      ajoute(o, p.person.code, propre(p.person.name), p.club.code, p.images?.headshot, [m[0], k, i0(v.timePlayed / 60), v.points, v.totalRebounds, v.assistances, v.fieldGoalsMade3]);
    }));
    o.fait.push(m[0]);
  }
}
async function lnb(o) {
  const B = 'https://embed-api.eui.connect.sportradar.com/v1/embed/12/';
  const s0 = (await js(B + 'fixtures')).data.seasons.seasons || [];
  const s = s0.find(x => new RegExp(`^Betclic .LITE ${an}$`, 'i').test(x.nameLocal || ''))?.seasonId || (an === 2026 && '4e3b2f66-6a4c-11f1-a5ad-25baed35874f');
  if (!s) throw new Error('saison introuvable');
  o.m = [];
  for (const sub of ['RESULTS', 'FIXTURES']) (await js(`${B}fixtures?seasonId=${s}&sub=${sub}`)).data.fixtures.forEach(x => {
    const h = x.competitors.find(c => c.isHome), a = x.competitors.find(c => !c.isHome); if (!h || !a) return;
    for (const c of [h, a]) o.tm[c.entityId] = { ab: c.code, n: c.name, l: c.logo };
    o.m.push([x.fixtureId, x.startTimeUTC + 'Z', h.entityId, a.entityId, sub === 'RESULTS' && h.score != null ? 'post' : 'pre', i0(h.score), i0(a.score)]);
  });
  for (const m of o.m.filter(m => m[4] === 'post' && !o.fait.includes(m[0]))) {
    const d = (await js(`${B}fixture_detail?fixtureId=${m[0]}`)).data.statistics?.data?.base; if (!d) continue;
    for (const c of ['home', 'away']) (d[c]?.persons || []).forEach(g => (g.rows || []).forEach(r => {
      const v = r.statistics || {}, t = String(v.minutes || '').match(/PT(?:(\d+)M)?(?:([\d.]+)S)?/), min = t ? (+t[1] || 0) + (+t[2] || 0) / 60 : 0;
      if (!r.personId || min <= 0) return;
      ajoute(o, r.personId, r.personName, r.entityId, r.personImage, [m[0], r.entityId === m[3] ? 1 : 0, i0(min), i0(v.points), i0(v.rebounds), i0(v.assists), i0(v.pointsThreeMade)]);
    }));
    o.fait.push(m[0]);
  }
}
const rsc = h => [...h.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/gs)].map(x => JSON.parse(x[1])).join('');
function tableau(s, cle) { // extrait le tableau JSON qui suit "cle":
  for (let i = s.indexOf(`"${cle}":[{`); i >= 0; i = s.indexOf(`"${cle}":[{`, i + 5)) {
    let k = i + cle.length + 3, n = 0, q = false; const d = k;
    for (; k < s.length; k++) { const c = s[k]; if (q) { if (c === '\\') k++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === '[' || c === '{') n++; else if (c === ']' || c === '}') { if (!--n) break; } }
    try { return JSON.parse(s.slice(d, k + 1)); } catch (e) { }
  }
  return null;
}
async function acb(o) {
  const A = 'https://acb.com', h = await txt(A + '/es/liga/calendario'), s = rsc(h), T = tableau(s, 'teams');
  if (!T) throw new Error('calendrier illisible');
  T.forEach(t => o.tm[t.id] = { ab: t.abbreviatedName, n: t.shortName, l: t.logo });
  const vus = new Set(); o.m = [];
  for (const x of s.matchAll(/"id":(\d+),"homeTeam":"\$[^"]*teams:(\d+)","awayTeam":"\$[^"]*teams:(\d+)","homeTeamScore":(\d+|null),"awayTeamScore":(\d+|null),"startDateTime":"([^"]+)","matchStatus":"([^"]+)"/g)) {
    if (vus.has(x[1]) || !T[x[2]] || !T[x[3]]) continue; vus.add(x[1]);
    const fini = +x[4] > 0 && x[7] !== 'NOT_STARTED' && Date.parse(x[6]) < now - 2.2 * 36e5;
    o.m.push([x[1], x[6], String(T[x[2]].id), String(T[x[3]].id), fini ? 'post' : 'pre', +x[4] || 0, +x[5] || 0]);
  }
  const M = Object.fromEntries(o.m.map(m => [m[0], m])), nv = o.m.filter(m => m[4] === 'post' && !o.fait.includes(m[0]));
  const aFaire = new Set(nv.flatMap(m => [m[2], m[3]])), lus = new Set();
  const eq = [...new Set(h.match(/\/es\/liga\/equipos\/[a-z0-9-]+-\d+/g) || [])];
  for (const u of eq) {
    const t = T.find(t => String(t.clubId) === u.split('-').pop()); if (!t || !aFaire.has(String(t.id))) continue;
    const L = [...new Set((await txt(`${A}${u}/plantilla`)).match(/\/es\/liga\/jugadores\/[a-z0-9-]+-\d+/g) || [])];
    for (const j of L) {
      const id = j.split('-').pop(); if (lus.has(id)) continue; lus.add(id);
      const p = await txt(`${A}${j}/partidos`, true); if (!p) continue;
      const n = (p.match(/<title>Partidos (.*?) \|/) || [])[1]; if (!n) continue;
      (tableau(rsc(p), 'matches') || []).forEach(x => {
        const m = M[x.id], v = x.stats; if (!m || !v || !v.timePlayed || /^0?0:00/.test(v.timePlayed)) return;
        ajoute(o, id, n.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&'), String(t.id), null, [m[0], x.isSelectedLocal ? 0 : 1, parseInt(v.timePlayed, 10), i0(v.points), i0(v.rebounds), i0(v.assists), i0(v.threePointersMade)]);
      });
    }
  }
  // un match n'est classé « fait » que si des lignes de joueurs sont arrivées
  const avec = new Set(Object.values(o.p).flatMap(p => p.g.map(g => g[0])));
  nv.forEach(m => { if (avec.has(m[0])) o.fait.push(m[0]); });
}
async function bbl(o) {
  const A = 'https://www.easycredit-bbl.de';
  const page = async id => { const h = await txt(`${A}/spiele/${id}`, true), x = h && h.match(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s); return x ? JSON.parse(x[1]).props.pageProps : null; };
  const M = new Map(o.m.map(m => [m[0], m]));
  async function un(id) {
    const p = await page(id), g = p?.initialGameData; if (!g?.homeTeam || !g.guestTeam) return false;
    if (g.competition !== 'BBL' || g.seasonId !== an) return g.seasonId === an;
    for (const t of [g.homeTeam, g.guestTeam]) o.tm[t.teamId] = { ab: t.tlc, n: t.name, l: t.logoUrl };
    const fini = g.gameProgress === 'E' && g.result?.homeTeamFinalScore > 0;
    M.set(String(id), [String(id), g.scheduledTime, g.homeTeam.teamId, g.guestTeam.teamId, fini ? 'post' : 'pre', g.result?.homeTeamFinalScore || 0, g.result?.guestTeamFinalScore || 0]);
    if (!fini || o.fait.includes(String(id))) return true;
    let nb = 0;
    [p.initialGameStats?.homeTeam, p.initialGameStats?.guestTeam].forEach((t, k) => {
      let L = null, best = 0;
      (function w(x) { if (!x || typeof x !== 'object') return; if (Array.isArray(x) && x[0]?.seasonPlayer && 'totalRebounds' in x[0]) { const s = x.reduce((a, y) => a + (y.secondsPlayed || 0), 0); if (s > best) { best = s; L = x; } } Object.values(x).forEach(w); })(t);
      (L || []).forEach(v => { if (!v.secondsPlayed) return; const q = v.seasonPlayer; nb++;
        ajoute(o, q.id, `${q.firstName} ${q.lastName}`, v.seasonTeam?.teamId || (k ? g.guestTeam : g.homeTeam).teamId, q.imageUrl, [String(id), k, i0(v.secondsPlayed / 60), v.points, v.totalRebounds, v.assists, v.threePointShotsMade]); });
    });
    if (nb) o.fait.push(String(id));
    return true;
  }
  if (!o.scan || now - o.scan > 7 * JOUR) {
    const ids = [...new Set((await txt(A + '/')).match(/\/spiele\/\d+/g) || [])].map(x => +x.slice(8)); if (!ids.length) throw new Error('aucun match');
    const connus = [...M.keys()].map(Number), bas = Math.min(...ids, ...connus), haut = Math.max(...ids, ...connus);
    for (let i = bas; i <= haut; i++) if (M.get(String(i))?.[4] !== 'post' || !o.fait.includes(String(i))) await un(i);
    for (const d of [-1, 1]) for (let i = d < 0 ? bas - 1 : haut + 1, rate = 0; rate < 12; i += d) rate = await un(i) ? 0 : rate + 1;
    o.scan = now;
  } else for (const m of [...M.values()]) if (!o.fait.includes(m[0]) && Date.parse(m[1]) < now + 6 * JOUR) await un(m[0]);
  o.m = [...M.values()];
}
const choix = (process.env.QUOI || '').split(',').filter(Boolean), veut = k => !choix.length || choix.includes(k);
let ratés = 0;
for (const [k, f] of [['el', el], ['lnb', lnb], ['acb', acb], ['bbl', bbl]]) {
  if (!veut(k)) continue;
  let o = lire(k); if (!o || o.an !== an) o = neuf();
  try {
    await f(o); o.m.sort((a, b) => a[1] < b[1] ? -1 : 1); o.t = now;
    fs.writeFileSync(`data/${k}.json`, JSON.stringify(o));
    console.log(k, Object.keys(o.tm).length, 'équipes', o.m.length, 'matchs', o.m.filter(m => m[4] === 'post').length, 'joués', o.fait.length, 'lus', Object.keys(o.p).length, 'joueurs');
    const ex = Object.values(o.p).sort((a, b) => b.g.reduce((s, g) => s + g[3], 0) - a.g.reduce((s, g) => s + g[3], 0))[0]; console.log('  meilleur total', JSON.stringify(ex)?.slice(0, 400));
  } catch (e) { ratés++; console.log('ÉCHEC', k, e.stack); }
}

/* ---------- Foot ---------- */
if (veut('foot')) try {
  const E = 'https://site.api.espn.com/apis/site/v2/sports/soccer/', LG = ['eng.1', 'fra.1', 'esp.1', 'ger.1', 'ita.1', 'uefa.champions'];
  const o = { t: now, tm: {}, def: {}, p: {}, m: [] };
  for (const lg of LG) {
    const en = []; (function w(n) { if (!n) return; if (n.standings?.entries) en.push(...n.standings.entries); (n.children || []).forEach(w); })(await js(`https://site.api.espn.com/apis/v2/sports/soccer/${lg}/standings`));
    o.def[lg] = {};
    en.forEach(e => { const v = {}; e.stats.forEach(s => v[s.name] = s.value); const id = String(e.team.id); o.def[lg][id] = [v.pointsAgainst || 0, v.gamesPlayed || 0];
      const t = o.tm[id] ||= { ab: e.team.abbreviation, n: e.team.shortDisplayName || e.team.displayName, l: e.team.logos?.[0]?.href, lg }; if (lg === 'uefa.champions') t.cl = 1; });
    const d = new Date();
    for (const mo of [0, 1]) {
      const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + mo, 1)), j = await js(`${E}${lg}/scoreboard?dates=${x.getUTCFullYear()}${String(x.getUTCMonth() + 1).padStart(2, '0')}&limit=400`);
      (j.events || []).forEach(e => { const t = Date.parse(e.date); if (t < now - 3 * JOUR || t > now + 25 * JOUR) return; const c = e.competitions[0].competitors, s = h => String(c.find(y => y.homeAway === h).team.id);
        o.m.push([String(e.id), e.date, s('home'), s('away'), lg]); });
    }
  }
  for (const [id, t] of Object.entries(o.tm)) {
    let j; try { j = await js(`${E}${t.lg}/teams/${id}/roster`); } catch (e) { console.log('effectif manquant', t.n); continue; }
    (j.athletes || []).forEach(a => {
      const pos = (a.position?.abbreviation || '')[0] || 'M'; if (pos === 'G') return;
      const v = {}; (a.statistics?.splits?.categories || []).forEach(c => (c.stats || []).forEach(s => v[s.name] = s.value)); if (!v.appearances) return;
      o.p[a.id] = { n: a.displayName, tm: id, pos, ap: v.appearances, si: v.subIns || 0, g: v.totalGoals || 0, a: v.goalAssists || 0, so: v.shotsOnTarget || 0, sh: v.totalShots || 0, ...(a.injuries?.length ? { b: 1 } : {}) };
    });
  }
  o.m.sort((a, b) => a[1] < b[1] ? -1 : 1);
  if (Object.keys(o.p).length < 1000) throw new Error('trop peu de joueurs : ' + Object.keys(o.p).length);
  fs.writeFileSync('data/foot.json', JSON.stringify(o));
  console.log('foot', Object.keys(o.tm).length, 'équipes', Object.keys(o.p).length, 'joueurs', o.m.length, 'matchs', JSON.stringify(Object.values(o.p).sort((a, b) => b.g - a.g).slice(0, 3)));
} catch (e) { ratés++; console.log('ÉCHEC foot', e.stack); }
console.log(ratés ? ratés + ' source(s) en échec' : 'tout est à jour');
