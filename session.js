import { deal, move, shuffle, validDeck, STOCK, WASTE, PAIR } from './engine.js';
import { createUndoHistory } from './vendor/games-chest-ui/shared-undo-redo.js?v=1.21.2-03e1919a93a5';

export const validId = id => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

// Packet boundaries are presentation data. Derive them from the same moves as
// the piles so that playing through to an earlier packet restores its true size.
function initial(cards) {
  return { piles: deal(cards), packets: [] };
}

function advance({ piles, packets }, from, to) {
  const before = piles[STOCK].length;
  if (!move(piles, from, to)) return false;
  if (from === STOCK) {
    if (before) packets.push(before - piles[STOCK].length);
    else packets.length = 0;
  } else if (from === WASTE || from === PAIR) {
    if (--packets[packets.length - 1] === 0) packets.pop();
  }
  return true;
}

// Store the deal and a single move list. Rebuild the undo/redo cursor by replaying
// legal actions so an imported or damaged save cannot introduce duplicate cards.
export function resume(data) {
  const { id, cards, moves, cursor } = data ?? {};
  if (!validId(id) || !validDeck(cards) || !Array.isArray(moves) ||
      !Number.isInteger(cursor) || cursor < 0 || cursor > moves.length) return newMatch();
  const state = initial(cards);
  const history = createUndoHistory(null, Infinity);
  let current;
  for (const [i, step] of moves.entries()) {
    if (i === cursor) current = structuredClone(state);
    if (!Array.isArray(step) || step.length !== 2 || !advance(state, ...step)) return newMatch();
    history.remember(i);
  }
  for (let i = moves.length; i > cursor; i--) history.undo(i);
  return { id, cards, moves, cursor, ...(current ?? state), history };
}

export function newMatch() {
  return resume({ id: crypto.randomUUID(), cards: shuffle(), moves: [], cursor: 0 });
}

export function snapshot({ id, cards, moves, cursor }) {
  return { id, cards, moves, cursor };
}

export function act(game, from, to) {
  if (!advance(game, from, to)) return false;
  game.history.remember(game.cursor);
  game.moves.splice(game.cursor, Infinity, [from, to]);
  game.cursor++;
  return true;
}

export function navigate(game, action) {
  const cursor = game.history[action](game.cursor);
  if (cursor === undefined) return;
  const [from, to] = game.moves[Math.min(cursor, game.cursor)];
  game.cursor = cursor;
  if (action === 'redo') {
    advance(game, from, to);
    return [from, to];
  }
  Object.assign(game, initial(game.cards));
  for (let i = 0; i < cursor; i++) advance(game, ...game.moves[i]);
  return [to, from];
}
