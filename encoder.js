// Edit mode: re-encodes the video in the browser (WebCodecs) to keep only some cameras and black out
// the speed, date and VIN the car burns into the image. The layout helpers also run in Node (test.js).
(function (root) {
  'use strict';
  const L = typeof module !== 'undefined' && module.exports ? require('./converter.js') : root.LeapDashcam;
  const ORDER = ['front', 'rear', 'left', 'right'];

  // On-screen text in the 1280x960 recording (measured on a Leapmotor B05, with a few px margin;
  // the speed box leaves room for three digits).
  const OVERLAYS = {
    speed: { cam: 'front', x: 38, y: 30, w: 162, h: 40 },
    date: { cam: 'rear', x: 1014, y: 30, w: 258, h: 36 },
    vin: { cam: 'right', x: 964, y: 895, w: 308, h: 36 },
  };

  // 1 camera: 640x480. 2: side by side. 3 or 4: the recorded 2x2 grid (a left-out camera stays black).
  function layout(cams) {
    const kept = ORDER.filter((c) => cams.includes(c));
    const grid = kept.length > 2;
    const tiles = kept.map((cam, i) => {
      const [sx, sy] = L.QUADRANTS[cam];
      return { cam, sx, sy, dx: grid ? sx : i * 640, dy: grid ? sy : 0 };
    });
    return { width: kept.length > 1 ? 1280 : 640, height: grid ? 960 : 480, tiles };
  }

  // Black boxes in output pixels; an overlay whose camera isn't in the output gets none.
  function masks(lay, hide) {
    const out = [];
    for (const key of Object.keys(OVERLAYS)) {
      const o = OVERLAYS[key], t = lay.tiles.find((x) => x.cam === o.cam);
      if (hide[key] && t) out.push({ x: o.x - t.sx + t.dx, y: o.y - t.sy + t.dy, w: o.w, h: o.h });
    }
    return out;
  }

  function outputs({ cams, separate }) {
    if (!separate) return [{ cams, suffix: '' }];
    return ORDER.filter((c) => cams.includes(c)).map((c) => ({ cams: [c], suffix: ' ' + c }));
  }

  const api = { OVERLAYS, layout, masks, outputs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LeapEncoder = api;
})(this);
