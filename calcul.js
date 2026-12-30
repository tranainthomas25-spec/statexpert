/* La Stat de l'Expert · calcul des chances.
   On estime la moyenne attendue du joueur, on la corrige (adversaire, lieu, absents),
   puis une loi binomiale négative donne la chance d'atteindre chaque ligne. */
(function (root) {
  "use strict";
  const DEMI = 18; // un match vieux de 18 matchs compte deux fois moins
  // phi : dispersion habituelle (variance / moyenne) ; adv : poids de la défense adverse
  const STATS = {
    nba: {
      pts: { n: "Points", c: "PTS", phi: 2.2, adv: .8, f: g => g.pts },
      reb: { n: "Rebonds", c: "REB", phi: 1.35, adv: .3, f: g => g.reb },
      ast: { n: "Passes", c: "PAS", phi: 1.3, adv: .6, f: g => g.ast },
      tpm: { n: "3 points", c: "3PTS", phi: 1.15, adv: .6, f: g => g.tpm },
      pra: { n: "Pts + Reb + Pas", c: "PRP", phi: 2.2, adv: .7, f: g => g.pts + g.reb + g.ast }
    },
    nhl: {
      sog: { n: "Tirs", c: "TIRS", phi: 1.2, adv: .25, f: g => g.sog },
      p: { n: "Points", c: "PTS", phi: 1.15, adv: .8, f: g => g.g + g.a },
      g: { n: "Buts", c: "BUTS", phi: 1.05, adv: .8, f: g => g.g },
      a: { n: "Passes", c: "PAS", phi: 1.1, adv: .8, f: g => g.a }
    },
    foot: {
      but: { n: "Buteur", l: "Marque au moins un but", f: g => g.g },
      pas: { n: "Passe D", l: "Fait au moins une passe décisive", f: g => g.a },
      dec: { n: "Décisif", l: "But ou passe décisive", f: g => g.g + g.a }
    }
  };
  // Basket européen : matchs plus courts et temps de jeu plus irrégulier, réglé sur les matchs réels de 2026-27
  STATS.bask = Object.fromEntries(Object.entries(STATS.nba).map(([k, v]) => [k, { ...v, phi: { pts: 3.6, reb: 1.45, ast: 1.4, tpm: 1.15, pra: 3.8 }[k] }]));
  /* Foot : les buts sont rares, donc on mélange les buts marqués avec les tirs (cadrés ou non),
     et on rapproche du niveau habituel du poste quand le joueur a peu de matchs. */
  const POSTE = { F: [.30, .13], M: [.11, .12], D: [.04, .06] }, BANC = .3;
  function foot(games, stat, ctx) {
    const [pb, pp] = POSTE[ctx.pos] || POSTE.M; let sw = 0, sw2 = 0, b = 0, a = 0;
    games.forEach((g, i) => { const w = Math.pow(.5, i / DEMI) * (g.prev ? .5 : 1); sw += w; sw2 += w * w; b += w * (.5 * g.g + .5 * (.22 * g.so + .035 * g.sh)); a += w * g.a; });
    if (!sw) return null;
    const lb = (b + pb * 4) / (sw + 4), la = (a + pp * 8) / (sw + 8), brut = stat === "but" ? lb : stat === "pas" ? la : lb + la;
    const f = { adv: ctx.adv ? clip(ctx.adv, .65, 1.4) : 1, lieu: ctx.dom == null ? 1 : ctx.dom ? 1.1 : .9, abs: 1, tit: 1 };
    // compo connue : un titulaire joue plus longtemps que sa moyenne, un remplaçant beaucoup moins
    if (ctx.compo != null && ctx.tit != null) f.tit = (ctx.compo ? 1 : BANC) / (ctx.tit + BANC * (1 - ctx.tit));
    const m = brut * f.adv * f.lieu * f.tit;
    return { m, brut, f, neff: sw * sw / sw2, p: l => auMoins(m, 1.02, l) };
  }
  const clip = (x, a, b) => Math.min(b, Math.max(a, x));

  // chance d'avoir au moins `ligne`
  function auMoins(m, phi, ligne) {
    if (ligne <= 0) return 1;
    m = Math.max(m, .01); phi = Math.max(phi, 1.02);
    const r = m / (phi - 1), q = 1 - 1 / phi;
    let p = Math.pow(1 / phi, r), s = p;
    for (let k = 1; k < ligne; k++) { p *= (k - 1 + r) / k * q; s += p; }
    return clip(1 - s, 0, 1);
  }
  // matchs du plus récent au plus ancien ; g.prev = saison précédente
  function base(games, sp, stat) {
    const S = STATS[sp][stat];
    let sw = 0, sw2 = 0, sx = 0;
    const L = games.map((g, i) => { const w = Math.pow(.5, i / DEMI) * (g.prev ? .5 : 1), x = S.f(g); sw += w; sw2 += w * w; sx += w * x; return [w, x]; });
    if (!sw) return null;
    const m = sx / sw, neff = sw * sw / sw2;
    const v = L.reduce((s, [w, x]) => s + w * (x - m) * (x - m), 0) / sw * (neff > 1.5 ? neff / (neff - 1) : 1);
    const phi = clip((v / Math.max(m, .05) * neff + S.phi * 12) / (neff + 12), 1.02, 5);
    return { m, phi: phi * (1 + 1 / neff), neff };
  }
  // ctx : { adv: buts/points encaissés par l'adversaire / moyenne ligue, dom: true|false|null, abs: [{pts,reb,ast,part}] }
  function facteurs(sp, stat, ctx) {
    const S = STATS[sp][stat], o = { adv: 1, lieu: 1, abs: 1 };
    if (!ctx) return o;
    if (ctx.adv) o.adv = clip(1 + S.adv * (ctx.adv - 1), .88, 1.12);
    if (ctx.dom != null) { const h = { nba: .01, bask: .02 }[sp] || .03; o.lieu = ctx.dom ? 1 + h : 1 - h; }
    // Coéquipier absent : une partie de ses tirs/rebonds/passes est redistribuée,
    // seulement pour la part des matchs récents où il jouait (sinon c'est déjà dans la moyenne).
    if (sp === "nba") {
      let b = 0;
      (ctx.abs || []).forEach(x => {
        const P = .45 * x.pts / (114 - x.pts), R = .45 * x.reb / (44 - x.reb), A = .35 * x.ast / (27 - x.ast);
        b += x.part * ({ pts: P, reb: R, ast: A, tpm: .7 * P, pra: .65 * P + .2 * R + .15 * A })[stat];
      });
      o.abs = 1 + Math.min(b, .18);
    }
    return o;
  }
  function chances(games, sp, stat, ctx) {
    if (sp === "foot") return foot(games, stat, ctx || {});
    const b = base(games, sp, stat); if (!b) return null;
    const f = facteurs(sp, stat, ctx), m = b.m * f.adv * f.lieu * f.abs;
    return { m, brut: b.m, f, neff: b.neff, p: l => auMoins(m, b.phi, l) };
  }
  root.CALC = { STATS, auMoins, base, facteurs, chances };
})(typeof window !== "undefined" ? window : globalThis);
