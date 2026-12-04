// Règles du jeu pures (sans THREE ni DOM), testées sous Node : node --test tests/
// Script classique, pas un module ES : un import local casserait l'ouverture en file://
var Rules = {
  // #31 : tout le jeu va GAME_SPEED fois plus vite, mêmes proportions. Vitesses × GAME_SPEED, accélérations × GAME_SPEED²
  // (même distance de freinage en mètres, temps pour atteindre la vitesse max ÷ GAME_SPEED comme tout le reste)
  GAME_SPEED: 1.25,
  // Fare d'un Ride : 10 $ + 0,08 $ par mètre de rue + 1 $ par virage, × facteur d'argent du Tier
  fare(distance, turns, tierFactor = 1) { return Math.round((10 + distance * 0.08 + turns) * tierFactor); },
  // Tip : jusqu'à 50 % du Fare, proportionnel au remplissage de la barre à la dépose ; comfort > 1 : la barre se vide moins vite
  tip(fare, timeLeft, timeAllot, comfort = 1) {
    const full = Math.max(0, 1 - (1 - timeLeft / timeAllot) / comfort);
    return Math.round(fare * 0.5 * full);
  },
  // temps alloué à un Ride (s) : distance par les rues / (10,5 m/s × GAME_SPEED) + 2 s par virage (÷ GAME_SPEED aussi), × Tier, × resserrement du Run
  rideTime(distance, turns, tierFactor = 1, tightening = 1) { return (distance / (10.5 * Rules.GAME_SPEED) + turns * 2 / Rules.GAME_SPEED) * tierFactor * tightening; },
  // secondes ajoutées au Ride time (avant Tier et resserrement) selon l'écart entre le cap du taxi à la montée et la
  // direction du premier tronçon : demi-tour (> 135°) +6 s, de travers (45° à 135°) +3 s, dans le bon sens 0 ; ÷ GAME_SPEED
  // comme les secondes par virage de rideTime
  headingBonus(taxiHeading, legHeading) {
    const d = Math.abs(Math.atan2(Math.sin(taxiHeading - legHeading), Math.cos(taxiHeading - legHeading)));
    return (d > Math.PI * 3 / 4 ? 6 : d >= Math.PI / 4 ? 3 : 0) / Rules.GAME_SPEED;
  },
  // resserrement du chrono au fil du Run : 1 pendant les 5 premiers Rides, puis −1 % par Ride terminé, plancher 0,7
  runTightening(rides) { return Math.max(0.7, 1 - Math.max(0, rides - 5) / 100); },
  // nœuds du plus court chemin, de la source à `end`, depuis le tableau `prev` de Dijkstra (-1 = source)
  routeNodes(prev, end) {
    const path = [end];
    while (prev[path[path.length - 1]] >= 0) path.push(prev[path[path.length - 1]]);
    return path.reverse();
  },
  // virages d'un trajet [[x,z], …] : changements de direction de plus de 45° (segments nuls ignorés)
  countTurns(pts) {
    let turns = 0, px = 0, pz = 0, pl = 0;
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], l = Math.hypot(dx, dz);
      if (l < 1e-6) continue;
      if (pl && (px * dx + pz * dz) / (pl * l) < Math.SQRT1_2) turns++;   // cos 45°
      px = dx; pz = dz; pl = l;
    }
    return turns;
  },

  // Damage (%) infligés à chaque Part touchée selon la vitesse d'impact (km/h), interpolée entre repères
  // (rien sous 5 km/h : frôler un mur au pas ne casse rien) ; au-delà du dernier repère, même pente.
  // Repères en km/h × GAME_SPEED : un choc à la vitesse max coûte toujours autant
  impactDamage(kmh) {
    kmh /= Rules.GAME_SPEED;
    const P = [[5, 0], [10, 5], [40, 25], [60, 50]];
    if (kmh <= P[0][0]) return 0;
    let i = 1;
    while (i < P.length - 1 && kmh > P[i][0]) i++;
    const [x0, y0] = P[i - 1], [x1, y1] = P[i];
    return y0 + (kmh - x0) * (y1 - y0) / (x1 - x0);
  },

  // côté du taxi touché : 'front' | 'rear' | 'side'. (dx, dz) va du centre du taxi vers le point d'impact
  // (ou dans la direction du choc) ; avant du taxi = (sin cap, cos cap) ; hw/hl = demi-largeur/longueur.
  // Le rayon sort par l'avant/l'arrière si |avant|/hl >= |côté|/hw (les coins comptent pour l'avant/l'arrière)
  impactSide(dx, dz, heading, hw, hl) {
    const fwd = dx * Math.sin(heading) + dz * Math.cos(heading);
    const lat = dx * Math.cos(heading) - dz * Math.sin(heading);
    if (Math.abs(fwd) / hl >= Math.abs(lat) / hw) return fwd > 0 ? 'front' : 'rear';
    return 'side';
  },

  // demi-encombrement d'un rectangle (hw, hl) tourné de dh par rapport à un observateur :
  // [en travers, dans l'axe] de l'observateur. Un taxi en travers de la voie est large de hl, pas de hw
  extents(hw, hl, dh) {
    const c = Math.abs(Math.cos(dh)), s = Math.abs(Math.sin(dh));
    return [hw * c + hl * s, hl * c + hw * s];
  },

  // Parts touchées par un choc selon le côté ; la carrosserie (Body) prend tous les coups
  HIT_PARTS: { front: ['engine', 'body'], side: ['steering', 'body'], rear: ['brakes', 'body'] },

  // Damage adoucies (taxi-rush) : chaque choc n'inflige que la moitié de impactDamage aux Parts, pour que le Run ne
  // s'arrête pas après deux accrochages. impactDamage garde sa courbe (crashTimeLoss, barre de temps, n'est pas adouci)
  DAMAGE_SOFTEN: 0.5,
  // nouvel état des Damage (% par Part, plafonné à 100) après un choc de ce côté à cette vitesse (km/h) ;
  // scale < 1 : carrosserie renforcée (upgradeEffects().damage)
  // noEngine : Vehicle sans Part Engine (charrette à âne, #23)
  hit(damage, side, kmh, scale = 1, noEngine = false) {
    const d = { ...damage }, amount = Rules.impactDamage(kmh) * scale * Rules.DAMAGE_SOFTEN;
    for (const p of Rules.HIT_PARTS[side]) if (!(noEngine && p === 'engine')) d[p] = Math.min(100, d[p] + amount);
    return d;
  },

  // le Run s'arrête dès qu'une Part est à 100 %
  wrecked(damage) { return Object.values(damage).some(v => v >= 100); },
  // à partir de 65 % de Damage sur une Part, le HUD demande d'aller au Garage
  GARAGE_WARN: 65,
  needsGarage(damage) { return Object.values(damage).some(v => v >= Rules.GARAGE_WARN); },

  // Damage du Run suivant (#25) : rien n'est réparé en fin de Run, mais une Part à 100 % repart à 90 %
  // (relu depuis la sauvegarde : une valeur absente ou invalide compte pour 0)
  PARTS: ['engine', 'steering', 'brakes', 'body'],
  carryDamage(damage) {
    const d = {};
    for (const p of Rules.PARTS) {
      const v = Number.isFinite(damage?.[p]) && damage[p] > 0 ? damage[p] : 0;
      d[p] = v >= 100 ? 90 : v;
    }
    return d;
  },
  // Damage à la fin du Run : tomber dans l'oued noie le moteur (Engine à 100 %), s'il y en a un
  runEndDamage(damage, reason, noEngine = false) { return reason === 'water' && !noEngine ? { ...damage, engine: 100 } : damage; },

  // couleur d'une Part sur le HUD
  damageColor(pct) { return pct < 40 ? 'green' : pct < 75 ? 'yellow' : 'red'; },

  // #27 : effet de chaque Part sur la conduite à 100 % de Damage (proportionnel en dessous). Body : aucun effet sur la conduite, visuel seulement (bosses et fumée), cf. Part dans GLOSSARY.
  // speed/accel (Engine), brake/reverse (Brakes) : perte relative ; pull : braquage permanent vers la droite (fraction du volant), dès 40 % (jaune)
  // En rouge (≥ 75 %) s'ajoutent : coupures moteur (cutPerSec par seconde, cutTime s), braquage parasite ±wobble à vitesse,
  // ±brakePull au freinage
  DAMAGE_FX: { speed: 0.4, accel: 0.5, pull: 0.25, brake: 0.6, reverse: 0.5, cutPerSec: 0.35, cutTime: 0.6, wobble: 0.5, brakePull: 0.6 },

  // multiplicateurs de conduite (1 = neuf) et braquage parasite permanent (< 0 : vers la droite)
  damageDrive(d) {
    const fx = Rules.DAMAGE_FX, e = d.engine / 100, b = d.brakes / 100;
    return { speed: 1 - fx.speed * e, accel: 1 - fx.accel * e, brake: 1 - fx.brake * b, reverse: 1 - fx.reverse * b, pull: d.steering >= 40 ? -fx.pull * d.steering / 100 : 0 };   // pas de tirage en vert : on ne sent que ce que le HUD signale
  },
  // effets aléatoires du rouge ; r : tirage dans [0, 1) (Math.random() en jeu)
  // durée de coupure moteur qui commence pendant ce pas de dt secondes (0 : pas de coupure)
  powerCut(engine, r, dt) { return engine >= 75 && r < Rules.DAMAGE_FX.cutPerSec * dt ? Rules.DAMAGE_FX.cutTime : 0; },
  // braquage parasite de la direction (à multiplier par la vitesse relative)
  wobble(steering, r) { return steering >= 75 ? (r * 2 - 1) * Rules.DAMAGE_FX.wobble : 0; },
  // braquage parasite au freinage, côté tiré à chaque coup de frein
  brakePull(brakes, r) { return brakes >= 75 ? (r < 0.5 ? -1 : 1) * Rules.DAMAGE_FX.brakePull : 0; },
  // lignes d'alerte du HUD : une par Part à ≥ 40 % (Body n'en a pas)
  damageWarnings(d) {
    const red = p => d[p] >= 75, out = [];
    const add = (part, text) => d[part] >= 40 && out.push({ part, color: Rules.damageColor(d[part]), text });
    add('engine', `Vitesse max −${Math.round(Rules.DAMAGE_FX.speed * d.engine)} %${red('engine') ? ', coupures' : ''}`);
    add('steering', `La direction tire${red('steering') ? ' et vibre' : ''}`);
    add('brakes', `Freinage et marche arrière plus faibles${red('brakes') ? ', tire au freinage' : ''}`);
    return out;
  },

  // taxi qui touche un piéton (vitesse en m/s, < 0 en marche arrière) ; seuils × GAME_SPEED
  pedHit(speed) {
    if (speed > 15 / 3.6 * Rules.GAME_SPEED) return 'gameOver';
    return Math.abs(speed) > 1.5 * Rules.GAME_SPEED ? 'bump' : null;
  },

  // un piéton ne s'engage sur la chaussée que si le taxi (à dist m) peut s'arrêter avec 1,5 s de marge
  mayStartCrossing(dist, speed, brake) {
    const v = Math.abs(speed);
    return dist > v * v / (2 * brake) + v * 1.5;
  },

  // Near miss (#24) contre une voiture ou un piéton, une image après l'autre. state : null, 'close' (à hauteur, tout près,
  // assez vite), 'pay' (dépassé sans contact : à payer, une fois), 'spent' (payé ou touché, jusqu'à 5 m de distance).
  // gap : jour sur le côté (m) ; along : distance au-delà de l'avant/l'arrière du taxi (m, <= 0 : à hauteur) ;
  // speed en m/s, marche avant au-dessus de 35 km/h × GAME_SPEED ; touched : contact pendant cette image
  nearMiss(state, gap, along, speed, touched) {
    if (touched) return 'spent';
    if (state === 'pay' || state === 'spent') return gap > 5 || along > 5 ? null : 'spent';
    if (along <= 0 && gap > 0 && gap < 1.2 && speed > 35 / 3.6 * Rules.GAME_SPEED) return 'close';
    return state === 'close' ? (along > 0 ? 'pay' : 'close') : null;
  },
  // bonus ajouté au Tip par un Near miss : 1 $ par 10 km/h (de référence, vitesse ÷ GAME_SPEED)
  nearMissTip(speed) { return Math.round(Math.abs(speed) * 3.6 / Rules.GAME_SPEED / 10); },

  // caméra de vitesse (#24, rien ne change dans les règles) : de 20 km/h à la vitesse max (17 m/s, × GAME_SPEED),
  // le champ passe de 65° à 77°, la caméra descend de 0,8 m et les traits de vitesse apparaissent (0 à 1)
  speedCam(speed) {
    const lo = 20 / 3.6 * Rules.GAME_SPEED, hi = 17 * Rules.GAME_SPEED;
    const k = Math.min(1, Math.max(0, (Math.abs(speed) - lo) / (hi - lo)));
    return { fov: 65 + 12 * k, drop: 0.8 * k, streaks: k };
  },

  // réactions des Clients (#24) : r = valeur aléatoire injectée dans [0, 1)
  CLIENT_LINES: {
    cheer: ['Yallah, plus vite !', 'Waouh, quel chauffeur !', 'Bravo, ça passe !', 'Comme au rallye !'],
    complain: ['Doucement, enfin !', 'Aïe ! Mon dos…', 'On veut arriver vivants !', 'Tu conduis un taxi ou un tracteur ?'],
    giveUp: ['Tant pis, je marche.', 'J\'ai attendu assez !', 'Je prends le bus.'],
  },
  clientLine(kind, r) { const l = Rules.CLIENT_LINES[kind]; return l[Math.min(l.length - 1, Math.floor(r * l.length))]; },

  // un piéton n'apparaît jamais à moins de 60 m du taxi ni sous les yeux du joueur
  spawnAllowed(dist, inView) { return dist >= 60 && !inView; },

  // sauvegarde entre les Runs : JSON brut (ou null) -> { bank, stars, upgrades: { id: niveau }, best }
  // legacyBest = ancienne clé du record, relue pour que les joueurs gardent leur meilleur score
  readSave(raw, legacyBest) {
    let s;
    try { s = JSON.parse(raw); } catch { s = null; }
    s = s && typeof s === 'object' ? s : {};
    const num = v => (Number.isFinite(v) && v > 0 ? v : 0);
    const upgrades = s.upgrades && typeof s.upgrades === 'object' && !Array.isArray(s.upgrades) ? s.upgrades : {};
    const best = Math.max(num(s.best), num(Number(legacyBest)));
    // #23 : vehicles = Vehicles à soi (le tuk-tuk toujours), damage = { id: Damage par Part }. Sauvegarde d'avant #23
    // (sans vehicles) : déjà de la progression -> le petit taxi en plus, conduit, avec l'ancien champ damage
    let vehicles, vehicle, damage;
    if (Array.isArray(s.vehicles)) {
      vehicles = [...new Set(['tuktuk', ...s.vehicles.filter(id => Rules.VEHICLES[id])])];
      vehicle = s.vehicle; damage = s.damage;
    } else {
      const played = num(s.bank) || num(s.stars) || best || Object.keys(upgrades).length || Rules.PARTS.some(p => num(s.damage?.[p]));
      vehicles = played ? ['tuktuk', 'taxi'] : ['tuktuk'];
      vehicle = 'taxi'; damage = { taxi: s.damage };
    }
    return {
      bank: num(s.bank),
      stars: num(s.stars),
      upgrades,
      best,
      vehicles,
      vehicle: vehicles.includes(vehicle) ? vehicle : 'tuktuk',
      damage: Object.fromEntries(vehicles.map(id => [id, Rules.carryDamage(damage?.[id])])),
    };
  },

  // fin de Run : le Score (argent gagné pendant le Run) devient le best Score s'il le dépasse ;
  // la Bank gagne 5 % d'intérêts (arrondis au $ inférieur, #28) ; l'argent en poche non déposé à la Bank est perdu
  BANK_INTEREST: 0.05,
  endRun(save, score) {
    return { ...save, bank: save.bank + Math.floor(save.bank * Rules.BANK_INTEREST), best: Math.max(save.best, score) };
  },

  // Bank (#19) : dépôt d'une partie de l'argent en poche (arrondi au $, borné à ce qu'on a) -> { save, cash }
  deposit(save, cash, amount) {
    const a = Math.min(cash, Math.max(0, Math.round(amount)));
    return { save: { ...save, bank: save.bank + a }, cash: cash - a };
  },
  // Garage (#28) : dépense `cost` $ avec l'argent en poche d'abord, puis la Bank pour le reste (cost <= cash + bank) -> { save, cash }
  pay(save, cash, cost) {
    const fromCash = Math.min(cash, cost);
    return { save: { ...save, bank: save.bank - (cost - fromCash) }, cash: cash - fromCash };
  },

  // lieux répartis dans la ville (Garages, Bank) : complète `chosen` jusqu'à n lieux en prenant à chaque fois
  // le point de `spots` ({x, z}) le plus loin des lieux déjà choisis
  spreadOut(spots, chosen, n) {
    const out = chosen.length ? [...chosen] : spots.slice(0, 1);
    while (out.length < n) {
      let best = null, bd = -1;
      for (const s of spots) {
        const d = Math.min(...out.map(o => Math.hypot(o.x - s.x, o.z - s.z)));
        if (d > bd) { bd = d; best = s; }
      }
      out.push(best);
    }
    return out;
  },

  // barre de temps d'un client : ne file qu'une fois à bord (aller le chercher n'est pas chronométré)
  // secondes retirées à la barre de chaque Client à bord par un choc de `damage` % (Rules.impactDamage × carrosserie)
  crashTimeLoss(damage) { return damage / 5; },

  tickRideTime(timeLeft, dt, aboard) { return aboard ? Math.max(0, timeLeft - dt) : timeLeft; },

  // Tier d'un Ride : × temps alloué (Rules.rideTime) et × Fare (Rules.fare)
  TIERS: {
    green: { time: 1.25, fare: 1 },
    yellow: { time: 1.0, fare: 1.5 },
    red: { time: 0.9, fare: 2.5 },
    shiny: { time: 0.75, fare: 10 },
  },
  // chances de chaque Tier, les mêmes pendant tout le Run ; shinyBoost : Radio (upgradeEffects().shiny), pris sur le green
  tierOdds(shinyBoost = 1) {
    const shiny = 0.01 * shinyBoost;
    return { green: 0.34 - shiny, yellow: 0.33, red: 0.33, shiny };
  },
  // tire le Tier d'un nouveau Client, r ∈ [0, 1) au hasard
  rollTier(r, shinyBoost = 1) {
    const o = Rules.tierOdds(shinyBoost);
    for (const k of ['shiny', 'red', 'yellow']) if ((r -= o[k]) < 0) return k;
    return 'green';
  },

  // délai (s) avant le prochain Client en attente sur la carte : 2 à 8 attendent à la fois, r ∈ [0, 1] au hasard ;
  // more > 1 : Radio (upgradeEffects().clients), ces bornes × more
  clientSpawnDelay(waiting, r = Math.random(), more = 1) {
    waiting /= more;
    if (waiting >= 8) return Infinity;
    if (waiting < 2) return 0;
    return 10 + r * (waiting < 4 ? 5 : 30);
  },

  // patience d'un Client en attente (#24) : 90 s (shiny 45 s) ; -> part de patience restante, de 1 à 0 (0 : il s'en va)
  patienceLeft(waited, tier) { return Math.max(0, 1 - waited / (tier === 'shiny' ? 45 : 90)); },

  // Garage : réparer une Part coûte perPct $ par % (arrondi au $ supérieur), payé avec l'argent en poche puis la Bank (#28) ;
  // s'ils ne suffisent pas, la Part est réparée d'autant que l'argent le permet. -> { damage, save, cash }
  repair(damage, part, save, cash, perPct = 1) {
    const spent = Math.min(cash + save.bank, Math.ceil(damage[part] * perPct));
    return { damage: { ...damage, [part]: Math.max(0, damage[part] - spent / perPct) }, ...Rules.pay(save, cash, spent) };
  },

  // catalogue des Upgrades (ordre = ordre d'affichage au Garage) : save.upgrades[id] = nombre de niveaux achetés.
  // Chaque niveau : nom affiché, prix en $ (argent en poche, au Garage), Stars dépensées (niveaux du haut). Prix à régler en jouant.
  // Effets : upgradeEffects ci-dessous ; nav : #8 ; seats : Carpool (#11) ; dispatch : clients/shiny ci-dessous.
  UPGRADES: {
    nav: { name: 'Navigation', levels: [{ name: 'GPS', cost: 150 }, { name: 'Flèche', cost: 400, stars: 3 }] },
    seats: { name: 'Places', levels: [{ name: '2 clients', cost: 300 }, { name: '3 clients', cost: 800 }] },
    engine: { name: 'Moteur', levels: [{ name: 'Niveau 1', cost: 200 }, { name: 'Niveau 2', cost: 500 }, { name: 'Niveau 3', cost: 1000, stars: 5 }] },
    tires: { name: 'Pneus', levels: [{ name: 'Niveau 1', cost: 150 }, { name: 'Niveau 2', cost: 400 }, { name: 'Niveau 3', cost: 900, stars: 5 }] },
    body: { name: 'Carrosserie renforcée', levels: [{ name: 'Niveau 1', cost: 200 }, { name: 'Niveau 2', cost: 500 }, { name: 'Niveau 3', cost: 1000, stars: 5 }] },
    comfort: { name: 'Confort', levels: [{ name: 'Climatisation', cost: 200 }, { name: 'Sièges', cost: 500 }] },
    // Radio : allume la radio du taxi (musique, R / T) et fait venir plus de Clients (et de shiny)
    dispatch: { name: 'Radio', levels: [{ name: 'Niveau 1', cost: 250 }, { name: 'Niveau 2', cost: 600 }] },
    mechanic: { name: 'Remise mécanicien', levels: [{ name: '−20 %', cost: 150 }, { name: '−40 %', cost: 400 }] },
    horn: { name: 'Klaxon fou', levels: [{ name: 'Klaxon fou', cost: 250 }] },
    // requires : id d'un autre Upgrade dont il faut au moins le niveau 1 (Rules.buyUpgrade)
    traffic: { name: 'Trafic', requires: 'nav', levels: [{ name: 'Voitures sur la minimap', cost: 200 }] },
    sand: { name: 'Raccourcis sable', requires: 'nav', levels: [{ name: 'GPS hors route', cost: 350 }] },
  },

  // Vehicles (#23) : vendus au Garage, gardés pour toujours (save.vehicles), save.vehicle = celui qu'on conduit.
  // price $ ; stars : Stars à avoir (pas dépensées) ; speed : × vitesse max ; seats : places max (l'Upgrade Places y monte) ;
  // damage : × Damage par choc ; twist : texte du Garage. Particularités : tilt (penche dans les virages serrés),
  // noEngine (pas de Part Engine), offroad (× sa vitesse sur route dans le sable : chameau 1, âne 0,75 ; Rules.topSpeed), balk (refuse parfois d'avancer, Rules.balk),
  // spit (crache sur les piétons au lieu de les renverser), jingle (klaxon = musique), siren (klaxon toujours Klaxon fou),
  // grip (× braquage), tip / fare (× Tip / Fare). Valeurs provisoires, réglées avec #25
  VEHICLES: {
    tuktuk: { name: 'Tuk-tuk', price: 0, speed: 0.8, seats: 2, damage: 1.2, tilt: true, twist: 'Penche dans les virages serrés' },
    taxi: { name: 'Petit taxi', price: 1500, speed: 1, seats: 3, damage: 1 },
    grandTaxi: { name: 'Grand taxi', price: 4000, speed: 0.95, seats: 4, damage: 0.8, twist: 'Vieille berline' },
    donkey: { name: 'Charrette à âne', price: 300, speed: 0.5, seats: 2, damage: 0.5, noEngine: true, offroad: 0.75, balk: true,
      twist: 'Pas de moteur, passe dans le sable, refuse parfois d\'avancer' },
    moped: { name: 'Mobylette à side-car', price: 800, speed: 1.15, seats: 1, damage: 1.8 },
    camel: { name: 'Chameau', price: 2000, speed: 0.7, seats: 2, damage: 0.6, offroad: 1, spit: true,
      twist: 'Pleine vitesse dans le sable, crache sur les piétons' },
    minibus: { name: 'Vieux minibus', price: 5000, speed: 0.75, seats: 6, damage: 0.7, twist: 'Large : frotte dans les ruelles' },
    iceCream: { name: 'Camion de glaces', price: 3000, speed: 0.85, seats: 2, damage: 1, jingle: true, tip: 1.3, twist: 'Musique, Tip +30 %' },
    ambulance: { name: 'Ambulance retraitée', price: 6000, speed: 1.05, seats: 2, damage: 1, siren: true, twist: 'Sirène : toujours le Klaxon fou' },
    rally: { name: 'Voiture de rallye', price: 8000, stars: 10, speed: 1.25, seats: 1, damage: 1.3, grip: 1.3, twist: 'Meilleure adhérence' },
    trolley: { name: 'Caddie motorisé', price: 50, speed: 0.6, seats: 1, damage: 2, fare: 1.5, twist: 'Fare +50 % (les Clients filment)' },
  },
  // achat d'un Vehicle au Garage, payé en poche puis à la Bank (Rules.pay) ; il devient celui qu'on conduit, neuf
  // -> { save, cash }, ou null (inconnu, déjà à soi, argent ou Stars insuffisants)
  buyVehicle(save, id, cash) {
    const v = Rules.VEHICLES[id];
    if (!v || save.vehicles.includes(id) || cash + save.bank < v.price || save.stars < (v.stars || 0)) return null;
    const p = Rules.pay(save, cash, v.price);
    return { save: { ...p.save, vehicles: [...save.vehicles, id], vehicle: id, damage: { ...save.damage, [id]: Rules.carryDamage() } }, cash: p.cash };
  },
  // conduire un Vehicle à soi (au Garage), avec ses propres Damage -> nouvelle sauvegarde, ou null s'il n'est pas à soi
  driveVehicle(save, id) { return save.vehicles.includes(id) ? { ...save, vehicle: id } : null; },
  // effets de conduite du Vehicle conduit : upgradeEffects × ses stats, + ses particularités (voir VEHICLES)
  vehicleEffects(upgrades, id) {
    const v = Rules.VEHICLES[id] || Rules.VEHICLES.tuktuk, fx = Rules.upgradeEffects(upgrades);
    return { ...fx, speed: fx.speed * v.speed, grip: fx.grip * (v.grip || 1), damage: fx.damage * v.damage,
      seats: Math.min(fx.seats, v.seats), tip: v.tip || 1, fare: v.fare || 1,
      tilt: !!v.tilt, noEngine: !!v.noEngine, offroad: v.offroad || 0, balk: !!v.balk, spit: !!v.spit, jingle: !!v.jingle, siren: !!v.siren };
  },
  // argent d'une dépose -> { fare, tip } : Fare (Rules.fare) avec le Carpool (others Clients encore à bord) × fare du Vehicle ;
  // Tip de la barre (Rules.tip, confort) + nearTip (Near miss du Ride), le tout × tip du Vehicle. fx : vehicleEffects
  dropPay(baseFare, others, timeLeft, timeAllot, fx, nearTip = 0) {
    const fare = Math.round(Rules.carpoolFare(baseFare, others) * fx.fare);
    return { fare, tip: Math.round((Rules.tip(fare, timeLeft, timeAllot, fx.comfort) + nearTip) * fx.tip) };
  },
  // vitesse max (m/s, avant Damage) : roadV = vitesse max sur route (CFG.MAX_SPEED × fx.speed) ; surface : facteur du
  // revêtement (SURFACE_FEEL.speed), ou null hors route : sandV (CFG.OFFROAD_SPEED) × Pneus ; rough : piste (× Pneus).
  // Vehicle offroad : revêtement ignoré sur route, hors route × fx.offroad (chameau pleine vitesse, âne 0,75). fx : vehicleEffects
  topSpeed(roadV, sandV, surface, rough, fx) {
    if (surface == null) return fx.offroad ? roadV * fx.offroad : sandV * fx.grip;
    return fx.offroad ? roadV : roadV * surface * (rough ? fx.grip : 1);
  },
  // charrette à âne : durée (s) d'un refus d'avancer qui commence pendant ce pas de dt s (r ∈ [0, 1) au hasard), ~1 fois par 25 s
  balk(r, dt) { return r < dt / 25 ? 2 : 0; },

  // Horn (#29) : gratuit dès le départ, renforcé par l'Upgrade Klaxon fou (id 'horn' : les sauvegardes qui avaient
  // l'ancien Klaxon l'ont). cooldown s ; portée en m (cars, peds) ; rate : vitesse de rangement des voitures
  // (Rules.yieldSide, 90 % en ln 10 / rate s : ~1,5 s, ~0,4 s) ; fou : les voitures s'écartent de la trajectoire du taxi
  // siren : l'ambulance (#23) a toujours le Klaxon fou
  horn(level, siren = false) {
    return level > 0 || siren
      ? { cooldown: 5, aura: 2.5, cars: 40, peds: 35, rate: Math.LN10 / 0.4, fou: true }
      : { cooldown: 15, aura: 0, cars: 25, peds: 20, rate: Math.LN10 / 1.5, fou: false };
  },
  // (dx, dz) = position relative au taxi de cap heading : devant (cône de ±60°) et à moins de range m
  hornAhead(dx, dz, heading, range) {
    const d = Math.hypot(dx, dz);
    return d <= range && dx * Math.sin(heading) + dz * Math.cos(heading) >= d * 0.5;
  },
  // aura du Klaxon fou (#33) : tout autour du taxi, à moins de range m
  hornAround(dx, dz, range) { return Math.hypot(dx, dz) <= range; },
  // (dx, dz) relatif au taxi de cap (fx, fz) roulant à speed m/s (< 0 en marche arrière) : distance d au segment de sa
  // trajectoire des T prochaines secondes, instant t (s) où il passe au plus près, lat : décalage latéral signé (> 0 côté (fz, -fx))
  pathDist(dx, dz, fx, fz, speed, T = 1.5) {
    const along = dx * fx + dz * fz, lat = dx * fz - dz * fx, len = speed * T;
    const a = len >= 0 ? Math.min(Math.max(along, 0), len) : Math.max(Math.min(along, 0), len);
    return { d: Math.hypot(along - a, lat), t: speed ? a / speed : 0, lat };
  },
  // côté où s'écarter (-1 / +1) d'après la distance à la trajectoire du point d'arrivée de chaque côté (-Infinity :
  // impossible) ; garde le côté current (-1, 0 aucun, +1) sauf si l'autre est nettement meilleur (pas de va-et-vient)
  dodgeSide(gapNeg, gapPos, current = 0) {
    if (current && (current > 0 ? gapPos : gapNeg) > -Infinity && (current > 0 ? gapPos - gapNeg : gapNeg - gapPos) > -0.5) return current;
    return gapPos >= gapNeg ? 1 : -1;
  },
  // voiture dans l'aura : freine jusqu'à l'arrêt si elle est sur la trajectoire (gapNow < need) et que, rangée, elle y
  // resterait (gapTarget < need) ou que le taxi arrive (eta s) avant qu'elle ait fini de se ranger (~0,6 s)
  carMustStop(gapNow, gapTarget, need, eta) { return gapNow < need && (gapTarget < need || eta < 0.6); },
  // piéton sur une traversée en u (0..len), lat* : décalages signés par rapport à la trajectoire du taxi (piéton, bout 0,
  // bout len). Court vers le bout le plus proche (-1 bout 0, +1 bout len), sauf s'il faut pour cela recouper la trajectoire
  crossingEscape(u, len, latP, lat0, lat1) {
    if (Math.sign(lat0) !== Math.sign(lat1) && latP) return Math.sign(latP) === Math.sign(lat1) ? 1 : -1;
    return u < len / 2 ? -1 : 1;
  },
  // voiture klaxonnée : rangement latéral side -> target (0 milieu de voie, 1 rangée à droite, -1 rangée à gauche)
  yieldSide(side, target, dt, rate) { return side + (target - side) * (1 - Math.exp(-rate * dt)); },
  // décalage (m) du centre d'une voiture depuis l'axe d'une route large de w, à droite de son sens de marche.
  // side 0 : milieu de la voie de droite (w/4) ; ±1 : rangée au bord droit / gauche, au moins à moitié sur le trottoir
  // (centre au-delà de w/2) et assez loin pour qu'un taxi (demi-largeur taxiHW) au milieu de la voie passe à 0,3 m
  laneOffset(w, side, carHW, taxiHW) {
    const edge = Math.max(w / 2, w / 4 + taxiHW + carHW + 0.3);
    return w / 4 + Math.abs(side) * (Math.sign(side) * edge - w / 4);
  },

  // multiplicateurs des Upgrades achetés (save.upgrades), 1 = sans effet. speed : vitesse max ; grip : braquage
  // et vitesse sur piste / hors route ; damage : Damage par choc ; comfort : Rules.tip ; repair : $ par % ;
  // clients : Clients en attente (Rules.clientSpawnDelay) ; shiny : chance de shiny (Rules.tierOdds) ;
  // seats : nombre de Clients à bord à la fois (Carpool), pas un multiplicateur
  upgradeEffects(upgrades) {
    const at = (id, v) => v[Math.min(Math.max(0, upgrades[id] | 0), v.length - 1)];   // sauvegarde abîmée : niveau borné
    return {
      speed: at('engine', [1, 1.08, 1.16, 1.25]),
      grip: at('tires', [1, 1.08, 1.16, 1.25]),
      damage: at('body', [1, 0.85, 0.7, 0.5]),
      comfort: at('comfort', [1, 1.25, 1.5]),
      repair: at('mechanic', [1, 0.8, 0.6]),
      clients: at('dispatch', [1, 1.25, 1.5]),
      shiny: at('dispatch', [1, 1.5, 2]),
      music: at('dispatch', [false, true, true]),   // radio du taxi (musique, touches R / T) dès le niveau 1
      seats: at('seats', [1, 2, 3]),
      traffic: at('traffic', [false, true]),
      sand: at('sand', [false, true]),
    };
  },

  // Carpool (#11) : un Client de plus peut monter tant qu'il reste une place (seats : upgradeEffects().seats) ;
  // un Group (#12) de `size` Clients ne se sépare pas : il monte seulement s'il reste une place pour chacun
  seatFree(aboard, seats, size = 1) { return aboard + size <= seats; },
  // Fare d'une dépose faite alors que `others` autres Clients restent à bord : +50 % par Client
  carpoolFare(fare, others) { return Math.round(fare * (1 + 0.5 * others)); },
  // barre d'un Client resté à bord après une dépose en Carpool : +20 % du temps alloué, plafonnée à pleine
  carpoolRefill(timeLeft, timeAllot) { return Math.min(timeAllot, timeLeft + 0.2 * timeAllot); },
  // Stars d'une dépose : 1 en Carpool (3 si le Client déposé est shiny), aucune s'il était seul à bord
  carpoolStars(tier, others) { return others > 0 ? (tier === 'shiny' ? 3 : 1) : 0; },
  // Stars d'une dépose : celles du Carpool, + 3 pour tout Client shiny déposé, seul ou non (#26)
  dropStars(tier, others) { return Rules.carpoolStars(tier, others) + (tier === 'shiny' ? 3 : 0); },

  // Group (#12) : nombre de Clients qui apparaissent ensemble au même endroit, r ∈ [0, 1) au hasard ;
  // jamais plus que les places du taxi (seats) : 25 % de Groups dès 2 places, dont 10 % de Groups de 3 avec 3 places
  groupSize(seats, r = Math.random()) {
    if (seats < 2 || r >= 0.25) return 1;
    return seats >= 3 && r < 0.1 ? 3 : 2;
  },

  // Group (#12) : ordre de dépose le plus court, essayé dans tous les ordres (2 ou 3 arrêts). first[i] = temps de la
  // prise en charge à l'arrêt i, between[i][j] = temps de l'arrêt i à l'arrêt j.
  // -> { order: indices des arrêts dans l'ordre de dépose, arrive[i] = temps cumulé jusqu'à l'arrêt i dans cet ordre }
  dropOrder(first, between) {
    const perms = a => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
    let best = null;
    for (const order of perms(first.map((_, i) => i))) {
      const arrive = [];
      let t = 0;
      order.forEach((s, k) => { t += k ? between[order[k - 1]][s] : first[s]; arrive[s] = t; });
      if (!best || t < best.total) best = { order, arrive, total: t };
    }
    return { order: best.order, arrive: best.arrive };
  },

  // grande carte (#30) : Client sélectionné par défaut dans la liste [Clients en attente (pickups [x, z])…, Clients à bord…]
  // -> le Client en attente le plus proche du taxi (x, z), sinon le premier à bord (index pickups.length), sinon -1
  defaultMapPick(pickups, aboard, x, z) {
    if (!pickups.length) return aboard ? 0 : -1;
    const d = ([px, pz]) => Math.hypot(px - x, pz - z);
    return pickups.reduce((best, p, i) => d(p) < d(pickups[best]) ? i : best, 0);
  },

  // aides à la navigation selon save.upgrades.nav : 0 = point de la cible seul, 1 (GPS) = tracé sur la minimap, 2 (Flèche) = + flèche 3D
  navAids(level = 0) { return { route: level >= 1, arrow: level >= 2 }; },

  // cible de navigation (#35) : picked = Client en attente choisi sur la grande carte (ou null), waiting = Clients encore
  // en attente, aboard = nombre à bord -> 'pickup' (le choix gagne, même en Carpool, tant qu'il attend), 'drop'
  // (destinations à bord), ou null ; un choix qui n'attend plus (monté, parti) est oublié
  navTarget(picked, waiting, aboard) {
    if (picked && waiting.includes(picked)) return 'pickup';
    return aboard ? 'drop' : null;
  },

  // Raccourcis sable (#22) : tracé GPS de points [départ, …, cible] ; along[i] = mètres de route du départ au point i,
  // straight[i] = mètres à vol d'oiseau du point i à la cible. -> indices des points d'où couper par le sable jusqu'à
  // la cible (à sandV m/s) est plus rapide que la route (à roadV m/s), le plus rapide d'abord ; [] : garder la route
  sandCuts(along, straight, roadV, sandV) {
    const road = along[along.length - 1] / roadV, t = i => along[i] / roadV + straight[i] / sandV;
    return along.slice(0, -1).map((_, i) => i).filter(i => t(i) < road).sort((a, b) => t(a) - t(b));
  },

  // achat du niveau suivant d'un Upgrade, au Garage pendant un Run, payé avec l'argent en poche (cash) puis la Bank (#28) ;
  // les Stars viennent de la sauvegarde -> { save, cash }, ou null (inconnu, au max, Upgrade requis manquant, argent ou Stars insuffisants)
  buyUpgrade(save, id, cash) {
    const u = Rules.UPGRADES[id], have = save.upgrades[id] || 0, lv = u && u.levels[have];
    if (!lv || (u.requires && !(save.upgrades[u.requires] > 0)) || cash + save.bank < lv.cost || save.stars < (lv.stars || 0)) return null;
    const p = Rules.pay(save, cash, lv.cost);
    return { save: { ...p.save, stars: save.stars - (lv.stars || 0), upgrades: { ...save.upgrades, [id]: have + 1 } }, cash: p.cash };
  },
};
if (typeof module !== 'undefined') module.exports = Rules;
