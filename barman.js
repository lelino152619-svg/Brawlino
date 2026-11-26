// ============================================================
//  PERSONNAGE : LE BARMAN   (copie ce fichier pour créer un nouveau perso)
//  Chaque personnage = 1 fichier dans /characters, chargé automatiquement.
//  Assets : public/assets/<id>/...  (sprite, sons). Optionnels : sans eux,
//  le jeu dessine un rectangle coloré et reste muet.
// ============================================================
//  API fournie par le moteur (g = partie, p = joueur) :
//   g.hurt(attaquant, victime, dégâts, {x,y} recul)  g.sfx(p,'id')
//   g.playAnim(p,'nom',ms)   g.after(ms, fn)   g.setScale(p, s)
//   g.others(p)  -> joueurs vivants sauf p        g.now -> temps en ms
// ============================================================

const BASE = { w: 40, h: 64 };

module.exports = {
  id: 'barman',
  name: 'Le Barman',
  hp: 200,
  speed: 1,              // multiplicateur (300 px/s de base)
  size: BASE,
  color: '#c98a3b',
  ultCost: 100,          // points d'ultime nécessaires
  ultGainOnHit: 8,       // points gagnés quand une attaque touche
  ultGainOnSkill: 10,    // points gagnés quand une capacité est utilisée

  // Spritesheet (optionnel) : une ligne par animation.
  // Animations envoyées par le serveur : idle walk jump slap guard dash slam stun ult dead
  sprite: null,
  /* exemple :
  sprite: { src: '/assets/barman/sprite.png', frameW: 64, frameH: 64, anims: {
    idle: { row: 0, frames: 4, fps: 6 }, walk: { row: 1, frames: 6, fps: 10 },
    slap: { row: 2, frames: 4, fps: 16 }, ... } },
  */

  // Sons / voice lines (optionnels). Ids utilisés par les capacités ci-dessous.
  sounds: {
    slap: '/assets/barman/slap.mp3',
    guard: '/assets/barman/guard.mp3',
    drink: '/assets/barman/drink.mp3',
    dash: '/assets/barman/dash.mp3',
    shock: '/assets/barman/shock.mp3',
    ult: '/assets/barman/ult.mp3',
    hurt: '/assets/barman/hurt.mp3',
    voice_ult: '/assets/barman/voice_ult.mp3',
  },

  abilities: {
    // CLIC DROIT
    primary: {
      name: 'Baffe', cooldown: 500, desc: '10 dégâts au corps à corps, repousse légèrement',
      use(g, p) {
        g.playAnim(p, 'slap', 250);
        g.sfx(p, 'slap');
        const f = p.face, cx = p.x + p.w / 2;
        const box = { x: f > 0 ? cx : cx - 70 * p.scale, y: p.y, w: 70 * p.scale, h: p.h };
        for (const o of g.others(p)) {
          if (overlap(box, o)) g.hurt(p, o, 10, { x: f * 420, y: -160 });
        }
      },
    },

    // CLIC GAUCHE (maintenu) : géré par le moteur (immobile + réduction)
    secondary: { name: 'Protection', hold: true, damageMul: 0.5, desc: 'Maintenu : immobile, -50% de dégâts' },

    // TOUCHE 1
    skill1: {
      name: 'Boisson', cooldown: 15000, desc: 'Soigne 20 PV',
      use(g, p) {
        p.hp = Math.min(p.maxHp, p.hp + 20);
        g.sfx(p, 'drink');
        g.event({ k: 'heal', x: p.x + p.w / 2, y: p.y, d: 20 });
      },
    },

    // TOUCHE 2
    skill2: {
      name: 'Dash', cooldown: 15000, desc: 'Fonce vers la souris en frappant (distance limitée)',
      use(g, p, aim) {
        let dx = aim.x - (p.x + p.w / 2), dy = aim.y - (p.y + p.h / 2);
        const len = Math.hypot(dx, dy) || 1;
        dx /= len; dy /= len;
        p.slam = false;
        p.dash = { t: 0, dur: 0.2, vx: dx * 1500, vy: dy * 1500, damage: 20, hit: new Set() };
        g.playAnim(p, 'dash', 200);
        g.sfx(p, 'dash');
      },
    },

    // TOUCHE 3 : uniquement en l'air
    skill3: {
      name: 'Choc', cooldown: 45000, desc: 'En l\'air : s\'écrase, dégâts + immobilise 1 s les voisins au sol',
      canUse: (g, p) => !p.onGround,
      use(g, p) {
        p.slam = true; p.vx = 0; p.vy = 1500;
        g.sfx(p, 'shock');
      },
    },

    // ULTIME
    ult: {
      name: 'Super boisson', desc: '10 s : taille x2, plus lent, -80% dégâts subis, +50% dégâts infligés',
      use(g, p) {
        p.ultActive = true;
        g.setScale(p, 2);
        p.speedMul = 0.6; p.dmgIn = 0.2; p.dmgOut = 1.5;
        g.sfx(p, 'ult'); g.sfx(p, 'voice_ult');
        g.playAnim(p, 'ult', 600);
        g.after(10000, () => {
          p.ultActive = false;
          g.setScale(p, 1);
          p.speedMul = 1; p.dmgIn = 1; p.dmgOut = 1;
        });
      },
    },
  },

  // Appelé quand le joueur touche le sol après un saut/une chute
  onLand(g, p) {
    if (!p.slam) return;
    p.slam = false;
    const cx = p.x + p.w / 2, R = 180 * p.scale;
    g.event({ k: 'wave', x: cx, y: p.y + p.h, r: R });
    for (const o of g.others(p)) {
      if (Math.hypot(o.x + o.w / 2 - cx, o.y + o.h - (p.y + p.h)) <= R) {
        g.hurt(p, o, 25, { x: Math.sign(o.x - p.x || 1) * 200, y: -250 });
        if (o.onGround) o.stunUntil = g.now + 1000;   // immobilisé 1 s
      }
    }
  },
};

function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
