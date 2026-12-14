// Draws the isometric diorama: sky, ground, depth-sorted objects, emotes, weather and light.
import { CONFIG, queueSpot } from '../core/config';
import type { LocationId } from '../core/types';
import { LOCATIONS, type DecorDef } from '../data/locations';
import { PED_TYPES } from '../data/pedTypes';
import type { Cleaner, Game } from '../sim/game';
import type { Stain } from '../sim/state';
import { PointScene, type SceneSource } from '../sim/pointScene';
import { FOX_LOOK } from '../sim/looks';
import type { Critter } from '../sim/critters';
import type { Car, Ped } from '../sim/street';
import { drawSprite, hasImage, metaFor, onAssetsChanged, spriteShadow } from './assets';
import { ENV } from './env';
import { smooth, WeatherFx } from './fx';
import { buildGround, GROUND_BOUNDS, waterTiles } from './ground';
import { circle, ellipse, emoji, groundCircle, P, rrect, text, type Ctx } from './iso';
import { pedFacing } from './facing';
import { drawCharacter, drawCup, pedCupSpriteId, pedSitChairSpriteId, pedSitSpriteId, pedSpriteId, pedUmbrellaSpriteId } from './proc/people';
import { drawCarArt } from './proc/props';
import { drawWalls } from './proc/indoor';
import { drawStorePiece, drawStoreRoom, STORE_PIECES, type MenuLine, type StorePiece } from './proc/store';
import { EXTRAS, EXTRA_IDS } from '../data/menu';
import { DOOR, inRoom, ROOM_D, SEAT_H, throughDoor } from '../data/storeRoom';
import { drawKey, storeKey, STORE_WALLS } from './depth';
import { drawCritter } from './proc/critters';
import { drawBucket, drawCleaner, drawStain } from './proc/cleaning';
import { drawStand, drawStandPart, drawStandShadows, standDy, standSideParts, type StandPart } from './proc/stand';
import { TRUCK } from './proc/truck';
import './proc/buildings';
import { hasPicto, picto } from './pictos';

/** World-pixel area the camera keeps in view (the compact one crops building tops on phones). */
const VIEW_FULL = { minX: -400, maxX: 400, minY: -175, maxY: 418 };
const VIEW_COMPACT = { minX: -396, maxX: 396, minY: -110, maxY: 412 };
/** On phones the field is drawn this much bigger than "everything fits", and bigger still while selling
 * (the user tuned it in steps: 1.4, then 40 % bigger, then 40 % and 15 % smaller). */
const PHONE_ZOOM = 1.4 * 1.4 * 0.6 * 0.85;
const PHONE_SELL_ZOOM = 1.5;
/** Two fingers (or the mouse wheel) zoom the field between these shares of "everything fits". On a PC the camera
 * goes 30 % further away than that and comes 40 % less close than on phones (the user asked for both). */
const ZOOM_PHONE = { min: 1, max: 4 };
const ZOOM_PC = { min: 0.7, max: 4 * 0.6 };
/** Feelings over people's heads drawn as the emoji itself, not as a picture of pictos.ts. */
const EMOJI_EMOTES = new Set(['💸']);

/** The backrest of the chair seen from behind, drawn over the person sitting on it (when there is no picture of them
 * on the chair, see sitsOnChairPicture). */
const CHAIR_BACK = 'prop_cafe_chair_r_back';

/** Somebody sits on the chair seen from behind and is drawn together with it, as one picture. */
function sitsOnChairPicture(p: Ped): boolean {
  return p.state === 'sit' && !!p.seat && p.seat.side > 0 && pedSitChairSpriteId(p.type, p.look.variant) !== undefined;
}
/** A phone or a tablet (index.html marks them): the scene is drawn with fewer pixels there, see resize. */
const TOUCH_DEVICE = typeof document !== 'undefined' && !!document.documentElement.dataset.phone;

type Kind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; // decor, ped, car, stand, thief, critter, a side part of the stand, a low wall of the store, the cleaner
interface Item {
  /** The sort key (see drawKey). */
  d: number;
  k: Kind;
  o: unknown;
}

interface Float {
  x: number;
  y: number;
  text: string;
  /** A picture after the text (a key of pictos.ts). */
  pic?: string;
  color: string;
  t: number;
}

interface Bubble {
  sx: number;
  sy: number;
  emote: string | null;
  patience: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}


/** People and cars fade in/out at the left and right edges of the diorama. */
function edgeAlpha(x: number, inset = 0): number {
  return Math.max(0, Math.min(1, Math.min(x - inset, CONFIG.MAP_SIZE - inset - x) / 0.8));
}

export class Renderer {
  private ctx: Ctx;
  private dpr = 1;
  w = 0;
  h = 0;
  insets: Insets = { top: 64, right: 0, bottom: 0, left: 0 };
  /** Small screens: crop the sky above the diorama to make it bigger. */
  compact = false;
  private cam = { s: 1, ox: 0, oy: 0 };
  private camReady = false;
  /** The player's own zoom with two fingers, on top of the camera: screen = (camera's screen) × z + (x, y). */
  private user = { z: 1, x: 0, y: 0 };
  /** While two fingers are down: where they started and the camera then. */
  private pinch0: { mx: number; my: number; d: number; s: number; ox: number; oy: number } | null = null;
  private ground: { loc: LocationId; canvas: HTMLCanvasElement } | null = null;
  private water: [number, number][] = [];
  private floats: Float[] = [];
  private fx = new WeatherFx();
  private items: Item[] = [];
  /** The middle of every decoration (they never move, and are asked for every frame). */
  private centres = new WeakMap<DecorDef, [number, number]>();
  private bubbles: Bubble[] = [];
  private t = 0;
  /** How far the glass door of the store is open (0..1): it opens when somebody comes to it. */
  private doorOpen = 0;
  /** A copy of the frame for the heat haze. */
  private haze: HTMLCanvasElement | null = null;
  /** Another stand of the player's that the scene shows now (null: the player's own). */
  private view: PointScene | null = null;
  /** Lucky finds on screen this frame (CSS px) for tapping. */
  tapTargets: { id: number; x: number; y: number; r: number }[] = [];
  /** The fox on screen: centre of his body and the tap radius (only a tap on him counts). */
  thiefScreen: { x: number; y: number; r: number } | null = null;
  /** The stains on the floor of the store on screen this frame (CSS px), for wiping them off with a tap. */
  stainTargets: { s: Stain; x: number; y: number; r: number }[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private game: Game,
  ) {
    this.ctx = canvas.getContext('2d')!;
    // the ground is drawn from its tiles only: nothing else that loads makes it new
    onAssetsChanged((id) => {
      if (id.startsWith('tile_')) this.ground = null;
    });
    game.bus.on('found', (e) => !this.view && this.floats.push({ x: e.x, y: e.y, text: `+${e.amount}`, pic: e.icon, color: '#2b8a3e', t: 0 }));
    game.bus.on('wiped', (e) => !this.view && this.floats.push({ x: e.x, y: e.y - 0.2, text: '', pic: 'gi:sparkle', color: '#1c7ed6', t: 0 }));
    // (a cookie or a pastry is bought with the drink: its coins float a little higher)
    game.bus.on('sale', (e) => {
      if (this.view) return;
      const extra = e.cookie || e.icon === EXTRAS.pastry.icon;
      const icon = e.cookie ? '🍪' : e.icon;
      this.floats.push({ x: e.x, y: e.y - (extra ? 0.35 : 0), text: `+${e.amount}`, pic: icon || undefined, color: extra ? '#a0612b' : '#2b8a3e', t: 0 });
    });
    game.bus.on('thief', (e) => {
      if (this.view) return;
      const y = CONFIG.STAND.y + standDy(game);
      if (e.state === 'caught') this.floats.push({ x: CONFIG.STAND.x - 1, y: y + 0.8, text: `+${e.amount}`, color: '#2b8a3e', t: 0 });
      if (e.state === 'stole' && e.amount) this.floats.push({ x: CONFIG.STAND.x, y, text: `−${e.amount}`, color: '#e03131', t: 0 });
      const th = game.street.thief;
      if (e.state === 'hit' && th) this.floats.push({ x: th.x, y: th.y, text: `${e.amount}/${CONFIG.THIEF_HITS}`, pic: '💥', color: '#e8590c', t: 0 });
    });
    this.resize();
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    // a phone's screen has about three of its pixels per CSS px: 1.25 is sharp enough for this art and fills half as
    // many pixels in every frame (the phone stays cooler); the battery saver goes down to 1
    const cap = this.game.S.settings.batterySaver ? 1 : TOUCH_DEVICE ? 1.25 : 2;
    this.dpr = Math.min(cap, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  /** The camera: the game's own (baseCam) with the player's two-finger zoom on top. */
  private targetCam(): { s: number; ox: number; oy: number } {
    const b = this.baseCam();
    const u = this.user;
    // the title screen keeps its own picture
    if (this.game.phase === 'title') return b;
    return { s: b.s * u.z, ox: b.ox * u.z + u.x, oy: b.oy * u.z + u.y };
  }

  /** Two fingers touched the field: the middle between them and the distance (CSS px). */
  pinchStart(mx: number, my: number, d: number): void {
    this.pinch0 = { mx, my, d: Math.max(10, d), ...this.cam };
  }

  /** The fingers moved: the spot that was under them stays under them, bigger or smaller with their distance. */
  pinchMove(mx: number, my: number, d: number): void {
    const p = this.pinch0;
    if (!p) return;
    const b = this.baseCam();
    const lim = this.compact ? ZOOM_PHONE : ZOOM_PC;
    const s = Math.max(b.fit * lim.min, Math.min(b.fit * lim.max, (p.s * Math.max(10, d)) / p.d));
    const k = s / p.s;
    let ox = mx - (p.mx - p.ox) * k;
    let oy = my - (p.my - p.oy) * k;
    // the middle of the screen stays over the island
    const V = this.compact ? VIEW_COMPACT : VIEW_FULL;
    const cx = Math.max(V.minX, Math.min(V.maxX, (this.w / 2 - ox) / s));
    const cy = Math.max(V.minY, Math.min(V.maxY, (this.h / 2 - oy) / s));
    ox = this.w / 2 - cx * s;
    oy = this.h / 2 - cy * s;
    const z = s / b.s;
    this.user = { z, x: ox - b.ox * z, y: oy - b.oy * z };
    // the picture follows the fingers at once
    this.cam = { s, ox, oy };
  }

  pinchEnd(): void {
    this.pinch0 = null;
  }

  /** The mouse wheel: zooms by `k` around the pointer, within the same limits as two fingers. */
  zoomAt(mx: number, my: number, k: number): void {
    this.pinchStart(mx, my, 100);
    this.pinchMove(mx, my, 100 * k);
    this.pinchEnd();
  }

  /** The game's camera; fit: the scale at which the whole island fits. */
  private baseCam(): { s: number; ox: number; oy: number; fit: number } {
    const i = this.insets;
    const VIEW = this.compact ? VIEW_COMPACT : VIEW_FULL;
    const availW = Math.max(100, this.w - i.left - i.right - 12);
    const availH = Math.max(100, this.h - i.top - i.bottom - 8);
    const vw = VIEW.maxX - VIEW.minX;
    const vh = VIEW.maxY - VIEW.minY;
    const fit = Math.min(availW / vw, availH / vh);
    if (!this.compact) {
      return {
        s: fit,
        ox: i.left + 6 + availW / 2 - ((VIEW.minX + VIEW.maxX) / 2) * fit,
        oy: i.top + 4 + (availH - vh * fit) / 2 - VIEW.minY * fit,
        fit,
      };
    }
    // phones: the playing field is shown 40 % bigger, centred between the middle of the island and the stand
    // (the far corners of the island, where people appear and leave, are cut off)
    const selling = this.game.phase === 'sell';
    // while selling the controls at the bottom stand over the corners of the field: they do not shrink it
    const fitH = selling ? Math.max(100, this.h - i.top - 8) : availH;
    const s = Math.min(availW / vw, fitH / vh) * PHONE_ZOOM * (selling ? PHONE_SELL_ZOOM : 1);
    // while selling the camera leans further towards the stand (the customers and the queue)
    const k = selling ? 0.62 : 0.5;
    const stand = P(CONFIG.STAND.x, CONFIG.STAND.y + standDy(this.src));
    const cx = (VIEW.minX + VIEW.maxX) / 2 + (stand[0] - (VIEW.minX + VIEW.maxX) / 2) * k;
    const cy = (VIEW.minY + VIEW.maxY) / 2 + (stand[1] - (VIEW.minY + VIEW.maxY) / 2) * k;
    return { s, ox: i.left + 6 + availW / 2 - cx * s, oy: i.top + 4 + fitH / 2 - cy * s, fit };
  }

  /** Tile coordinates → CSS pixels. */
  worldToScreen(x: number, y: number, z = 0): { x: number; y: number } {
    const [px, py] = P(x, y, z);
    return { x: this.cam.ox + px * this.cam.s, y: this.cam.oy + py * this.cam.s };
  }

  /** CSS pixels → tile coordinates on the ground. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const px = (sx - this.cam.ox) / this.cam.s;
    const py = (sy - this.cam.oy) / this.cam.s;
    return { x: px / 64 + py / 32, y: py / 32 - px / 64 };
  }

  /** What the scene shows: the game, or the stand the player looks at. */
  private get src(): SceneSource {
    return this.view ?? this.game;
  }

  /** Follows the stand the player wants to see (a new view when the stand, the game or the day changes). */
  private syncView(dt: number): void {
    const game = this.game;
    const p = game.viewPoint !== null ? game.pointById(game.viewPoint) : undefined;
    if (!p) {
      this.view = null;
      return;
    }
    if (!this.view || this.view.point !== p || Object.getPrototypeOf(this.view.S) !== game.S || Object.getPrototypeOf(this.view.D) !== game.D) {
      this.view = new PointScene(game, p);
      this.view.onSale = (x, y, n) => this.floats.push({ x, y, text: `+${n}`, color: '#2b8a3e', t: 0 });
      this.floats.length = 0;
    }
    this.view.refresh();
    // the stand's day runs with the game clock (and stops while the game waits)
    const selling = game.phase === 'sell';
    const run = game.paused || (selling && game.midKitchen) ? 0 : selling ? dt * game.speed : dt;
    this.view.update(Math.min(run, 0.3));
  }

  render(dt: number): void {
    try {
      this.draw(dt);
    } catch (e) {
      // a picture that failed half-way leaves its saved states and clips on the canvas: the next frame starts clean
      const ctx = this.ctx as Ctx & { reset?: () => void };
      if (typeof ctx.reset === 'function') ctx.reset();
      else this.canvas.width = this.canvas.width;
      throw e;
    }
  }

  private draw(dt: number): void {
    this.syncView(dt);
    const g = this.src;
    const ctx = this.ctx;
    this.t += dt;
    const reduce = g.S.settings.reduceMotion;
    // the evening stages (the report, the shop) look like the evening even after a day that ended early
    const evening = g.phase === 'report' || g.phase === 'shop';
    const hour = g.phase === 'title' ? 9.5 : evening ? Math.max(g.D.hour, 19.5) : g.D.hour;
    ENV.t = this.t;
    ENV.hour = hour;
    ENV.weather = g.D.weather;
    ENV.reduceMotion = reduce;
    ENV.dusk = smooth(18, 19.5, hour);
    const place = LOCATIONS[g.S.location];
    ENV.indoor = !!place.indoor;
    ENV.concert = g.D.events.concert && hour >= 14.5;
    ENV.trains = g.D.events.trains;

    // the canvas can change size without a resize event (hidden tab, WebView rotation)
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (cw > 0 && ch > 0 && (Math.abs(cw - this.w) > 0.5 || Math.abs(ch - this.h) > 0.5)) this.resize();

    const target = this.targetCam();
    if (this.pinch0) {
      // two fingers move the picture themselves (pinchMove)
    } else if (!this.camReady || Math.abs(target.s / this.cam.s - 1) > 0.35) {
      // first frame or a big jump: snap instead of a long zoom animation
      this.cam = target;
      this.camReady = true;
    } else {
      const k = 1 - Math.exp(-dt * 7);
      this.cam.s += (target.s - this.cam.s) * k;
      this.cam.ox += (target.ox - this.cam.ox) * k;
      this.cam.oy += (target.oy - this.cam.oy) * k;
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.fx.update(dt, this.w, this.h, g.D.weather, reduce, ENV.indoor);
    this.fx.drawSky(ctx, this.w, this.h, g.D.weather, hour);

    ctx.save();
    ctx.translate(this.cam.ox, this.cam.oy);
    ctx.scale(this.cam.s, this.cam.s);
    this.drawWorld(ctx, dt);
    ctx.restore();
    // a hot day: the picture trembles in the rising hot air (more near the ground, most at midday); it copies the
    // whole screen twice in every frame, too much for a phone
    const haze = !TOUCH_DEVICE && !g.S.settings.batterySaver;
    if (g.D.weather === 'hot' && haze && !reduce && !ENV.indoor && g.phase !== 'title') this.heatHaze(hour);
    // its copy of the screen is big on a phone (8-16 MB): let it go on other days
    else this.haze = null;

    this.fx.drawOverlay(ctx, this.w, this.h, g.D.weather, hour, ENV.indoor);
  }

  /**
   * Heat haze: the finished picture is copied and drawn back in thin horizontal strips, each moved sideways a little
   * by waves that run upwards, like air rising from hot asphalt.
   */
  private heatHaze(hour: number): void {
    const c = this.canvas;
    const W = c.width;
    const H = c.height;
    if (!this.haze || this.haze.width !== W || this.haze.height !== H) {
      this.haze = document.createElement('canvas');
      this.haze.width = W;
      this.haze.height = H;
    }
    const b = this.haze.getContext('2d')!;
    b.clearRect(0, 0, W, H);
    b.drawImage(c, 0, 0);
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const d = this.dpr;
    // strongest in the hottest hours
    const noon = Math.max(0, Math.sin((Math.PI * (hour - 8)) / 12));
    const strength = (0.55 + 0.45 * noon) * d;
    const strip = Math.max(3, Math.round(3 * d));
    const y0 = Math.round(H * 0.18);
    const t = this.t;
    for (let y = y0; y < H; y += strip) {
      const k = (y - y0) / (H - y0);
      const amp = (0.45 + 1.45 * k) * strength;
      const yy = y / d;
      const dx = (Math.sin(yy * 0.13 + t * 4.6) + 0.6 * Math.sin(yy * 0.047 + t * 2.1 + Math.sin(yy * 0.011 + t * 0.7) * 2)) * amp;
      if (Math.abs(dx) < 0.15) continue;
      ctx.drawImage(this.haze, 0, y, W, strip, dx, y, W, strip);
    }
    ctx.restore();
  }

  /** The part of the world (world px) that the screen shows now. */
  private worldView(): { x0: number; y0: number; x1: number; y1: number } {
    const c = this.cam;
    return { x0: -c.ox / c.s, y0: -c.oy / c.s, x1: (this.w - c.ox) / c.s, y1: (this.h - c.oy) / c.s };
  }

  private drawWorld(ctx: Ctx, dt: number): void {
    const g = this.src;
    const loc = g.S.location;
    const selling = g.phase === 'sell';
    const up = g.active();
    const store = !!LOCATIONS[loc].store;
    if (!this.ground || this.ground.loc !== loc) {
      this.ground = { loc, canvas: buildGround(loc) };
      this.water = waterTiles(loc);
    }
    // soft shadow under the diorama
    ellipse(ctx, 0, 230, 470, 150, 'rgba(0,0,0,0.08)');
    ctx.drawImage(this.ground.canvas, GROUND_BOUNDS.x, GROUND_BOUNDS.y, GROUND_BOUNDS.w, GROUND_BOUNDS.h);
    this.drawWater(ctx);
    const walls = LOCATIONS[loc].walls;
    if (walls) drawWalls(ctx, walls, LOCATIONS[loc].doors);
    // the own store: its room in a cut (the menu on its wall shows today's prices)
    if (store) drawStoreRoom(ctx, this.menuLines(), !!up.store_ac);

    if (selling && g.S.settings.showZone) {
      groundCircle(ctx, CONFIG.STAND.x, CONFIG.STAND.y, g.radius);
      ctx.fillStyle = 'rgba(255,212,59,0.12)';
      ctx.fill();
      ctx.setLineDash([10, 7]);
      ctx.lineDashOffset = -this.t * 12;
      ctx.strokeStyle = 'rgba(240,140,0,0.75)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // the stains on the floor of the store (a tap wipes one off); the cleaner's bucket by the counter
    this.stainTargets = [];
    const cleaner = store && !this.view ? this.game.cleaner : null;
    if (store) this.drawStains(ctx, g);
    if (cleaner) drawBucket(ctx, 11.4, 2.2);

    const decor = LOCATIONS[loc].decor;
    // what is far outside the screen is not drawn (on phones the field is zoomed in and much of it is off screen);
    // the margins are wide: a picture stands up from its point (a building is about 260 px high)
    const view = this.worldView();
    const seen = (x: number, y: number) => {
      const [px, py] = P(x, y);
      return px > view.x0 - 170 && px < view.x1 + 170 && py > view.y0 - 60 && py < view.y1 + 300;
    };
    const decorCentre = (d: DecorDef): [number, number] => {
      let c = this.centres.get(d);
      if (!c) this.centres.set(d, (c = [d.w ? d.x + d.w / 2 : d.x, d.d ? d.y + d.d / 2 : d.y]));
      return c;
    };
    // what an upgrade brings (the extra tables of the store) shows only when it works
    const shown = (d: DecorDef) => !d.needs || !!up[d.needs];
    // shadows lie on the ground, under everything that stands on it
    for (const d of decor) {
      if (!shown(d)) continue;
      const [cx, cy] = decorCentre(d);
      if (!seen(cx, cy)) continue;
      const [sx, sy] = P(cx, cy);
      spriteShadow(ctx, d.id, sx, sy, d.s ?? 1);
    }
    drawStandShadows(ctx, g);
    for (const d of decor) if (d.back && shown(d)) this.drawDecor(ctx, d);

    const items = this.items;
    items.length = 0;
    // on a street with cars the road is a layer of its own between what is behind it and what is in front of it; at
    // the own store its room, its low walls and the outside are layers too (see storeKey)
    const road = LOCATIONS[loc].cars;
    const key = (depth: number, y: number) => (store ? storeKey(depth, y, road) : drawKey(depth, y, road));
    // a chair seen from behind with somebody on it is drawn with them, as one picture (drawPedInner): its own picture
    // stays out meanwhile
    const taken = new Set<string>();
    for (const p of g.street.peds) if (sitsOnChairPicture(p)) taken.add(`${p.seat!.x},${p.seat!.y}`);
    for (const d of decor) {
      if (d.back || !shown(d)) continue;
      if (taken.size && d.id === 'prop_cafe_chair_r' && taken.has(`${d.x},${d.y}`)) continue;
      const [cx, cy] = decorCentre(d);
      if (seen(cx, cy)) items.push({ d: key(cx + cy, cy), k: 0, o: d });
    }
    // somebody sitting at a table is drawn right after their chair, on its seat: on the left chair behind the table,
    // on the right one in front of it, with the chair's backrest over them (drawPedInner). Without the picture of
    // the backrest they stay behind the whole right chair.
    const overBack = hasImage(CHAIR_BACK);
    for (const p of g.street.peds) {
      if (!seen(p.x, p.y)) continue;
      const sit = p.state === 'sit' && p.seat ? (p.seat.side < 0 || overBack ? 0.01 : -0.01) : 0;
      items.push({ d: key(p.x + p.y + sit, p.y), k: 1, o: p });
    }
    // the low walls of the store and its door, piece by piece among the people
    if (store) {
      this.updateDoor(g, dt);
      for (const s of STORE_PIECES) items.push({ d: STORE_WALLS + s.cx + s.cy, k: 7, o: s });
    }
    for (const c of g.street.cars) if (seen(c.x, c.y)) items.push({ d: key(c.x + c.y, c.y), k: 2, o: c });
    // a truck is long: its depth is that of its front left corner, so people walking past in front of it (and the lamp,
    // the mailbox, the bin there) are drawn over it; nothing behind it reaches into its picture
    // the counter of a store is long: the people of the left queue, who stand in front of its left end, are drawn after it
    // (in the store the counter stands at the back wall)
    const sdy = standDy(g);
    const standD = g.active().truck
      ? TRUCK.x0 + TRUCK.y0 + TRUCK.d - 0.6
      : LOCATIONS[loc].store
        ? CONFIG.STAND.x + CONFIG.STAND.y + sdy - 1.8
        : CONFIG.STAND.x + CONFIG.STAND.y + 0.05;
    items.push({ d: key(standD, CONFIG.STAND.y + sdy), k: 3, o: null });
    // the sign, the mascot and the TV stand apart from the table: each one is sorted by its own depth
    for (const s of standSideParts(g)) items.push({ d: key(s.x + s.y, s.y), k: 6, o: s.part });
    const th = g.street.thief;
    if (th) items.push({ d: key(th.x + th.y, th.y), k: 4, o: th });
    for (const c of g.critters.list) items.push({ d: key(c.x + c.y + (c.kind === 'splash' ? 0.3 : 0), c.y), k: 5, o: c });
    if (cleaner) items.push({ d: key(cleaner.x + cleaner.y, cleaner.y), k: 8, o: cleaner });
    this.tapTargets = [];
    items.sort((a, b) => a.d - b.d);

    this.bubbles.length = 0;
    this.thiefScreen = null;
    for (const it of items) {
      switch (it.k) {
        case 0:
          this.drawDecor(ctx, it.o as DecorDef);
          break;
        case 1:
          this.drawPed(ctx, it.o as Ped);
          break;
        case 2: {
          const c = it.o as Car;
          const a = edgeAlpha(c.x, 0.9);
          if (a <= 0) break;
          ctx.globalAlpha = a;
          drawCarArt(ctx, c);
          ctx.globalAlpha = 1;
          break;
        }
        case 3:
          drawStand(ctx, g, g.phase === 'sell');
          break;
        case 6:
          drawStandPart(ctx, g, it.o as StandPart);
          break;
        case 7:
          drawStorePiece(ctx, it.o as StorePiece, this.doorOpen, !!up.store_neon);
          break;
        case 4:
          this.drawThief(ctx);
          break;
        case 8:
          drawCleaner(ctx, it.o as Cleaner, this.t);
          break;
        case 5: {
          const c = it.o as Critter;
          const tap = drawCritter(ctx, c, this.t);
          if (tap) {
            const p = { x: this.cam.ox + tap.x * this.cam.s, y: this.cam.oy + tap.y * this.cam.s };
            this.tapTargets.push({ id: c.id, ...p, r: Math.max(22, 26 * this.cam.s) });
          }
          break;
        }
      }
    }
    // a blackout: no light in a hall, and a sign over the stand
    if (g.D.blackoutUntil > g.D.hour && selling) {
      if (ENV.indoor) {
        ctx.fillStyle = 'rgba(10,12,40,0.35)';
        ctx.fillRect(-420, -200, 840, 640);
      }
      const [bx, by] = P(CONFIG.STAND.x, CONFIG.STAND.y + standDy(g), 120);
      const pulse = ENV.reduceMotion ? 1 : 0.8 + Math.abs(Math.sin(this.t * 4)) * 0.3;
      circle(ctx, bx, by, 13 * pulse, '#fff9db', '#fab005', 2);
      picto(ctx, 'gi:bolt', bx, by, 15, '#f08c00');
    }

    this.drawBubbles(ctx);
    if (selling) this.drawWorkIndicators(ctx);
    this.drawFloats(ctx, dt);
  }

  /** Stains on the floor of the store: where they are on screen is kept for taps (only in the player's own scene). */
  private drawStains(ctx: Ctx, g: SceneSource): void {
    const stains = g.S.stores[g.S.location]?.stains;
    if (!stains?.length) return;
    const own = !this.view;
    const r = Math.max(20, 24 * this.cam.s);
    for (const s of stains) {
      const [sx, sy] = P(s.x, s.y);
      drawStain(ctx, s, sx, sy);
      if (own) this.stainTargets.push({ s, x: this.cam.ox + sx * this.cam.s, y: this.cam.oy + sy * this.cam.s, r });
    }
  }

  /** What the menu board of the store says today: lemonade, cookies and the menu of the store that is in stock. */
  private menuLines(): MenuLine[] {
    // another store of the player's: its staff sell lemonade at the fair price of the place
    if (this.view) return [['🍋', this.view.S.price]];
    const g = this.game;
    const out: MenuLine[] = [['🍋', g.S.price]];
    if ((g.S.stock.cookies ?? 0) > 0) out.push(['🍪', g.S.cookiePrice]);
    if (g.extrasHere()) for (const id of EXTRA_IDS) if (g.extraPortions(id) > 0) out.push([EXTRAS[id].icon, g.S.extraPrices[id]]);
    return out;
  }

  /** The glass door of the store slides open while somebody going in or out is at it (not for passers-by). */
  private updateDoor(g: SceneSource, dt: number): void {
    const at = (x: number, y: number) => Math.abs(x - DOOR.x) < 0.6 && Math.abs(y - ROOM_D) < 0.75;
    const th = g.street.thief;
    const someone = g.street.peds.some((p) => at(p.x, p.y) && throughDoor(p.path)) || (!!th && at(th.x, th.y) && throughDoor(th.path));
    this.doorOpen += ((someone ? 1 : 0) - this.doorOpen) * Math.min(1, dt * 8);
  }

  private drawDecor(ctx: Ctx, d: DecorDef): void {
    const cx = d.w ? d.x + d.w / 2 : d.x;
    const cy = d.d ? d.y + d.d / 2 : d.y;
    const [sx, sy] = P(cx, cy);
    drawSprite(ctx, d.id, { x: d.x, y: d.y, sx, sy, s: d.s ?? 1, w: d.w, d: d.d });
  }

  private drawPed(ctx: Ctx, p: Ped): void {
    const alpha = edgeAlpha(p.x);
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    this.drawPedInner(ctx, p);
    ctx.globalAlpha = 1;
  }

  private drawPedInner(ctx: Ctx, p: Ped): void {
    if (p.state === 'sit' && p.seat) {
      // on the chair seen from behind: the chair and the person in one picture, where the chair stands
      const chairId = p.seat.side > 0 ? pedSitChairSpriteId(p.type, p.look.variant) : undefined;
      if (chairId) {
        const [cx, cy] = P(p.seat.x, p.seat.y);
        drawSprite(ctx, chairId, { x: p.seat.x, y: p.seat.y, sx: cx, sy: cy, s: 1 });
        const m = metaFor(chairId);
        if (p.emote) this.bubbles.push({ sx: cx, sy: cy - m.h * m.anchor[1] + 6, emote: p.emote, patience: -1 });
        return;
      }
      this.drawSitter(ctx, p, p.seat.side);
      // the right chair is seen from behind: its backrest is between us and the person on its seat
      if (p.seat.side > 0 && hasImage(CHAIR_BACK)) {
        const [cx, cy] = P(p.seat.x, p.seat.y);
        drawSprite(ctx, CHAIR_BACK, { x: p.seat.x, y: p.seat.y, sx: cx, sy: cy, s: 1 });
      }
      return;
    }
    const [sx, sy] = P(p.x, p.y);
    const inQueue = p.state === 'queue' || p.state === 'toQueue';
    const { facingCam, dirX } = pedFacing(p);
    const type = PED_TYPES[p.type];
    // at a stand the umbrella is closed in the queue; at the store it is closed inside (at the door) and open outside
    const sheltered = LOCATIONS[this.src.S.location].store ? inRoom(p) : inQueue;
    const wantUmbrella = this.src.D.weather === 'rain' && !ENV.indoor && p.id % 3 !== 0 && !sheltered;
    // a drawn picture of the person with an umbrella, if there is one; otherwise the umbrella is drawn over the plain picture
    const umbId = wantUmbrella ? pedUmbrellaSpriteId(p.type, p.look.variant, facingCam) : undefined;
    // someone who has bought lemonade walks away with the cup in the hand
    const cupId = !umbId && p.hasCup ? pedCupSpriteId(p.type, p.look.variant, facingCam) : undefined;
    const id = umbId ?? cupId ?? pedSpriteId(p.type, p.look.variant, facingCam);
    const headY = drawCharacter(ctx, id, p.x, p.y, sx, sy, {
      kind: p.type,
      look: p.look,
      scale: type.scale,
      moving: p.moving,
      anim: p.anim,
      facingCam,
      dirX,
      // the cup is in the picture (people without such a picture carry none)
      hasCup: false,
      umbrella: wantUmbrella && !umbId,
    });
    if (p.emote || p.state === 'queue') {
      this.bubbles.push({ sx, sy: headY, emote: p.emote, patience: p.state === 'queue' ? p.patience / Math.max(1, p.patienceMax) : -1 });
    }
  }

  /**
   * Somebody sitting on a chair of the store, with the cup, facing the table: on the left chair they face us too, on
   * the right one (in front of the table) they turn their back to us. The drawn sitting picture (sheet 29) has its hips
   * on the seat; without one the standing picture is lowered and cut below the seat (the table and the chair hide the
   * legs).
   */
  private drawSitter(ctx: Ctx, p: Ped, side: -1 | 1): void {
    const [sx, sy] = P(p.x, p.y);
    const type = PED_TYPES[p.type];
    const front = side < 0;
    const sitId = pedSitSpriteId(p.type, p.look.variant, front);
    if (sitId) {
      drawSprite(ctx, sitId, { x: p.x, y: p.y, sx, sy: sy - SEAT_H, s: type.scale });
      const m = metaFor(sitId);
      if (p.emote) this.bubbles.push({ sx, sy: sy - SEAT_H - m.h * type.scale * m.anchor[1], emote: p.emote, patience: -1 });
      return;
    }
    const id = pedCupSpriteId(p.type, p.look.variant, front) ?? pedSpriteId(p.type, p.look.variant, front);
    const seat = 15;
    // a kid lowered as much would hide behind the table: kids sit up on their knees
    const drop = p.type === 'kid' ? 4 : 13 * type.scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx - 60, sy - 220, 120, 220 - seat);
    ctx.clip();
    const headY = drawCharacter(ctx, id, p.x, p.y, sx, sy + drop, {
      kind: p.type,
      look: p.look,
      scale: type.scale,
      moving: false,
      anim: p.anim,
      facingCam: front,
      dirX: front ? 1 : -1,
      hasCup: false,
      umbrella: false,
    });
    ctx.restore();
    if (p.emote) this.bubbles.push({ sx, sy: headY, emote: p.emote, patience: -1 });
  }

  private drawThief(ctx: Ctx): void {
    const th = this.src.street.thief!;
    const [sx, sy] = P(th.x, th.y);
    ctx.globalAlpha = Math.max(0.15, edgeAlpha(th.x));
    const headY = drawCharacter(ctx, th.state === 'caught' ? 'char_fox_dizzy' : 'char_fox_front', th.x, th.y, sx, sy, {
      kind: 'fox',
      look: FOX_LOOK,
      scale: 1,
      moving: th.moving,
      anim: th.anim,
      facingCam: true,
      dirX: th.dirX >= 0 ? 1 : -1,
      bag: th.bag,
      dizzy: th.state === 'caught',
      t: this.t,
    });
    ctx.globalAlpha = 1;
    if (this.src.street.thiefCatchable()) {
      const pulse = 1 + Math.sin(this.t * 10) * 0.15;
      ctx.beginPath();
      ctx.ellipse(sx, sy - 22, 28 * pulse, 34 * pulse, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(250,82,82,0.85)';
      ctx.lineWidth = 3;
      ctx.stroke();
      this.bubbles.push({ sx, sy: headY - 4, emote: th.hits ? `${th.hits}/${CONFIG.THIEF_HITS}` : '❗', patience: -1 });
    }
    const scr = this.worldToScreen(th.x, th.y, 22);
    this.thiefScreen = { x: scr.x, y: scr.y, r: Math.max(18, 30 * this.cam.s) };
  }

  private drawBubbles(ctx: Ctx): void {
    for (const b of this.bubbles) {
      let y = b.sy - 6;
      if (b.patience >= 0) {
        const w = 22;
        rrect(ctx, b.sx - w / 2 - 1, y - 5, w + 2, 6, 3, 'rgba(255,255,255,0.9)');
        const col = b.patience > 0.5 ? '#40c057' : b.patience > 0.25 ? '#fab005' : '#fa5252';
        rrect(ctx, b.sx - w / 2, y - 4, w * Math.max(0, b.patience), 4, 2, col);
        y -= 8;
      }
      if (b.emote) {
        circle(ctx, b.sx, y - 12, 12, '#ffffff', 'rgba(0,0,0,0.12)', 1);
        ctx.beginPath();
        ctx.moveTo(b.sx - 4, y - 2);
        ctx.lineTo(b.sx + 4, y - 2);
        ctx.lineTo(b.sx, y + 4);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        if (hasPicto(b.emote)) picto(ctx, b.emote, b.sx, y - 12, 19);
        // "too dear" stays the emoji of flying money: its picture read less clearly (the user asked for it back)
        else if (EMOJI_EMOTES.has(b.emote)) emoji(ctx, b.emote, b.sx, y - 11, 14);
        else text(ctx, b.emote, b.sx, y - 11, 11, '#e8590c', 'center', 900);
      }
    }
  }

  /** Progress of pouring a cup / making a pitcher. */
  private drawWorkIndicators(ctx: Ctx): void {
    const g = this.src;
    for (let c = 0; c < g.servings.length; c++) {
      const s = g.servings[c];
      if (!s) continue;
      const k = Math.min(1, s.t / s.dur);
      const spot = queueSpot(0, c, standDy(g));
      const [sx, sy] = P(spot.x, spot.y, 78);
      circle(ctx, sx, sy, 13, 'rgba(255,255,255,0.95)');
      ctx.beginPath();
      ctx.arc(sx, sy, 13, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      ctx.strokeStyle = '#fab005';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      drawCup(ctx, sx, sy + 1, 1.6);
    }
    if (g.making) {
      const k = Math.min(1, g.making.t / g.making.dur);
      const [sx, sy] = P(CONFIG.STAND.x - 0.1, CONFIG.STAND.y - 0.85 + standDy(g), 96);
      circle(ctx, sx, sy, 15, 'rgba(255,255,255,0.95)');
      ctx.beginPath();
      ctx.arc(sx, sy, 15, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      ctx.strokeStyle = '#40c057';
      ctx.lineWidth = 4;
      ctx.stroke();
      picto(ctx, '🍋', sx, sy, 17);
    }
  }

  private drawWater(ctx: Ctx): void {
    if (!this.water.length || this.src.S.settings.reduceMotion) return;
    for (const [x, y] of this.water) {
      const ph = this.t * 1.2 + x * 0.9 + y * 1.7;
      const [sx, sy] = P(x + 0.5 + Math.sin(ph) * 0.15, y + 0.5);
      ellipse(ctx, sx, sy, 9 + Math.sin(ph * 1.3) * 3, 2, 'rgba(255,255,255,0.28)');
    }
    if (this.src.S.location === 'beach') {
      ctx.beginPath();
      for (let x = 0; x <= 12; x += 0.25) {
        const [sx, sy] = P(x, 2 + Math.sin(this.t * 1.5 + x * 1.3) * 0.06);
        if (x === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  private drawFloats(ctx: Ctx, dt: number): void {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      if (f.t > 1.3) {
        this.floats.splice(i, 1);
        continue;
      }
      const [sx, sy] = P(f.x, f.y, 60 + f.t * 40);
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.3);
      if (!f.pic) text(ctx, f.text, sx, sy, 16, f.color, 'center', 900, '#ffffff');
      else if (!f.text) picto(ctx, f.pic, sx, sy, 18, f.color);
      else {
        // the number and its picture, centred together
        ctx.font = '900 16px "Nunito", "Trebuchet MS", "Segoe UI", system-ui, sans-serif';
        const tw = ctx.measureText(f.text).width;
        const left = sx - (tw + 20) / 2;
        text(ctx, f.text, left, sy, 16, f.color, 'left', 900, '#ffffff');
        picto(ctx, f.pic, left + tw + 11, sy, 18, f.color);
      }
      ctx.globalAlpha = 1;
    }
  }
}
