// BotArena built-in bots. Every bot is a plain function:
//   bid(state) -> an integer bid, or null to pass.
// state = {
//   order:        { index, size, ceiling, cost },   // cost = 3 points per unit
//   capacityLeft: number,                            // this bot's remaining capacity
//   ordersLeft:  number,                            // orders left including this one
//   leg:          1 | 2,                             // first or second playing
//   seat:         0 | 1,                             // 0 = home seat (wins ties)
//   rng:          () => number                       // deterministic random in [0, 1)
// }
// A bid is valid only if it is a whole number above cost, at most the
// ceiling, and the bot has enough capacity left. An invalid bid counts
// as a pass. The lowest valid bid wins; equal bids go to seat 0.
// Bots must be deterministic: the same state always gives the same bid.
(function (global) {
  'use strict';

  function canAfford(state) {
    return state.capacityLeft >= state.order.size;
  }

  function spread(state) {
    return state.order.ceiling - state.order.cost;
  }

  // Sprint — bids low to win volume. Always the minimum valid bid when
  // it can afford the order, so it wins as many orders as possible.
  function sprintBid(state) {
    if (!canAfford(state)) return null;
    var bid = state.order.cost + 1;
    if (bid > state.order.ceiling) return null;
    return bid;
  }

  // Marge v1 — bids for margin. Takes 70% of the room between cost and
  // ceiling, so it earns more per order but wins fewer of them.
  function margeV1Bid(state) {
    if (!canAfford(state)) return null;
    var room = spread(state);
    if (room <= 0) return null;
    var bid = state.order.cost + Math.max(1, Math.round(room * 0.7));
    if (bid > state.order.ceiling) bid = state.order.ceiling;
    if (bid <= state.order.cost) return null;
    return bid;
  }

  // Marge v2 — a leaner margin bot. Takes only 40% of the room, and when
  // capacity is running low it saves it for orders with a wide margin,
  // passing on thin ones. Compared with v1 it wins more orders at a
  // smaller profit each — the version comparison shows the difference.
  function margeV2Bid(state) {
    if (!canAfford(state)) return null;
    var room = spread(state);
    if (room <= 0) return null;
    if (state.capacityLeft < 8 && room < 3) return null;
    var bid = state.order.cost + Math.max(1, Math.round(room * 0.4));
    if (bid > state.order.ceiling) bid = state.order.ceiling;
    if (bid <= state.order.cost) return null;
    return bid;
  }

  // Taktik — adapts to the duel. With plenty of capacity left for the
  // orders remaining it bids low to bank volume; when capacity is tight
  // it only chases high-margin orders and bids high on them; in between
  // it takes half the room.
  function taktikBid(state) {
    if (!canAfford(state)) return null;
    var room = spread(state);
    if (room <= 0) return null;
    var tight = state.capacityLeft < state.ordersLeft;
    var plenty = state.capacityLeft >= state.ordersLeft * 2;
    var bid;
    if (plenty) {
      bid = state.order.cost + 1;
    } else if (tight) {
      if (room < 6) return null;
      bid = state.order.cost + Math.max(1, Math.round(room * 0.8));
    } else {
      bid = state.order.cost + Math.max(1, Math.round(room * 0.5));
    }
    if (bid > state.order.ceiling) bid = state.order.ceiling;
    if (bid <= state.order.cost) return null;
    return bid;
  }

  // Zufall-fix — seeded pseudo-random. Bids anywhere between the minimum
  // valid bid and the ceiling, and sometimes passes outright. The random
  // numbers come from state.rng, which the engine seeds from the duel
  // seed, the bot name, the leg and the order — so the same duel always
  // plays out the same way.
  function zufallBid(state) {
    if (!canAfford(state)) return null;
    var room = spread(state);
    if (room <= 0) return null;
    if (state.rng() < 0.15) return null;
    var bid = state.order.cost + 1 + Math.floor(state.rng() * room);
    if (bid > state.order.ceiling) bid = state.order.ceiling;
    return bid;
  }

  // A tunable custom bot for the developer page: take marginPct percent
  // of the room between cost and ceiling, and pass on orders whose room
  // is below minSpread. Parameters are numbers, so it stays deterministic.
  function makeCustomBot(marginPct, minSpread) {
    var pct = Math.max(0, Math.min(100, Number(marginPct) || 50)) / 100;
    var min = Math.max(0, Number(minSpread) || 0);
    function customBid(state) {
      if (!canAfford(state)) return null;
      var room = spread(state);
      if (room <= 0 || room < min) return null;
      var bid = state.order.cost + Math.max(1, Math.round(room * pct));
      if (bid > state.order.ceiling) bid = state.order.ceiling;
      if (bid <= state.order.cost) return null;
      return bid;
    }
    return {
      name: 'Custom (' + Math.round(pct * 100) + '% / ≥' + min + ')',
      version: 'custom',
      description: 'Your tunable bot: takes ' + Math.round(pct * 100) + '% of the margin room, passes when the room is under ' + min + ' points.',
      bid: customBid,
    };
  }

  function makeBot(name, version, description, bid) {
    return { name: name, version: version, description: description, bid: bid };
  }

  var BOTS = [
    makeBot('Sprint', 'v1', 'Bids low to win volume: always the minimum valid bid when it can afford the order.', sprintBid),
    makeBot('Marge', 'v1', 'Bids for margin: takes 70% of the room between cost and ceiling.', margeV1Bid),
    makeBot('Marge', 'v2', 'Leaner margin: takes 40% of the room and saves scarce capacity for wide-margin orders.', margeV2Bid),
    makeBot('Taktik', 'v1', 'Adapts: bids low when capacity is plentiful, chases only high-margin orders when it is tight.', taktikBid),
    makeBot('Zufall-fix', 'v1', 'Seeded pseudo-random: bids anywhere in the valid range, sometimes passes.', zufallBid),
  ];

  // The four reference bots the brief asks for, in display order.
  // Marge v2 is a second version of Marge, used by the version comparison.
  function referenceBots() {
    return [BOTS[0], BOTS[1], BOTS[3], BOTS[4]];
  }

  function botByName(name, version) {
    for (var i = 0; i < BOTS.length; i++) {
      if (BOTS[i].name === name && (!version || BOTS[i].version === version)) return BOTS[i];
    }
    return null;
  }

  global.BotArena = global.BotArena || {};
  global.BotArena.BOTS = BOTS;
  global.BotArena.referenceBots = referenceBots;
  global.BotArena.botByName = botByName;
  global.BotArena.makeCustomBot = makeCustomBot;
})(typeof window !== 'undefined' ? window : globalThis);
