// Each pile is stored bottom to top. Only the exposed card and the first
// card of a complete column are handles, never an intermediate suffix.
export const suits = ['♣', '♦', '♠', '♥'];
export const rank = card => card % 13 + 1;
export const suit = card => Math.floor(card / 13);
export const deck = Array.from({ length: 52 }, (_, i) => i);
export const validDeck = cards => Array.isArray(cards) && cards.length === 52 &&
  new Set(cards).size === 52 && cards.every(card => deck.includes(card));

export const columns = [0, 1, 2, 3];
export const bases = [4, 5, 6, 7];
export const RESERVE = 8, WASTE = 9, PAIR = 10, STOCK = 11;
export const whole = i => 12 + i;
export const source = ref => ref >= 12 ? ref - 12 : ref;
export const baseRank = piles => rank(piles[4][0]);
export const baseSuit = (piles, i) => (suit(piles[4][0]) + i - 4) % 4;
export const collected = piles => bases.reduce((sum, i) => sum + piles[i].length, 0);
const sources = [...columns, ...columns.map(whole), RESERVE, WASTE, PAIR];
const destinations = [...columns, ...bases];

export function deal(cards) {
  return [
    ...cards.slice(13, 17).map(card => [card]),
    [cards[17]], [], [], [],
    cards.slice(0, 13), [], [], cards.slice(18).reverse(),
  ];
}

export function accepts(piles, from, to) {
  if (!sources.includes(from) || !destinations.includes(to) || source(from) === to) return false;
  const pile = piles[source(from)];
  const all = from >= 12;
  if (!pile.length || (all && pile.length < 2)) return false;
  const card = all ? pile[0] : pile.at(-1);
  if (bases.includes(to)) {
    return !all && suit(card) === baseSuit(piles, to) && piles[to].length < 13 &&
      rank(card) === (baseRank(piles) - 1 + piles[to].length) % 13 + 1;
  }
  const onto = piles[to].at(-1);
  if (onto === undefined) return !piles[RESERVE].length;
  return suit(card) % 2 !== suit(onto) % 2 && rank(onto) === rank(card) % 13 + 1;
}

export const targets = (piles, from) => destinations.filter(to => accepts(piles, from, to));

function turn(piles) {
  const stock = piles[STOCK], waste = piles[WASTE];
  if (!stock.length) {
    // When the last packet was a pair, PAIR holds the last card drawn.
    stock.push(...piles[PAIR].splice(0), ...waste.splice(0).reverse());
  } else if (stock.length === 2) {
    waste.push(stock.pop());
    piles[PAIR].push(stock.pop());
  } else {
    for (let i = 0; i < 3 && stock.length; i++) waste.push(stock.pop());
  }
}

export function move(piles, from, to) {
  if (from === STOCK && to === WASTE) {
    if (!piles[STOCK].length && !piles[WASTE].length && !piles[PAIR].length) return false;
    turn(piles);
    return true;
  }
  if (!accepts(piles, from, to)) return false;
  const pile = piles[source(from)];
  piles[to].push(...pile.splice(from >= 12 ? 0 : -1));
  if (columns.includes(source(from)) && !pile.length && piles[RESERVE].length) {
    pile.push(piles[RESERVE].pop());
  }
  // If the earlier card of the pair was played, the other still covers
  // the previous packet. It becomes the normal exposed waste card.
  if (from === WASTE && piles[PAIR].length) pile.push(piles[PAIR].pop());
  return true;
}

export function outcome(piles) {
  if (collected(piles) === 52) return 'won';
  if (piles[STOCK].length) return null;
  return hasPlayableMove(piles) ? null : 'lost';
}

// Check only at a fresh deal or the end of a pass. Without a play,
// every full pass exposes the same cards in the same order.
function hasPlayableMove(piles) {
  const productive = from => targets(piles, from).some(to =>
    !columns.includes(to) || piles[to].length || !columns.includes(source(from)) ||
    (from < 4 && piles[from].length > 1));
  if (sources.some(productive)) return true;
  const test = piles.map(pile => pile.slice());
  if (!test[STOCK].length) turn(test);
  while (test[STOCK].length) {
    turn(test);
    if (targets(test, WASTE).length || targets(test, PAIR).length) return true;
  }
  return false;
}

export function shuffle() {
  const cards = deck.slice();
  do {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
  } while (!hasPlayableMove(deal(cards)));
  return cards;
}
