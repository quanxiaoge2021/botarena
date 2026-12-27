// BotArena engine — deterministic sealed-bid delivery duels.
// Same seed + same two bots always produce exactly the same duel log.
// No network, no clock, no randomness outside the seed.
(function (global) {
  'use strict';

  var COST_PER_UNIT = 3; // points per capacity unit
  var START_CAPACITY = 24; // capacity units each bot starts with
  var ORDER_COUNT = 30; // delivery orders per leg

  // FNV-1a 32-bit hash of a string, returned as an unsigned integer.
  function hashString(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  // mulberry32: a small deterministic PRNG. Seed is a uint32.
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // FNV-1a 64-bit hash (BigInt) of a string, returned as 16 hex chars.
  function hash64(str) {
    var h = 0xcbf29ce484222325n;
    var prime = 0x100000001b3n;
    for (var i = 0; i < str.length; i++) {
      h ^= BigInt(str.charCodeAt(i));
      h = (h * prime) & 0xffffffffffffffffn;
    }
    var hex = h.toString(16);
    while (hex.length < 16) hex = '0' + hex;
    return hex;
  }

  // JSON with object keys sorted recursively, so the same log always
  // serialises to the same text and hashes the same way.
  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) {
      var parts = [];
      for (var i = 0; i < value.length; i++) parts.push(stableStringify(value[i]));
      return '[' + parts.join(',') + ']';
    }
    var keys = Object.keys(value).sort();
    var out = [];
    for (var j = 0; j < keys.length; j++) {
      out.push(JSON.stringify(keys[j]) + ':' + stableStringify(value[keys[j]]));
    }
    return '{' + out.join(',') + '}';
  }

  // Generate the 30 orders of a duel from its seed.
  // Size 1-5 capacity units, price ceiling 8-28 points.
  function generateOrders(seed) {
    var rng = mulberry32(hashString('orders|' + seed));
    var orders = [];
    for (var i = 0; i < ORDER_COUNT; i++) {
      var size = 1 + Math.floor(rng() * 5);
      var ceiling = 8 + Math.floor(rng() * 21);
      orders.push({ index: i, size: size, ceiling: ceiling, cost: size * COST_PER_UNIT });
    }
    return orders;
  }

  // A bid is valid only when it is an integer above the bot's cost,
  // at most the price ceiling, and the bot has enough capacity left.
  function validateBid(bid, order, capacityLeft) {
    if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
    if (typeof bid !== 'number' || !Number.isInteger(bid)) {
      return { valid: false, reason: 'bid is not a whole number' };
    }
    if (bid <= order.cost) {
      return { valid: false, reason: 'bid ' + bid + ' is at or below cost ' + order.cost };
    }
    if (bid > order.ceiling) {
      return { valid: false, reason: 'bid ' + bid + ' is above the ceiling ' + order.ceiling };
    }
    if (capacityLeft < order.size) {
      return { valid: false, reason: 'only ' + capacityLeft + ' capacity left, needs ' + order.size };
    }
    return { valid: true, reason: 'valid' };
  }

  // Play one leg: the same 30 orders, with the two bots in fixed seats.
  // Seat 0 wins ties (fixed seat priority).
  function simulateLeg(botSeat0, botSeat1, orders, seed, leg) {
    var cap0 = START_CAPACITY;
    var cap1 = START_CAPACITY;
    var score0 = 0;
    var score1 = 0;
    var rows = [];
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      var ordersLeft = orders.length - i;
      var state0 = {
        order: { index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost },
        capacityLeft: cap0,
        ordersLeft: ordersLeft,
        leg: leg,
        seat: 0,
        rng: mulberry32(hashString(seed + '|' + botSeat0.name + '|leg' + leg + '|order' + i)),
      };
      var state1 = {
        order: { index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost },
        capacityLeft: cap1,
        ordersLeft: ordersLeft,
        leg: leg,
        seat: 1,
        rng: mulberry32(hashString(seed + '|' + botSeat1.name + '|leg' + leg + '|order' + i)),
      };
      var bid0 = null;
      var bid1 = null;
      try { bid0 = botSeat0.bid(state0); } catch (e) { bid0 = null; }
      try { bid1 = botSeat1.bid(state1); } catch (e) { bid1 = null; }
      var check0 = validateBid(bid0, order, cap0);
      var check1 = validateBid(bid1, order, cap1);

      var winner = null;
      var winReason = '';
      if (check0.valid && check1.valid) {
        if (bid0 < bid1) {
          winner = 0;
          winReason = bid0 + ' beats ' + bid1 + ' — lowest valid bid wins';
        } else if (bid1 < bid0) {
          winner = 1;
          winReason = bid1 + ' beats ' + bid0 + ' — lowest valid bid wins';
        } else {
          winner = 0;
          winReason = 'tie at ' + bid0 + ' — seat 0 (' + botSeat0.name + ') wins on seat priority';
        }
      } else if (check0.valid) {
        winner = 0;
        winReason = 'only valid bid (' + bid0 + ')';
      } else if (check1.valid) {
        winner = 1;
        winReason = 'only valid bid (' + bid1 + ')';
      } else {
        winner = null;
        var why0 = check0.reason;
        var why1 = check1.reason;
        winReason = 'no valid bid — ' + botSeat0.name + ' ' + why0 + '; ' + botSeat1.name + ' ' + why1;
      }

      var earned = 0;
      if (winner === 0) {
        cap0 -= order.size;
        earned = bid0 - order.cost;
        score0 += earned;
      } else if (winner === 1) {
        cap1 -= order.size;
        earned = bid1 - order.cost;
        score1 += earned;
      }

      rows.push({
        leg: leg,
        index: (leg - 1) * orders.length + i,
        orderIndex: i,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        bid0: check0.valid ? bid0 : bid0,
        bid1: check1.valid ? bid1 : bid1,
        valid0: check0.valid,
        valid1: check1.valid,
        reason0: check0.reason,
        reason1: check1.reason,
        winner: winner,
        winnerName: winner === 0 ? botSeat0.name : winner === 1 ? botSeat1.name : null,
        winReason: winReason,
        earned: earned,
        capacity0: cap0,
        capacity1: cap1,
        score0: score0,
        score1: score1,
      });
    }
    return {
      leg: leg,
      seat0: botSeat0.name,
      seat1: botSeat1.name,
      score0: score0,
      score1: score1,
      capacity0: cap0,
      capacity1: cap1,
      rows: rows,
    };
  }

  // Play a full duel: the same 30 orders twice, seats swapped the second time.
  // Each bot starts each leg with a fresh 24 capacity units.
  function simulateDuel(botA, botB, seed) {
    var orders = generateOrders(seed);
    var leg1 = simulateLeg(botA, botB, orders, seed, 1);
    var leg2 = simulateLeg(botB, botA, orders, seed, 2);
    // Totals are per bot, across both legs.
    var totalA = leg1.score0 + leg2.score1;
    var totalB = leg1.score1 + leg2.score0;
    var winner = null;
    if (totalA > totalB) winner = botA.name;
    else if (totalB > totalA) winner = botB.name;
    var log = {
      version: 1,
      seed: seed,
      botA: botA.name,
      botB: botB.name,
      orders: orders,
      legs: [leg1, leg2],
      totalA: totalA,
      totalB: totalB,
      winner: winner,
      draw: winner === null,
    };
    log.hash = hash64(stableStringify(log));
    return log;
  }

  // A short, human-readable summary of one order row, for the replay screen.
  function describeRow(row, seat0Name, seat1Name) {
    var parts = [];
    parts.push('Order ' + (row.orderIndex + 1) + ' — ' + row.size + ' units, ceiling ' + row.ceiling + ', cost ' + row.cost + '.');
    parts.push(seat0Name + ' bids ' + (row.bid0 === null ? 'pass' : row.bid0) + (row.valid0 ? '' : ' (' + row.reason0 + ')') + '.');
    parts.push(seat1Name + ' bids ' + (row.bid1 === null ? 'pass' : row.bid1) + (row.valid1 ? '' : ' (' + row.reason1 + ')') + '.');
    if (row.winner === null) {
      parts.push('Nobody wins the order.');
    } else {
      parts.push(row.winnerName + ' wins it: ' + row.winReason + ', earns ' + row.earned + ' point' + (row.earned === 1 ? '' : 's') + '.');
    }
    return parts.join(' ');
  }

  global.BotArena = global.BotArena || {};
  global.BotArena.Engine = {
    COST_PER_UNIT: COST_PER_UNIT,
    START_CAPACITY: START_CAPACITY,
    ORDER_COUNT: ORDER_COUNT,
    hashString: hashString,
    mulberry32: mulberry32,
    hash64: hash64,
    stableStringify: stableStringify,
    generateOrders: generateOrders,
    validateBid: validateBid,
    simulateLeg: simulateLeg,
    simulateDuel: simulateDuel,
    describeRow: describeRow,
  };
})(typeof window !== 'undefined' ? window : globalThis);
