// Une map = { w, h, platforms: [{x, y, w, h}] }  (y = dessus de la plateforme)
// Les joueurs tombent hors de la map => éliminés.
module.exports = {
  arena: {
    w: 1600, h: 900,
    platforms: [
      { x: 0, y: 820, w: 1600, h: 80 },
      { x: 300, y: 620, w: 250, h: 20 },
      { x: 1050, y: 620, w: 250, h: 20 },
      { x: 675, y: 450, w: 250, h: 20 },
    ],
  },
  ponts: {
    w: 1800, h: 900,
    platforms: [
      { x: 100, y: 780, w: 500, h: 120 },
      { x: 1200, y: 780, w: 500, h: 120 },
      { x: 700, y: 640, w: 400, h: 20 },
      { x: 350, y: 480, w: 250, h: 20 },
      { x: 1200, y: 480, w: 250, h: 20 },
    ],
  },
};
