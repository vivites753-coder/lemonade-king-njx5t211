// UI controller: picks the panel for each phase, routes clicks/taps/keys, keeps the camera clear of panels.
import { setMusicEnabled } from '../audio/music';
import { play, playHeld, setSoundEnabled } from '../audio/sfx';
import { activeProfile, clearSave, createProfile, deleteProfile, listProfiles, parseSave, readSave, serializeSave, setActiveProfile, writeSave } from '../core/save';
import type { AgeMode, Avatar, Lang, Phase } from '../core/types';
import { setGender, setLang, t } from '../i18n';
import type { Game } from '../sim/game';
import type { Renderer } from '../render/renderer';
import { dayPart, dayPathHtml } from './dayPath';
import { Hud } from './hud';
import { confirmModal, gateModal, glossaryModal, infoModal, settingsModal } from './modals';
import { Overlays } from './overlays';
import { kitchenPanel } from './panels/kitchen';
import { marketPanel } from './panels/market';
import { morningPanel } from './panels/morning';
import { preparePanel } from './panels/prepare';
import { reportPanel } from './panels/report';
import { shopPanel } from './panels/shop';
import { titlePanel } from './panels/title';
import type { Panel, UIApi } from './panels/types';
import { esc, gi, isPhone, updatePhoneClass } from './dom';
import { isNativeApp, shareTextFile } from '../native';
import { devModal, devModeOn, setDevMode } from './devModal';
import { hireModal, pointShopModal, pointsModal, type PointsHooks } from './points';
import { TipArrow, type WorldTarget } from './tipArrow';
import { CONFIG, HUD_DEFAULT_LAYOUT } from '../core/config';
import { counterDy } from '../data/storeRoom';
import { roadmapModal } from './roadmap';
import { truckModal } from './truckModal';
import { ResourceBar, stockModal } from './resources';

const PANELS: Partial<Record<Phase, Panel>> = {
  title: titlePanel,
  morning: morningPanel,
  market: marketPanel,
  kitchen: kitchenPanel,
  prepare: preparePanel,
  report: reportPanel,
  shop: shopPanel,
};

/** The player name that starts the test game: day 2, reputation 5, 5000 coins, no tips. */
const TEST_PROFILE_NAME = 'vivites753';
/** The top of an element on the screen without its own transform: a pressed button is drawn a few px lower for a
 * moment, and keeping that spot made a list creep by those px at every press. */
function steadyTop(el: HTMLElement): number {
  const top = el.getBoundingClientRect().top;
  const tr = getComputedStyle(el).transform;
  if (!tr || tr === 'none') return top;
  const m = new DOMMatrixReadOnly(tr);
  return top - m.m42 - ((1 - m.m22) * el.offsetHeight) / 2;
}

/** A finger's tap on the field waits this long for a second finger (then it is a zoom, not a tap). */
const TAP_WAIT_MS = 90;

export class UI implements UIApi {
  newSel: { avatar: Avatar; mode: AgeMode; name: string } = { avatar: 'boy', mode: 'pro', name: '' };
  /** A profile chosen on the title screen that has no game yet. */
  private reuseProfile: string | null = null;
  private resources: ResourceBar;
  titleScreen: 'main' | 'new' = 'main';
  private panelEl: HTMLElement;
  private toastsEl: HTMLElement;
  private hud: Hud;
  private overlays: Overlays;
  private current: Panel | null = null;
  private userPaused = false;
  /** The window size the layout was made for. */
  private seenW = 0;
  private seenH = 0;
  /** When the top bar and the stock column were last updated, and when it was measured whether a window covers the
   * stock column (performance.now()). */
  private hudAt = 0;
  private stockAt = 0;
  /** Phones: the full-screen panel can be hidden to look at the scene. */
  private panelHidden = false;
  private toggleEl: HTMLElement;
  private arrow: TipArrow;

  constructor(
    private g: Game,
    private r: Renderer,
  ) {
    this.panelEl = document.getElementById('panel')!;
    this.toggleEl = document.getElementById('panel-toggle')!;
    this.toggleEl.addEventListener('click', () => {
      play('click');
      this.panelHidden = !this.panelHidden;
      this.applyPanelHidden();
    });
    this.toastsEl = document.getElementById('toasts')!;
    this.hud = new Hud(document.getElementById('hud')!, g, (a, arg) => this.hudAct(a, arg));
    this.overlays = new Overlays(g, document.getElementById('lemi')!, document.getElementById('modal')!, () => play('click'));
    this.resources = new ResourceBar(document.getElementById('resources')!, g, () => {
      play('click');
      this.openStock();
    });
    this.panelEl.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.id === 'new-name') this.newSel.name = el.value;
    });

    this.panelEl.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!el || (el as HTMLButtonElement).disabled || !this.current) return;
      play('click');
      // what was pressed stays where it was on the screen, even when something above it grows or shrinks
      // (a bought upgrade adds a line to the equipment card at the top of the shop)
      const anchor = el.closest<HTMLElement>('[data-anchor]') ?? el;
      const key = anchor.dataset.anchor ? `[data-anchor="${anchor.dataset.anchor}"]` : `[data-act="${el.dataset.act}"]`;
      const before = steadyTop(anchor);
      const [act, arg = ''] = el.dataset.act!.split(':');
      this.current.act(g, this, act, arg);
      this.refresh();
      const now = this.panelEl.querySelector<HTMLElement>(key);
      const body = this.panelEl.querySelector<HTMLElement>('.panel-body');
      if (now && body && body.contains(now)) body.scrollTop += steadyTop(now) - before;
    });

    g.bus.on('phase', ({ phase }) => this.onPhase(phase));
    // the kitchen opens over the selling day when the lemonade runs out
    g.bus.on('kitchen', () => this.onPhase(g.phase));
    g.bus.on('changed', () => this.refresh());
    g.bus.on('tip', ({ key }) => {
      // something happens at the own stand while selling: the scene goes back there
      if (key !== 'view' && g.phase === 'sell') g.setView(null);
      this.overlays.tip(key);
    });
    g.bus.on('card', (c) => {
      if (g.phase === 'sell') g.setView(null);
      this.overlays.card(c);
    });
    g.bus.on('toast', (e) => this.toast(t(e.key, e.params), e.kind));
    g.bus.on('sfx', (e) => play(e.name));
    // a card asks to hire somebody (a stand-in for an ill seller): the list opens after the card has closed
    g.bus.on('hire', ({ point }) => queueMicrotask(() => this.pointsHooks.hire(point)));
    this.arrow = new TipArrow(document.getElementById('app') ?? document.body);
    // the top bar changes its height with its content (and the phase): keep the scene and the windows under it
    const bar = document.querySelector('.hud-top');
    if (bar && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.layout()).observe(bar);

    const canvas = document.getElementById('scene')!;
    this.listenCanvas(canvas);
    window.addEventListener('keydown', (e) => this.onKey(e));
    // "Pour" is held: the cup fills while it is pressed (the pouring mini-game)
    document.getElementById('hud')!.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-hud="serve"]');
      if (!b || b.disabled || this.editingHud) return;
      e.preventDefault();
      this.startPour(e.pointerId);
    });
    const letGo = (e: PointerEvent) => this.endPour(e.pointerId);
    window.addEventListener('pointerup', letGo);
    window.addEventListener('pointercancel', letGo);
    window.addEventListener('keyup', (e) => {
      if (e.key === ' ') this.endPour();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      if (g.phase === 'sell') this.userPaused = true;
      // the finger that held "Pour" may be lifted while the page is away: the cup is not poured
      if (this.pourLv >= 0) this.stopPour(g.pourEnd(0));
    });

    this.applySettings();
    this.onPhase(g.phase);
  }

  // ---------------------------------------------------------------- UIApi
  hasSave(): boolean {
    return readSave() !== null;
  }

  startNewGame(): void {
    const name = this.newSel.name.trim() || t('prof.default', { n: listProfiles().length + 1 });
    if (this.reuseProfile) setActiveProfile(this.reuseProfile);
    else createProfile(name, this.newSel.avatar);
    this.reuseProfile = null;
    this.titleScreen = 'main';
    this.userPaused = false;
    // typing this name starts a ready-made test game (see Game.newGame)
    const cheat = name.toLowerCase() === TEST_PROFILE_NAME;
    this.g.newGame({ ageMode: this.newSel.mode, avatar: this.newSel.avatar, lang: this.g.S.lang, name, cheat });
    this.applySettings();
  }

  /** Title screen: tap a player. Continues their game, or starts one if they have none yet. */
  selectProfile(id: string): void {
    setActiveProfile(id);
    if (readSave()) {
      this.continueGame();
      return;
    }
    const p = activeProfile();
    this.reuseProfile = id;
    this.newSel.name = p?.name ?? '';
    if (p) this.newSel.avatar = p.avatar;
    this.titleScreen = 'new';
    this.refresh();
  }

  deleteProfile(id: string): void {
    const p = listProfiles().find((x) => x.id === id);
    if (!p) return;
    this.confirm(t('prof.deleteAsk', { name: p.name }), () => {
      deleteProfile(id);
      this.refresh();
    });
  }

  openStock(): void {
    this.overlays.modal(stockModal(this.g));
  }

  private pointsHooks: PointsHooks = {
    hire: (id, role) => this.overlays.modal(hireModal(this.g, id, this.pointsHooks, role)),
    points: () => this.openPoints(),
    shop: (id) => this.overlays.modal(pointShopModal(this.g, id, this.pointsHooks)),
    view: (id) => this.g.setView(id),
    confirm: (text, yes) => this.confirm(text, yes),
  };

  openPoints(): void {
    this.overlays.modal(pointsModal(this.g, this.pointsHooks));
  }

  openHire(pointId: number, role: 'seller' | 'helper' = 'seller'): void {
    this.pointsHooks.hire(pointId, role);
  }

  openRoadmap(): void {
    this.overlays.modal(roadmapModal(this.g));
  }

  openTruck(): void {
    this.overlays.modal(truckModal(this.g));
  }

  /** Set by main.ts: shows the developer stats panel. */
  debugPanel: () => void = () => undefined;

  openDev(): void {
    this.overlays.modal(
      devModal(this.g, {
        disable: () => {
          setDevMode(false);
          this.toast(t('dev.off'), 'info');
        },
        debugPanel: () => this.debugPanel(),
        toast: (text) => this.toast(text, 'info'),
      }),
    );
  }

  /** A new version of the game was published: offer to reload. */
  /** A new version is out: a bar whose tap loads it (`install`: the Windows app installs its downloaded update). */
  showUpdate(install?: () => void): void {
    if (document.getElementById('update-bar')) return;
    const bar = document.createElement('button');
    bar.id = 'update-bar';
    bar.className = 'update-bar';
    bar.innerHTML = `${gi('refresh')} ${esc(t('update.available'))} <b>${esc(t('update.reload'))}</b>`;
    bar.addEventListener('click', () => {
      if (install) {
        // the game is saved before the app closes for the update
        this.g.saveNow();
        install();
        return;
      }
      // a new address, so that the browser does not give back the page it keeps in its cache
      location.replace(`${location.pathname}?v=${Date.now()}`);
    });
    document.getElementById('app')!.appendChild(bar);
  }

  continueGame(): void {
    const snap = readSave();
    if (!snap) return;
    this.userPaused = false;
    setLang(snap.S.lang);
    try {
      this.g.restore(snap);
    } catch {
      // a damaged save: the game goes back to the title instead of freezing half-loaded
      this.g.goTitle();
      this.toast(t('toast.importBad'), 'warn');
      return;
    }
    this.hud.build();
    this.applySettings();
  }

  confirm(text: string, onYes: () => void): void {
    this.overlays.modal(confirmModal(text, onYes));
  }

  openSettings(): void {
    this.overlays.modal(
      settingsModal(this.g, {
        setLang: (l) => this.setLang(l),
        apply: () => this.applySettings(),
        openGate: (onPass) => this.overlays.modal(gateModal(onPass)),
        info: (title, text) => this.overlays.modal(infoModal(title, text)),
        resetProgress: () => {
          clearSave();
          this.toast(t('toast.resetDone'), 'good');
          this.toTitle();
        },
        toTitle: () => this.toTitle(),
        exportSave: () => this.exportSave(),
        importSave: () => this.pickSaveFile(),
        devMode: () => devModeOn(),
        enableDev: () => {
          setDevMode(true);
          this.toast(t('dev.on'), 'good');
          this.overlays.refresh();
        },
        openDev: () => this.openDev(),
        editHud: () => this.editHud(),
      }),
    );
  }

  /** Downloads the save as a file (the game in progress, or the stored save when on the title screen). */
  private exportSave(): void {
    const snap = this.g.phase !== 'title' ? this.g.snapshot() : readSave();
    if (!snap) {
      this.toast(t('toast.noSave'), 'warn');
      return;
    }
    const name = `lemonade-king-save-day${snap.S.day}.json`;
    // in the app a download goes nowhere: the phone's share sheet saves the file (Files, Drive, a messenger…)
    if (isNativeApp()) {
      void shareTextFile(name, serializeSave(snap)).then((ok) => ok && this.toast(t('toast.exported', { day: snap.S.day, coins: snap.S.coins }), 'good'));
      return;
    }
    const blob = new Blob([serializeSave(snap)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    this.toast(t('toast.exported', { day: snap.S.day, coins: snap.S.coins }), 'good');
  }

  /** Opens the file picker; the chosen file is validated, then the player confirms replacing the current progress. */
  private pickSaveFile(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      const snap = parseSave(await file.text());
      if (!snap) {
        this.toast(t('toast.importBad'), 'warn');
        return;
      }
      const apply = () => {
        writeSave(snap);
        this.continueGame();
        this.toast(t('toast.imported', { day: snap.S.day, coins: snap.S.coins }), 'good');
      };
      const current = this.g.phase !== 'title' ? this.g.S : readSave()?.S;
      if (current) this.confirm(t('settings.importAsk', { day: snap.S.day, coins: snap.S.coins, curDay: current.day, curCoins: current.coins }), apply);
      else apply();
    });
    document.body.appendChild(input);
    input.click();
  }

  openGlossary(): void {
    this.overlays.modal(glossaryModal(this.g));
  }

  setLang(l: Lang): void {
    setLang(l);
    this.g.setLang(l);
    this.hud.build();
    this.resources.build();
    this.refresh();
    this.overlays.refresh();
  }

  refresh(): void {
    setGender(this.g.S.avatar);
    if (!this.current) return;
    if (this.current.update) {
      this.current.update(this.panelEl, this.g, this);
      return;
    }
    const body = this.panelEl.querySelector('.panel-body');
    const scroll = body ? body.scrollTop : 0;
    this.panelEl.innerHTML = this.current.render(this.g, this);
    this.markDay();
    const nb = this.panelEl.querySelector('.panel-body');
    if (nb) nb.scrollTop = scroll;
    // no slide-in animation on re-render
    this.panelEl.querySelector('.panel')?.setAttribute('style', 'animation:none');
  }

  // ---------------------------------------------------------------- phases & layout
  private onPhase(p: Phase): void {
    // the texts speak to the player as a boy or as a girl
    setGender(this.g.S.avatar);
    const midKitchen = p === 'sell' && this.g.midKitchen;
    this.hud.setPhase(midKitchen ? 'kitchen' : p);
    const panel = midKitchen ? kitchenPanel : (PANELS[p] ?? null);
    this.current?.unmount?.();
    this.current = panel;
    if (panel) {
      this.panelEl.classList.remove('hidden');
      this.panelEl.classList.toggle('center', !panel.dock && !panel.wide);
      this.panelEl.classList.toggle('wide', !!panel.wide);
      this.panelEl.classList.toggle('title-mode', p === 'title');
      this.panelEl.dataset.panel = panel.id;
      if (panel.mount) panel.mount(this.panelEl, this.g, this);
      else this.panelEl.innerHTML = panel.render(this.g, this);
      this.markDay();
    } else {
      this.panelEl.classList.add('hidden');
      this.panelEl.innerHTML = '';
    }
    if (p === 'sell') this.userPaused = false;
    // a new stage always opens its window
    this.panelHidden = false;
    this.toggleEl.classList.toggle('hidden', !panel || p === 'title');
    this.applyPanelHidden();
  }

  /** The window of a stage shows where in the day the player is (the path of the day under its title) and takes the
   * colours of that part of the day. */
  private markDay(): void {
    const p = this.g.phase;
    const part = dayPart(p);
    if (part) this.panelEl.dataset.tod = part;
    else delete this.panelEl.dataset.tod;
    const head = this.panelEl.querySelector('.panel-head');
    if (!part || !head || head.nextElementSibling?.classList.contains('day-path')) return;
    head.insertAdjacentHTML('afterend', dayPathHtml(p));
  }

  private applyPanelHidden(): void {
    this.panelEl.classList.toggle('collapsed', this.panelHidden);
    this.toggleEl.classList.toggle('reopen', this.panelHidden);
    this.toggleEl.innerHTML = this.panelHidden ? `${gi('clipboard')} ${t('ui.showPanel')}` : gi('x');
    this.toggleEl.setAttribute('aria-label', this.panelHidden ? t('ui.showPanel') : t('ui.hidePanel'));
    this.layout();
  }

  /** Keeps the diorama visible next to docked panels and HUD. */
  layout(): void {
    const p = this.g.phase;
    const w = window.innerWidth;
    const compact = isPhone();
    // under the top bar: measured, because on phones it is big and on a narrow one it may take two rows
    const bar = document.querySelector<HTMLElement>('.hud-top');
    const barBottom = bar && !bar.classList.contains('hidden') ? Math.ceil(bar.getBoundingClientRect().bottom) : 0;
    document.documentElement.style.setProperty('--hud-h', `${barBottom || (compact ? 36 : 58)}px`);
    const top = p === 'title' ? 0 : compact ? Math.max(36, barBottom + 2) : 58;
    let right = 0;
    let bottom = 0;
    const pr = this.panelEl.getBoundingClientRect();
    const docked = !!this.current?.dock && !this.panelEl.classList.contains('hidden') && !this.panelEl.classList.contains('collapsed') && pr.width > 0;
    if (docked && pr.left > w * 0.3) right = w - pr.left + 8;
    if (p === 'sell') {
      // on phones the controls may overlap the empty corners of the diamond-shaped diorama
      bottom = compact ? 28 : 110;
      if (w > 860) right = compact ? 180 : 252;
    }
    // the stock panel on the left edge
    const left = p === 'title' ? 0 : compact ? 52 : 74;
    this.r.compact = compact;
    this.r.insets = { top, right, bottom, left };
    const root = document.documentElement.style;
    root.setProperty('--scene-l', `${left}px`);
    root.setProperty('--scene-r', `${docked && pr.left > w * 0.3 ? right : 0}px`);
  }

  update(): void {
    // the window changed its size without a resize event (a WebView turning, a hidden tab): lay out again
    if (window.innerWidth !== this.seenW || window.innerHeight !== this.seenH) {
      this.seenW = window.innerWidth;
      this.seenH = window.innerHeight;
      updatePhoneClass();
      this.layout();
    }
    const sell = this.g.phase === 'sell';
    this.g.paused = sell && (this.userPaused || this.overlays.active);
    // the top bar and the stock column: thirty times a second is plenty (their texts change a few times a second)
    const now = performance.now();
    if (now - this.hudAt >= 30) {
      this.hudAt = now;
      this.hud.update(this.userPaused);
      this.resources.update(this.g.phase);
    }
    // where the windows lie changes now and then; measuring it makes the page lay out, so four times a second
    if (now - this.stockAt >= 250) {
      this.stockAt = now;
      this.hud.showStock(this.stockCovered());
    }
    this.arrow.update(this.overlays.tipKey(), (w) => this.worldSpot(w));
  }

  /**
   * How many frames a second the game needs now (src/main.ts draws no more, a phone screen would ask for 120): 60
   * whenever people walk in view (in the morning and the evening too: at 30 their steps judder); 30 when nothing moves
   * (a pause or a card while selling) or the kitchen covers a phone's screen, and with the battery saver.
   */
  fps(): number {
    if (this.g.S.settings.batterySaver) return 30;
    const still = this.g.phase === 'sell' && this.g.paused;
    const covered = isPhone() && !!this.current?.wide && !this.panelHidden;
    return still || covered ? 30 : 60;
  }

  /** A window lies over the stock column on the left (on phones the windows fill the screen). */
  private stockCovered(): boolean {
    const bar = document.getElementById('resources');
    const p = this.panelEl;
    if (!bar || bar.classList.contains('hidden') || p.classList.contains('hidden') || p.classList.contains('collapsed')) return false;
    const a = bar.getBoundingClientRect();
    const b = p.getBoundingClientRect();
    return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  }

  /** Screen position of something in the scene the tip arrow points at (the tip of the arrow is there). */
  private worldSpot(w: WorldTarget): { x: number; y: number } | null {
    const g = this.g;
    if (g.viewPoint !== null) return null;
    const at = (x: number, y: number, z: number) => this.r.worldToScreen(x, y, z);
    if (w === 'thief') return g.street.thief ? at(g.street.thief.x, g.street.thief.y, 52) : null;
    if (w === 'queue' || w === 'queue2') {
      const p = g.street.queueFor(w === 'queue2' ? 1 : 0)[0];
      return p ? at(p.x, p.y, 62) : null;
    }
    if (w === 'critter') {
      const c = g.critters.list.find((x) => x.bonus) ?? null;
      return c ? at(c.x, c.y, 30) : null;
    }
    if (w === 'stain') {
      const s = g.storeHere()?.stains?.[0];
      return s ? at(s.x, s.y, 4) : null;
    }
    return at(CONFIG.STAND.x, CONFIG.STAND.y + counterDy(g.atStore()), 100);
  }

  private toTitle(): void {
    this.titleScreen = 'main';
    this.g.goTitle();
  }

  /** The arrangement of the selling buttons the player saved (an empty one is none), or the standard one; a button that
   * came later than the saved arrangement stands where it stands by default. */
  private layoutOf(kind: 'phone' | 'pc'): Record<string, [number, number]> {
    const own = this.g.S.settings.hudLayout?.[kind];
    return own && Object.keys(own).length ? { ...HUD_DEFAULT_LAYOUT, ...own } : HUD_DEFAULT_LAYOUT;
  }

  private applySettings(): void {
    const s = this.g.S.settings;
    setSoundEnabled(s.sound);
    setMusicEnabled(s.sound && s.music !== false);
    document.body.classList.toggle('dyslexia', s.dyslexia);
    document.documentElement.style.setProperty('--fs', String(s.fontScale ?? 1));
    this.hud.setLayout(this.layoutOf(isPhone() ? 'phone' : 'pc'));
    document.body.classList.toggle('reduce-motion', s.reduceMotion);
    // the battery saver draws the scene with fewer pixels
    this.r.resize();
  }

  // ---------------------------------------------------------------- input
  private hudAct(act: string, arg: string): void {
    const g = this.g;
    play('click');
    switch (act) {
      case 'speed':
        if (arg === '0') this.togglePause();
        else {
          this.userPaused = false;
          g.setSpeed(Number(arg));
        }
        break;
      case 'price':
        g.setPrice(g.S.price + Number(arg));
        break;
      case 'speaker':
        g.toggleSpeaker();
        break;
      case 'make':
        g.openKitchen();
        break;
      case 'end':
        this.confirm(t('hud.end') + '?', () => g.endDay());
        break;
      case 'tip':
        if (this.overlays.lastTip) this.overlays.tip(this.overlays.lastTip);
        else this.overlays.tip('welcome');
        break;
      case 'glossary':
        this.openGlossary();
        break;
      case 'stock':
        this.openStock();
        break;
      case 'points':
        this.openPoints();
        break;
      case 'view':
        g.setView(arg === 'own' ? null : Number(arg));
        break;
      case 'pshop':
        this.pointsHooks.shop(Number(arg));
        break;
      case 'clean':
        g.cleanStain();
        break;
      case 'roadmap':
        this.openRoadmap();
        break;
      case 'sound':
        g.updateSettings({ sound: !g.S.settings.sound });
        this.applySettings();
        break;
      case 'settings':
        this.openSettings();
        break;
    }
  }

  /** One finger (or the mouse) taps the field; two fingers zoom it and move it. */
  private listenCanvas(canvas: HTMLElement): void {
    const fingers = new Map<number, { x: number; y: number }>();
    const pinch = () => {
      const [a, b] = [...fingers.values()];
      return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    // (again) from the fingers that are down now
    const startPinch = () => {
      if (fingers.size < 2 || this.g.phase === 'title') return this.r.pinchEnd();
      const p = pinch();
      this.r.pinchStart(p.mx, p.my, p.d);
    };
    // a finger's tap waits a moment: when a second finger comes, it was the start of a zoom
    let pendingTap = 0;
    // the mouse button that moves the field now (its pointer id), -1 when none
    let dragging = -1;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') {
        // the right or the middle button held down moves the field, like two fingers
        if ((e.button === 1 || e.button === 2) && this.g.phase !== 'title') {
          e.preventDefault();
          dragging = e.pointerId;
          canvas.setPointerCapture(e.pointerId);
          this.r.pinchStart(e.clientX, e.clientY, 100);
          return;
        }
        if (e.button === 0) this.onTap(e.clientX, e.clientY);
        return;
      }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        clearTimeout(pendingTap);
        return startPinch();
      }
      const { clientX: x, clientY: y } = e;
      pendingTap = window.setTimeout(() => this.onTap(x, y), TAP_WAIT_MS);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === dragging) return this.r.pinchMove(e.clientX, e.clientY, 100);
      const f = fingers.get(e.pointerId);
      if (!f) return;
      f.x = e.clientX;
      f.y = e.clientY;
      if (fingers.size >= 2) {
        const p = pinch();
        this.r.pinchMove(p.mx, p.my, p.d);
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === dragging) {
        dragging = -1;
        return this.r.pinchEnd();
      }
      if (fingers.delete(e.pointerId)) startPinch();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    // the mouse wheel (or two fingers on a touchpad) zooms the field around the pointer
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.g.phase === 'title') return;
        e.preventDefault();
        const step = Math.max(-1, Math.min(1, -e.deltaY / (e.deltaMode === 1 ? 3 : 100)));
        this.r.zoomAt(e.clientX, e.clientY, 1.15 ** step);
      },
      { passive: false },
    );
    // the right button moves the field: no menu
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onTap(x: number, y: number): void {
    const g = this.g;
    // taps on another stand do not serve the own customers
    if (g.viewPoint !== null) return;
    if (g.phase === 'sell' && !g.paused) {
      // only a tap right on the fox counts
      const th = this.r.thiefScreen;
      if (th && g.street.thiefCatchable() && Math.hypot(th.x - x, th.y - y) < th.r) {
        g.hitThief();
        return;
      }
      // a lucky find (a cat, a wallet, a balloon, a coin)
      for (const tt of this.r.tapTargets) {
        if (Math.hypot(tt.x - x, tt.y - y) < tt.r && g.tapCritter(tt.id)) return;
      }
    }
    // a stain on the floor of the store (before and after the selling too): the nearest one under the finger
    let best: (typeof this.r.stainTargets)[number] | null = null;
    for (const s of this.r.stainTargets) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < s.r && (!best || d < Math.hypot(best.x - x, best.y - y))) best = s;
    }
    if (best) g.cleanStain(best.s);
    // pouring is only by holding the "Pour" button (the pouring mini-game), not by a tap on the field
  }

  // ---------------------------------------------------------------- the pouring mini-game
  private pourLv = -1;
  private pourPointer = -1;
  private pourRaf = 0;
  private pourSound: (() => void) | null = null;

  /** "Pour" pressed: a cup starts filling; the gauge by the button rises at this cup's speed (a little uneven). */
  private startPour(pointer = -1): void {
    const g = this.g;
    if (this.pourLv >= 0 || this.editingHud || g.pourStart() !== 'ok') return;
    const rate = g.servings[g.pouringAt()]?.pour?.rate ?? 1 / CONFIG.POUR_TIME;
    const [lo, hi] = g.pourZone();
    // with the dispenser the cup fills to the dose and stops by itself, even if the button is let go early
    const dose = g.pourDose();
    this.pourLv = 0;
    this.pourPointer = pointer;
    this.pourSound = playHeld('serve');
    this.hud.pourGauge({ level: 0, lo, hi });
    const seed = Math.random() * 6;
    let last = performance.now();
    let time = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      // the customer is gone or the day is over meanwhile
      if (g.pouringAt() < 0) return this.stopPour('');
      this.pourLv += rate * dt * (dose === null ? 1 + 0.18 * Math.sin(time * 5 + seed) : 1);
      if (dose !== null && this.pourLv >= dose) this.pourLv = dose;
      this.hud.pourGauge({ level: this.pourLv, lo, hi });
      if (dose !== null && this.pourLv >= dose) return this.stopPour(this.g.pourEnd(this.pourLv));
      // held to the top: it overflows by itself
      if (this.pourLv >= 1) return this.endPour();
      this.pourRaf = requestAnimationFrame(tick);
    };
    this.pourRaf = requestAnimationFrame(tick);
  }

  /** "Pour" let go (by the finger that pressed it, or the space bar): the cup is judged by its level. */
  private endPour(pointer = -1): void {
    if (this.pourLv < 0) return;
    if (pointer >= 0 && this.pourPointer >= 0 && pointer !== this.pourPointer) return;
    const dose = this.g.pourDose();
    if (dose !== null && this.pourLv < dose) return;
    this.stopPour(this.g.pourEnd(this.pourLv));
  }

  private stopPour(result: string): void {
    cancelAnimationFrame(this.pourRaf);
    this.pourSound?.();
    this.pourSound = null;
    this.pourLv = -1;
    this.pourPointer = -1;
    this.hud.pourGauge(null, result);
  }

  // ---------------------------------------------------------------- the selling buttons where the player wants them
  private editingHud = false;

  /**
   * Settings → "Arrange the buttons": the selling buttons show (the game waits) and can be dragged anywhere;
   * "Done" keeps the places in the settings (one arrangement for phones, one for computers).
   */
  private editHud(): void {
    if (this.editingHud || this.g.phase === 'title') return;
    this.editingHud = true;
    const wasPaused = this.userPaused;
    this.userPaused = true;
    const html = document.documentElement;
    html.classList.add('hud-editing');
    const kind = isPhone() ? 'phone' : 'pc';
    const layout: Record<string, [number, number]> = { ...this.layoutOf(kind) };
    const bar = document.createElement('div');
    bar.className = 'hud-edit-bar';
    bar.innerHTML = `<b>${gi('hand')} ${t('hudEdit.hint')}</b>
      <div class="row"><button class="btn btn-sm" data-e="reset">${gi('undo')} ${t('hudEdit.reset')}</button>
      <button class="btn btn-sm btn-g" data-e="done">${gi('tick')} ${t('hudEdit.done')}</button></div>`;
    (document.getElementById('app') ?? document.body).appendChild(bar);
    const hud = document.getElementById('hud')!;
    const down = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-move]');
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      const id = el.dataset.move!;
      const r = el.getBoundingClientRect();
      const offX = e.clientX - (r.left + r.width / 2);
      const offY = e.clientY - (r.top + r.height / 2);
      el.classList.add('dragging');
      const move = (ev: PointerEvent) => {
        const W = window.innerWidth;
        const H = window.innerHeight;
        // the whole button stays on the screen
        const x = Math.min(W - r.width / 2, Math.max(r.width / 2, ev.clientX - offX)) / W;
        const y = Math.min(H - r.height / 2, Math.max(r.height / 2, ev.clientY - offY)) / H;
        layout[id] = [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];
        this.hud.setLayout(layout);
      };
      const up = () => {
        el.classList.remove('dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };
    hud.addEventListener('pointerdown', down, true);
    bar.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-e]')?.dataset.e;
      if (!act) return;
      play('click');
      if (act === 'reset') {
        for (const k of Object.keys(layout)) delete layout[k];
        Object.assign(layout, HUD_DEFAULT_LAYOUT);
        this.hud.setLayout(layout);
        return;
      }
      hud.removeEventListener('pointerdown', down, true);
      bar.remove();
      html.classList.remove('hud-editing');
      this.editingHud = false;
      this.userPaused = wasPaused;
      this.g.updateSettings({ hudLayout: { ...this.g.S.settings.hudLayout, [kind]: layout } });
      this.applySettings();
      this.layout();
    });
  }

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') {
      if (e.key === 'Enter') (document.querySelector('[data-act="check"]') as HTMLButtonElement | null)?.click();
      return;
    }
    if (this.overlays.key(e.key)) {
      e.preventDefault();
      return;
    }
    if (this.g.phase !== 'sell') return;
    if (e.key === ' ') {
      e.preventDefault();
      // held like the button: the cup fills until the key is let go
      if (!e.repeat) this.startPour();
    } else if (e.key === 'p' || e.key === 'P') this.togglePause();
    else if (e.key === '1' || e.key === '2' || e.key === '3') {
      this.userPaused = false;
      this.g.setSpeed(Number(e.key));
    } else if (e.key === 'n' || e.key === 'N') this.g.makePitcher();
  }

  /** The pause button (or P) stops the selling day; pressed again, the day goes on at the normal speed, not at the fast
   * one chosen before the pause. */
  private togglePause(): void {
    if (!this.userPaused) {
      this.userPaused = true;
      return;
    }
    this.userPaused = false;
    this.g.setSpeed(1);
  }

  /** The phone's Back button: closes the tip or window on top; a card that waits for a choice stays (true too). */
  closeTop(): boolean {
    return this.overlays.key('Escape') || this.overlays.active;
  }

  /** Back with nothing open: asks before leaving; selling waits meanwhile. */
  confirmExit(onYes: () => void): void {
    if (this.g.phase === 'sell') this.userPaused = true;
    this.confirm(t(this.g.phase === 'sell' ? 'app.exitAskSell' : 'app.exitAsk'), onYes);
  }

  /** The app went to the background. */
  pauseForBackground(): void {
    if (this.g.phase === 'sell') this.userPaused = true;
  }

  /** Used by the dev helpers to fast-forward through tips. */
  closeOverlaysForDev(): void {
    while (this.overlays.active) this.overlays.close();
  }

  toast(text: string, kind: 'info' | 'warn' | 'good' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    // the kind of the message as an icon in front of it
    el.innerHTML = `${gi(kind === 'good' ? 'check' : kind === 'warn' ? 'warning' : 'info')}${esc(text)}`;
    this.toastsEl.appendChild(el);
    while (this.toastsEl.children.length > 3) this.toastsEl.firstElementChild?.remove();
    setTimeout(() => el.classList.add('out'), 2600);
    setTimeout(() => el.remove(), 3100);
  }
}
