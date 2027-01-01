import { createClockStore, mountSolitaireClock } from './vendor/games-chest-ui/game-clock.js?v=1.51.4-226af67659e6';
import { mountCardPileViewer } from './vendor/games-chest-ui/card-pile.js?v=1.51.4-226af67659e6';
import { bindGamePageFullscreen, bindGamePageOrientation, mountGamePage } from './vendor/games-chest-ui/game-page.js?v=1.51.4-226af67659e6';
import { mountGameHeader } from './vendor/games-chest-ui/game-header.js?v=1.51.4-226af67659e6';
import { mountSettingsDialog } from './vendor/games-chest-ui/shared-settings.js?v=1.51.4-226af67659e6';
import { renderUndoButtons, undoRedoText } from './vendor/games-chest-ui/shared-undo-redo.js?v=1.51.4-226af67659e6';
import { mountHistoryOrder, mountHistoryPanel } from './vendor/games-chest-ui/history-panel.js?v=1.51.4-226af67659e6';
import { migrateSave } from './migration.js';
import { copy, languages } from './strings.js';
import {
  suits, suit, rank, columns, bases, RESERVE, WASTE, PAIR, STOCK,
  source, whole, baseRank, baseSuit, deal, move, accepts, targets, collected, outcome,
} from './engine.js';
import { newMatch, resume, act, navigate, snapshot, validId } from './session.js?v=0.7.3';
import { mergeProgress, updateRewards } from './progress.js';

const storageKey = 'demon';
const byId = id => document.getElementById(id);
const root = document.documentElement;
const page = byId('game-page');
const board = byId('board');
const toolbar = byId('toolbar');
const gallery = GamesChestThemeGallery;
const { standardIds, scenicIds } = gallery.catalogue;
const themeIds = [...standardIds, ...scenicIds];
const schema = {
  game: storageKey, languages,
  options: { undo: value => typeof value === 'boolean' },
  validProgress: data => data && typeof data.results === 'object' && data.results &&
    !Array.isArray(data.results) && Object.entries(data.results).every(([id, value]) =>
      validId(id) && ['won', 'lost', 'interrupted'].includes(value)) &&
    Object.keys(data).length === 2 && Array.isArray(data.unlocked) && data.unlocked.every(theme => scenicIds.includes(theme)),
};
function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? {}; }
  catch { return {}; }
}
bindGamePageOrientation(document.body);

await migrateSave();
const saved = read(storageKey);
const previous = saved.preferences ?? {};
let progress = read(storageKey + '.progress');
if (!schema.validProgress(progress)) progress = { results: {}, unlocked: [] };
let preferences = {
  language: languages.includes(previous.language) ? previous.language : 'pl',
  theme: [...standardIds, ...progress.unlocked].includes(previous.theme) ? previous.theme : 'classic',
  large: previous.large === true, contrast: previous.contrast === true,
  undo: previous.undo === true,
};
let game = resume(saved.match);
let stats = updateRewards(progress);
let selected = null;
let fullscreen = false;
let saveFailed = false;
const labels = () => copy[preferences.language];
const pending = () => game.moves.length > 0 && !progress.results[game.id];

function recordResult(result) {
  if (!result || !pending()) return;
  progress.results[game.id] = result;
  stats = updateRewards(progress);
}

const clockStore = createClockStore(storageKey);
const clock = mountSolitaireClock(board, {
  language: preferences.language, saved: game.id === saved.match?.id ? saved.timing : null,
  started: game.moves.length > 0, finished: Boolean(outcome(game.piles)),
  onCheckpoint() {
    try { clockStore.checkpoint(clock.snapshot()); } catch { saveFailed = true; }
  },
  onPauseChange() { stack.reset(); selected = null; render(); },
});

function save() {
  try {
    localStorage.setItem(storageKey + '.progress', JSON.stringify(progress));
    const match = snapshot(game);
    clockStore.write({ preferences, match }, clock.snapshot());
    saveFailed = false;
  } catch { saveFailed = true; }
}
function changePreferences(changes) {
  preferences = { ...preferences, ...changes };
  save();
  render();
}

const shelf = byId('history');
mountGamePage(page, {
  header: byId('game-header'), progress: byId('my-progress'), toolbar, board,
  main: page.querySelector('main'), footer: page.querySelector('footer'),
});
const refreshHeader = mountGameHeader(byId('game-header'), {
  brand: byId('brand'), language: byId('language'), theme: byId('theme'),
  contrast: byId('contrast'), textSize: byId('text-size'),
});

const renderProgress = GamesChestProgressOverview.mount({
  trigger: byId('my-progress'),
  dialog: byId('progress'),
  metricsList: byId('progress-metrics'),
});
const renderHelp = GamesChestHelpDialog.mount(byId('help-dialog'), {
  opener: byId('help'),
  restoreFocus: () => GamesChestToolbar.focus(byId('help')),
});
const settings = mountSettingsDialog(byId('settings'), {
  opener: byId('settings-button'),
  sharedWindow: true,
  restoreFocus: () => GamesChestToolbar.focus(byId('settings-button')),
  backupScope: language => copy[language].backupHint,
  undoRedo: { read: () => preferences.undo, write: undo => changePreferences({ undo }),
    description: language => copy[language].undoHelp },
});
board.after(shelf);
const drawer = mountHistoryPanel(shelf, { layout: page });
const buttons = { undo: byId('undo'), redo: byId('redo') };

const felt = byId('felt');
const motion = GamesChestCardMotion.mount(felt);
const faces = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
function card(id) {
  const value = faces[rank(id) - 1];
  const index = indexName(value);
  return { id, rank: value, index, suit: suits[suit(id)], label: index + ' ' + labels().suits.split(' ')[suit(id)] };
}

function indexName(value) {
  return preferences.language === 'pl' ? ({ J: 'W', Q: 'D' })[value] ?? value : value;
}

function pileName(i) {
  if (i < 4) return labels().column + ' ' + (i + 1);
  if (i < 8) return labels().base + ' ' + labels().suits.split(' ')[baseSuit(game.piles, i)];
  return labels()[['reserve', 'waste', 'waste', 'stock'][i - RESERVE]];
}

function preview(entry) {
  const scene = document.createElement('span');
  scene.className = 'gc-theme-preview-scene demon-preview';
  scene.dataset.gcPalette = entry.id;
  scene.dir = 'ltr';
  for (const ids of [[38, 24], [5, 43, 3], [21], [26]]) {
    const pile = document.createElement('span');
    GamesChestSolitaireLayout.renderPile(pile, { cards: ids.map(card), label: labels().column });
    scene.append(pile);
  }
  return scene;
}

const hosts = game.piles.map((_, i) => {
  const host = document.createElement('div');
  host.dataset.pile = i;
  return host;
});
byId('bases').append(...hosts.slice(4, 8));
byId('columns').append(...hosts.slice(0, 4));
for (const i of [RESERVE, WASTE, PAIR, STOCK]) byId('supply').append(hosts[i]);

const topCard = i => hosts[i].lastElementChild;
const handle = ref => ref >= 12 ? hosts[source(ref)].firstElementChild : topCard(ref);
let lastFocus;
function focusCard(ref) {
  lastFocus = handle(ref);
  if (lastFocus.disabled || hosts[source(ref)].hidden) {
    lastFocus = felt.querySelector('button:enabled') ?? byId('new-game');
  }
  lastFocus.focus({ preventScroll: true });
}

const stack = GamesChestCardStack.mount(felt, {
  key: i => i, motion, touchTarget: 'card',
  canDrop: (from, to) => accepts(game.piles, from, to),
  onSelect(ref, target) {
    selected = ref;
    draw();
    focusCard(target);
  },
  onMove: play,
  onDoubleTap(from) {
    const to = targets(game.piles, from).find(i => bases.includes(i));
    return to !== undefined && play(from, to);
  },
});
felt.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    const i = selected;
    selected = null;
    stack.reset();
    draw();
    if (i != null) focusCard(i);
  }
});

const columnView = mountCardPileViewer({
  id: 'column-view', labels, beforeOpen: () => stack.reset(),
  restoreFocus: host => focusCard(hosts.indexOf(host)),
});

function draw() {
  const text = labels();
  const piles = game.piles;
  const possible = selected == null ? [] : targets(piles, selected);
  const result = outcome(piles);
  const count = collected(piles);
  const base = indexName(faces[baseRank(piles) - 1]);
  byId('score').textContent = count + ' / 52';
  byId('meter').value = count;
  byId('base-rank').textContent = base + ' ↑';
  const prompt = selected != null ? (possible.length ? 'land' : 'blocked') :
    piles[PAIR].length ? 'pair' : piles[STOCK].length ? 'choose' : piles[WASTE].length ? 'again' : 'chooseCard';
  byId('instructions').textContent = text[result === 'won' ? 'win' : result === 'lost' ? 'noJumps' : prompt];
  hosts[PAIR].hidden = !piles[PAIR].length;
  const packet = game.packets.at(-1) ?? 0;
  const next = Math.min(3, piles[STOCK].length);
  const amount = next ? ' × ' + next : '';
  byId('supply').querySelector('[data-copy="stock"]').textContent = text.stock + amount;
  for (const [i, pile] of piles.entries()) {
    const column = columns.includes(i);
    const foundation = bases.includes(i);
    const stock = i === STOCK;
    const symbol = foundation ? suits[baseSuit(piles, i)] : '';
    const redeal = stock && !pile.length && !!(piles[WASTE].length + piles[PAIR].length);
    const label = stock ? (redeal ? text.recycle : next ? text.draw + amount : text.stock) : pileName(i);
    const spread = i === WASTE && packet > 1 && !piles[PAIR].length;
    const visible = stock ? [] : (column ? pile : pile.slice(-1)).map(card);
    if (spread) visible.unshift(...Array(packet - 1).fill(null));
    GamesChestSolitaireLayout.renderPile(hosts[i], {
      preview: column ? columnView : undefined,
      previewFrom: 1,
      kind: column ? 'tableau' : foundation ? 'foundation' : stock ? 'stock' : 'waste',
      direction: spread ? 'right' : column ? 'down' : 'stack',
      cards: visible,
      count: pile.length, label, backLabel: text.back, redeal,
      showCount: (stock || i === RESERVE) && !!pile.length,
      marker: foundation ? base + symbol : '',
      bind(button, { card, top, empty, index }) {
        if (spread && !top) {
          button.disabled = true;
          button.setAttribute('aria-hidden', 'true');
          return;
        }
        if (spread) button.setAttribute('aria-label', label + ' × ' + packet + ' · ' + card.label);
        if (empty && foundation) {
          button.firstElementChild.dataset.gcSuit = symbol;
          button.setAttribute('aria-label', label + ' · ' + base);
        }
        if (stock) {
          button.disabled = !!result || (!redeal && empty);
          button.addEventListener('click', () => play(STOCK, WASTE));
          return;
        }
        if (result || (!top && index !== 0) || (empty && !column && !foundation)) {
          button.disabled = true;
          return;
        }
        const ref = top ? i : whole(i);
        const legal = top && possible.includes(i);
        const movable = !foundation && !empty;
        if (!top) button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · ' + text.sequence + ' × ' + pile.length);
        // A spread packet already has its own backs. Never reveal a hidden
        // reserve card or an earlier packet before the move is committed.
        const stockBelow = (i === RESERVE || (i === WASTE && !spread)) && pile.length > 1
          ? { count: pile.length - 1 }
          : undefined;
        stack.bind(button, { ref, value: card?.id, selected, movable, stockBelow, count: top ? 1 : pile.length, legal });
        if (legal) button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · ' + text.land);
        if (!movable && !legal) button.tabIndex = -1;
      },
    });
    hosts[i].title = label;
  }
}

function themes() {
  const text = labels();
  return themeIds.map(id => {
    const reward = stats.rewards[id];
    return { id, label: gallery.catalogue.name(id, preferences.language),
      available: !reward || progress.unlocked.includes(id),
      reward: reward && { goal: reward.goal, count: reward.count, description: text[reward.label] } };
  });
}
const updateTheme = gallery.mountTrigger(byId('theme'), {
  dialog: byId('themes'),
  open: () => gallery.open(byId('themes'), {
    trigger: byId('theme'), current: preferences.theme, entries: themes(), preview,
    choose: theme => changePreferences({ theme }),
  }),
});

const reset = byId('new-game-dialog');
const dealDialog = GamesChestNewGameDialog.mountSolitaire(reset, {
  pending,
  onDeal(action) {
    restart(action === 'replay');
  },
});
const updateNewGame = GamesChestNewGame.mount(byId('new-game-controls'), {
  startId: 'new-game', optionsId: 'new-game-options', dialog: reset,
  onOptions: dealDialog.onOptions,
  onStart: dealDialog.onStart,
});
reset.addEventListener('close', () => {
  // Rotation can hide the opener while the dialog is open.
  if (toolbar.inert) GamesChestToolbar.focus(byId('new-game'));
});
const refreshToolbar = GamesChestToolbar.mount(toolbar);

const defeat = byId('defeat');
const defeatWindow = GamesChestDialogWindow.mount(defeat, {
  accentHeader: true,
  restoreFocus() {
    (lastFocus?.isConnected ? lastFocus : byId('new-game')).focus({ preventScroll: true });
  },
});
byId('view-board').addEventListener('click', () => defeat.close());
byId('play-again').addEventListener('click', () => {
  defeat.close();
  restart();
});

function restart(repeat = false) {
  const next = repeat ? GamesChestNewGameDialog.replayMatch(game, resume) : newMatch();
  const nextPreferences = preferences;
  const nextProgress = structuredClone(progress);
  if (pending()) nextProgress.results[game.id] = 'interrupted';
  const progressKey = storageKey + '.progress';
  try {
    const previous = localStorage.getItem(progressKey);
    try {
      localStorage.setItem(progressKey, JSON.stringify(nextProgress));
      clockStore.write({ preferences: nextPreferences, match: snapshot(next) }, null);
    } catch (error) {
      if (previous === null) localStorage.removeItem(progressKey);
      else localStorage.setItem(progressKey, previous);
      throw error;
    }
  } catch {
    saveFailed = true;
    render();
    return;
  }
  game = next;
  previousCountGC = coinCount();
  preferences = nextPreferences;
  progress = nextProgress;
  stats = updateRewards(progress);
  clock.reset();
  drawer.reset();
  commit();
  showDeal();
}

function showDeal() {
  motion.dealSolitaire({
    stock: topCard(STOCK), reserve: topCard(RESERVE), reserveCount: game.piles[RESERVE].length,
    groups: [byId('columns'), byId('bases')],
  });
}

function coinCount() { return collected(game.piles); }
let previousCountGC = coinCount();

function commit(live = false) {
  stack.reset();
  selected = null;
  const result = outcome(game.piles);
  if (game.moves.length) clock.start();
  if (result) clock.finish();
  const progressGC = coinCount();
  const milestoneGC = 26;
  if (live && (result === 'won' || (previousCountGC < milestoneGC && progressGC >= milestoneGC))) {
    const receipt = JSON.stringify([game.cards, game.variant, game.rules]);
    window.GamesChestCoins?.submit(receipt, { progress:progressGC, won:result === 'won' });
  }
  previousCountGC = progressGC;
  recordResult(result);
  save();
  render();
  GameVictory(false);
  return result;
}

function animateMove(flights, mode, result) {
  motion.playSolitaire(flights, mode, {
    result,
    onWin: () => GameVictory(true, labels().win, felt),
    onLoss() {
      byId('defeat-reason').textContent = labels().noJumps;
      defeatWindow.render({ heading: labels().defeat, closeLabel: labels().close });
      defeatWindow.open();
    },
  });
}

function packetCards() {
  const cards = Array.from(hosts[WASTE].children);
  if (!hosts[PAIR].hidden) cards.push(topCard(PAIR));
  return cards;
}

// The old DOM is still present after the engine has committed the move.
// Capture it before rendering the new state, including the reserve refill.
function transition(from, to, mode, origins) {
  const undo = mode === 'undo';
  const turn = from === STOCK || to === STOCK;
  const src = source(from), dest = source(to);
  if (turn) {
    const toStock = undo ? game.piles[STOCK].length > 0 : !game.piles[WASTE].length;
    // Match from the exposed end when the last packet is shorter.
    const previous = toStock ? [] : packetCards().filter(node => node.querySelector('.gc-playing-card')).map(motion.capture);
    const starts = toStock ? packetCards().reverse().map(motion.capture) : motion.capture(topCard(STOCK));
    const result = commit(mode === 'move');
    lastFocus = topCard(STOCK);
    if (mode === 'move' && result !== 'lost') focusCard(STOCK);
    const flights = toStock
      ? starts.map(from => ({ from, to: topCard(STOCK), flip: true }))
      : packetCards().map((to, i, packet) => ({
          from: starts, to, flip: true, under: previous[previous.length - packet.length + i],
        }));
    animateMove(flights, !toStock && !undo ? 'deal' : mode, result);
    return;
  }
  const n = from >= 12 ? hosts[src].children.length : to >= 12 ? game.piles[dest].length : 1;
  const starts = origins ?? Array.from(hosts[src].children).slice(-n).map(motion.capture);
  const refill = !undo && columns.includes(src) && hosts[src].children.length === n && game.piles[src].length;
  const reserve = refill && motion.capture(topCard(RESERVE));
  const under = bases.includes(dest) ? motion.capture(topCard(dest)) : null;
  const result = commit(mode === 'move');
  lastFocus = topCard(dest);
  if (mode === 'move' && result !== 'lost') focusCard(dest);
  const ends = Array.from(hosts[dest].children).slice(-n);
  const flights = ends.map((to, i) => ({ from: starts[i], to, under }));
  if (reserve) flights.push({ from: reserve, to: topCard(src) });
  animateMove(flights, mode, result);
}

function play(from, to, origins) {
  if (clock.paused) return false;
  if (!act(game, from, to)) {
    byId('instructions').textContent = labels().invalid;
    return false;
  }
  transition(from, to, 'move', origins);
  return true;
}

for (const [action, button] of Object.entries(buttons)) {
  button.addEventListener('click', () => {
    if (clock.paused) return;
    const path = navigate(game, action);
    if (path) transition(...path, action);
  });
}

const order = mountHistoryOrder(byId('log-sort'), {
  list: byId('log'),
  onChange: renderMoves
});

function renderMoves() {
  const log = byId('log');
  byId('empty-log').hidden = game.cursor > 0;
  order.update(game.cursor, preferences.language);
  log.replaceChildren();
  const replay = deal(game.cards);
  const names = game.moves.slice(0, game.cursor).map(([from, to]) => {
    const pile = replay[source(from)];
    const name = from === STOCK ? (pile.length ? labels().draw + ' × ' + Math.min(3, pile.length) : labels().recycle)
      : from >= 12 ? card(pile[0]).label + ' × ' + pile.length : card(pile.at(-1)).label;
    move(replay, from, to);
    return name;
  });
  for (let offset = 0; offset < game.cursor; offset++) {
    const i = order.index(offset);
    const [from, to] = game.moves[i];
    const row = document.createElement('li');
    row.dataset.gcHistoryAnchor = i;
    if (i === game.cursor - 1) row.setAttribute('aria-current', 'step');
    row.textContent = (i + 1) + '. ' + names[i] + (from === STOCK ? '' :
      ' · ' + pileName(source(from)) + (root.dir === 'rtl' ? ' ← ' : ' → ') + pileName(to));
    log.append(row);
  }
}

function renderHelpText(element, text) {
  const parts = text.split(/(\p{Nd}+[♥♦♣♠])/u);
  element.replaceChildren(...parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const symbol = part.at(-1);
    const example = document.createElement('bdi');
    example.dir = 'ltr';
    example.dataset.gcSuit = symbol;
    example.setAttribute('role', 'img');
    example.setAttribute('aria-label', part.slice(0, -1) + ' ' + labels().suits.split(' ')[suits.indexOf(symbol)]);
    example.textContent = part;
    return example;
  }));
}

function render() {
  clock.setLanguage(preferences.language);
  motion.cancel();
  const text = labels();
  root.lang = preferences.language;
  root.dir = preferences.language === 'ar' ? 'rtl' : 'ltr';
  document.title = text.title + ' · Games Chest';
  document.querySelector('meta[name="apple-mobile-web-app-title"]').content = text.title;
  const manifest = document.querySelector('link[rel="manifest"]');
  const path = preferences.language === 'pl' ? 'manifest.webmanifest' : 'manifest-' + preferences.language + '.webmanifest';
  if (manifest.getAttribute('href') !== path) manifest.href = path;
  root.dataset.theme = root.dataset.gcPalette = preferences.contrast ? 'contrast' : preferences.theme;
  if (scenicIds.includes(root.dataset.theme)) root.dataset.scenicReward = root.dataset.theme;
  else delete root.dataset.scenicReward;
  root.toggleAttribute('data-large-text', preferences.large);
  root.classList.toggle('larger', preferences.large);
  byId('language').value = preferences.language;
  byId('language').setAttribute('aria-label', text.language);
  byId('contrast').setAttribute('aria-pressed', preferences.contrast);
  byId('contrast').setAttribute('aria-label', text.highContrast);
  byId('large').checked = preferences.large;
  board.setAttribute('aria-label', text.title);
  byId('columns').setAttribute('aria-label', text.columns);
  byId('supply').setAttribute('aria-label', text.stock + ' · ' + text.reserve);
  byId('bases').setAttribute('aria-label', text.bases);
  toolbar.setAttribute('aria-label', text.title);
  for (const element of document.querySelectorAll('[data-copy]')) {
    const value = text[element.dataset.copy];
    if (element.closest('#help-dialog')) renderHelpText(element, value);
    else element.textContent = value;
  }
  byId('fullscreen').setAttribute('aria-pressed', fullscreen);
  byId("fullscreen").setAttribute("aria-label", fullscreen ? text.exitFullscreen : text.fullscreen);
  byId("help").setAttribute("aria-label", text.help);
  byId('fullscreen').querySelector('[data-gc-toolbar-label]').textContent = fullscreen ? text.exitFullscreen : text.fullscreen;
  updateTheme(gallery.catalogue.name(preferences.theme, preferences.language), text.theme);
  byId('theme').querySelector('.gc-theme-swatch').dataset.gcPalette = preferences.theme;
  updateNewGame({ label: text.newGame, optionsLabel: GamesChestNewGameDialog.replayLabel(preferences.language), confirmStart: pending() });
  renderHelp({ heading: text.help, closeLabel: text.close });
  const next = themes().find(entry => !entry.available);
  renderProgress({
    language: preferences.language, primary: { kind: 'completed', count: stats.completed },
    solitaire: () => ({
      outcomes: Object.values(progress.results).map(result => result === 'won' ? 'win' : 'loss'),
      lossLabel: text.losses,
      extraMetrics: [[text.attempts, stats.completed]],
    }),
    rewards: { total: scenicIds.length, unlocked: progress.unlocked.length,
      next: next && { name: next.label, ...next.reward, detail: next.reward.description } },
  });
  settings.render(preferences.language);
  settings.showSaveResult(!saveFailed, { scroll: false });
  byId('save-note').textContent = saveFailed ? text.saveError : '';
  for (const [key, button] of Object.entries(buttons)) {
    button.querySelector('[data-gc-toolbar-label]').textContent = undoRedoText(key, preferences.language);
    button.setAttribute("aria-label", undoRedoText(key, preferences.language));
  }
  renderUndoButtons(buttons, game.history, preferences.undo, clock.paused);
  shelf.querySelector('[data-gc-history-close]').setAttribute('aria-label', text.close);
  drawer.update('moves', () => renderMoves());
  refreshHeader();
  draw();
  refreshToolbar();
}
byId('language').addEventListener('change', event => changePreferences({ language: event.target.value }));
byId('contrast').addEventListener('click', () => changePreferences({ contrast: !preferences.contrast }));
byId('large').addEventListener('change', event => changePreferences({ large: event.target.checked }));
bindGamePageFullscreen(page, {
  useNative: () => false,
  onChange(active) {
    fullscreen = active;
    render();
  },
});

const { exportButton, importButton, file, status } = settings.backup;
exportButton.addEventListener('click', () => {
  try {
    const backup = GamesChestBackup.stringify(preferences, progress, schema);
    const url = URL.createObjectURL(new Blob([backup], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'demon.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { status.textContent = labels().saveError; }
});
let imported;
const confirmRestore = GamesChestDialogWindow.mountConfirmation(byId('restore'), {
  beforeConfirm() {
    mergeProgress(progress, imported.progress);
    stats = updateRewards(progress);
    changePreferences(imported.preferences);
    status.textContent = saveFailed ? labels().saveError : labels().backupDone;
  },
});
importButton.addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const source = file.files[0];
  if (!source) return;
  try {
    if (source.size > GamesChestBackup.maxBytes) throw Error();
    imported = GamesChestBackup.parse(await source.text(), schema);
    if (![...standardIds, ...imported.progress.unlocked].includes(imported.preferences.theme)) throw Error();
    byId('backup-preview').textContent = labels().backupPreview.replace('{count}', Object.keys(imported.progress.results).length);
    confirmRestore({ opener: importButton, heading: labels().backupImport, closeLabel: labels().close });
  } catch (error) {
    status.textContent = labels()[({ game: 'backupGame', version: 'backupVersion' })[error.code] ?? 'backupError'];
  } finally { file.value = ''; }
});
recordResult(outcome(game.piles));
save();
render();
GamesChestWelcome.mount({
  game: storageKey,
  destination: byId('settings').querySelector('.settings-body'),
  getTitle: language => (copy[language] ?? copy.en).welcome,
  getContent: language => copy[language].rules,
});

if (saved.match?.id !== game.id) showDeal();

// These classic scripts insert their panels before <main>, so start them after mountGamePage.
const { pwaInstall, pwaUpdate } = byId('game-entry').dataset;
for (const url of [pwaInstall, pwaUpdate]) {
  const script = document.createElement('script');
  script.src = url;
  if (url === pwaUpdate) script.dataset.versionUrl = 'version.json';
  document.head.append(script);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    console.warn('Games Chest: could not register the service worker.');
  });
}

window.GamesChestCoins?.configure({
  sky:()=>themes().find(entry=>entry.id==='starry-sky'),
  saved:()=>JSON.parse(localStorage.getItem(storageKey+'.progress'))?.unlocked?.includes('starry-sky'),
  grant() {
    if (!progress.unlocked.includes('starry-sky')) {
      progress.unlocked.push('starry-sky');
      save();
    }
  },
  use:()=>changePreferences({theme:'starry-sky',contrast:false}),
  units:()=>labels().bases || labels().base
});
