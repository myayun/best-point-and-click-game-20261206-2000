/* The Last Light of Gull Rock — a point and click adventure.
 *
 * You are Wren, apprentice keeper of the Gull Rock lighthouse. Dusk is
 * falling, a storm is coming, and the supply ship Kestrel is due before
 * dark. The great lamp is cold. Light it before she reaches the rocks.
 *
 * All art is painted in code on a canvas. No images, no fonts, no files
 * beyond this one script, no network requests. Sounds are synthesized
 * with the Web Audio API. Play with mouse or keyboard (Tab / arrows to
 * move between hotspots, Enter to use, 1 / 2 to pick an inventory item,
 * Esc to close dialogue, M to mute, R to play again after the ending).
 */
(function () {
  'use strict';

  var W = 1280, H = 720;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  /* ---------- tiny deterministic RNG so the painted scene is stable ---------- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rng = mulberry32(20261206);
  var speckles = [];
  for (var i = 0; i < 260; i++) {
    speckles.push({ x: rng() * W, y: rng() * 300, r: 0.4 + rng() * 1.4, p: rng() * 6.28, s: 0.4 + rng() * 1.2 });
  }
  var grains = [];
  for (var j = 0; j < 420; j++) {
    grains.push({ x: rng() * W, y: 470 + rng() * 250, r: 0.5 + rng() * 1.6, a: 0.05 + rng() * 0.12 });
  }

  /* ---------- sound: everything synthesized, nothing loaded ---------- */
  var audioCtx = null, muted = false;
  function ac() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    var c = ac(); if (!c) return;
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, c.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.08, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g); g.connect(c.destination);
    o.start(); o.stop(c.currentTime + dur);
  }
  function sfx(name) {
    if (name === 'pickup') { tone(660, 0.12, 'triangle', 0.09); setTimeout(function () { tone(880, 0.16, 'triangle', 0.09); }, 90); }
    else if (name === 'door') { tone(140, 0.5, 'sawtooth', 0.05, 70); tone(90, 0.6, 'square', 0.03, 60); }
    else if (name === 'pour') { tone(300, 0.4, 'sine', 0.05, 520); }
    else if (name === 'light') { tone(220, 0.9, 'sine', 0.08, 880); setTimeout(function () { tone(1320, 0.5, 'sine', 0.05); }, 250); }
    else if (name === 'horn') { tone(98, 1.4, 'sawtooth', 0.06, 92); tone(147, 1.4, 'sawtooth', 0.04, 138); }
    else if (name === 'click') { tone(520, 0.05, 'square', 0.04); }
    else if (name === 'error') { tone(180, 0.18, 'square', 0.05, 140); }
  }

  /* ---------- state ---------- */
  var state = {
    startedAt: Date.now(),
    hasOil: false, hasKey: false,
    doorOpen: false, lampOiled: false, lampLit: false,
    won: false, wonAt: 0,
    selected: null,          // 'oil' | 'key' | null
    focusIdx: 0,             // keyboard focus into visibleHotspots()
    hoverId: null,
    mouse: { x: -1, y: -1 },
    time: 0,                 // seconds since load, drives animation
    dialogue: null,          // { speaker, text, shown, done }
    dialogueQueue: [],
  };

  /* ---------- dialogue ---------- */
  function say(speaker, text) {
    state.dialogueQueue.push({ speaker: speaker, text: text });
    if (!state.dialogue) nextDialogue();
  }
  function nextDialogue() {
    var d = state.dialogueQueue.shift();
    if (!d) { state.dialogue = null; return; }
    state.dialogue = { speaker: d.speaker, text: d.text, shown: 0, done: false };
  }
  function advanceDialogue() {
    if (!state.dialogue) return false;
    if (!state.dialogue.done) { state.dialogue.shown = state.dialogue.text.length; state.dialogue.done = true; return true; }
    nextDialogue();
    return true;
  }

  /* ---------- hotspots ---------- */
  // rect: [x, y, w, h] in canvas pixels. visible() gates each one.
  var HOTSPOTS = [
    {
      id: 'oil', label: 'Oil can', rect: [338, 548, 72, 62],
      visible: function () { return !state.hasOil; },
      hint: 'A dented oil can on the crate',
      use: function () {
        state.hasOil = true; sfx('pickup');
        say('Wren', 'The oil can — heavy, and still half full. Good. The lamp drinks oil before it drinks fire.');
      }
    },
    {
      id: 'key', label: 'Brass key', rect: [218, 418, 34, 36],
      visible: function () { return !state.hasKey; },
      hint: 'A brass key on its hook by the door',
      use: function () {
        state.hasKey = true; sfx('pickup');
        say('Wren', 'The brass key, warm from the cottage wall. It opens the lamp room door.');
      }
    },
    {
      id: 'journal', label: "Keeper's journal", rect: [66, 536, 78, 66],
      visible: function () { return true; },
      hint: "The keeper's journal, left open on the barrel",
      use: function () {
        say('Journal', '"Oil in the can. Key on its hook. The lamp drinks oil before it drinks fire. Mind the rocks, mind the Kestrel, mind the light." — E., keeper of Gull Rock.');
      }
    },
    {
      id: 'door', label: 'Lamp room door', rect: [196, 478, 76, 126],
      visible: function () { return true; },
      hint: 'The lamp room door, up the tower stairs',
      use: function (item) {
        if (item === 'oil') { sfx('error'); say('Wren', 'Oil on the hinges will not open a locked door. The key will.'); return; }
        if (state.doorOpen) { say('Wren', 'The door stands open. The stairs wind up to the lamp room.'); return; }
        if (item === 'key' || state.hasKey) {
          state.doorOpen = true; sfx('door');
          say('Wren', 'The key turns with a rusty sigh. The door swings open — cold air, and the smell of oil and old storms.');
        } else {
          sfx('error');
          say('Wren', 'Locked. The brass key hangs by the cottage door — it must be here somewhere.');
        }
      }
    },
    {
      id: 'lamp', label: 'The great lamp', rect: [906, 138, 128, 84],
      visible: function () { return true; },
      hint: 'The great lamp, dark in its glass house',
      use: function (item) {
        if (state.lampLit) { say('Wren', 'Burning bright. The beam is out over the water, where it belongs.'); return; }
        if (!state.doorOpen) { sfx('error'); say('Wren', 'The lamp room is high above, behind a locked door. One thing at a time.'); return; }
        if (item === 'key') { sfx('error'); say('Wren', 'The key does not fit the lamp — it belongs to a door.'); return; }
        if (item === 'oil' || state.hasOil) {
          if (!state.lampOiled) {
            state.lampOiled = true; state.hasOil = false; state.selected = null; sfx('pour');
            say('Wren', 'You pour the oil in slow and careful. The wick darkens, drinking it up. Now — a flame.');
            return;
          }
        }
        if (!state.lampOiled) { sfx('error'); say('Wren', 'The great lamp, cold and dry. It needs oil before it will take a flame.'); return; }
        // Oiled and ready: light it with Wren's own storm lantern.
        state.lampLit = true; state.won = true; state.wonAt = Date.now(); sfx('light');
        setTimeout(function () { sfx('horn'); }, 900);
        say('Wren', 'Wren lifts her storm lantern to the wick — and the great lamp catches. Light floods the glass house and spills out over the sea.');
      }
    },
    {
      id: 'ship', label: 'The Kestrel', rect: [396, 458, 148, 48],
      visible: function () { return true; },
      hint: 'The supply ship Kestrel, running before the storm',
      use: function () {
        if (state.lampLit) say('Wren', 'There she is — turning for the harbour light. She has seen us. The Kestrel is safe.');
        else say('Wren', 'The Kestrel, running before the storm. She will be on the rocks in minutes if the light stays dark.');
      }
    },
  ];

  function visibleHotspots() { return HOTSPOTS.filter(function (h) { return h.visible(); }); }
  function hotspotAt(x, y) {
    var list = visibleHotspots();
    for (var i = list.length - 1; i >= 0; i--) {
      var r = list[i].rect;
      if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) return list[i];
    }
    return null;
  }
  function useHotspot(h) {
    if (!h) return;
    var item = state.selected;
    if (item) state.selected = null;
    h.use(item);
  }

  /* ---------- inventory ---------- */
  var ITEMS = [
    { id: 'oil', name: 'Oil can', color: '#c8a24a' },
    { id: 'key', name: 'Brass key', color: '#e8c96a' },
  ];
  function inventory() {
    var out = [];
    if (state.hasOil) out.push(ITEMS[0]);
    if (state.hasKey) out.push(ITEMS[1]);
    return out;
  }
  function slotRect(i) { return [492 + i * 100, 648, 92, 56]; }
  function itemAtSlot(x, y) {
    var inv = inventory();
    for (var i = 0; i < inv.length; i++) {
      var r = slotRect(i);
      if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) return inv[i];
    }
    return null;
  }

  /* ---------- painting ---------- */
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function drawSky() {
    var g = ctx.createLinearGradient(0, 0, 0, 480);
    g.addColorStop(0, '#171233');
    g.addColorStop(0.45, '#3a2358');
    g.addColorStop(0.75, '#8a4a5e');
    g.addColorStop(1, '#e08a4e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 480);
    // stars, fading in as the eye goes up
    for (var i = 0; i < speckles.length; i++) {
      var s = speckles[i];
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(state.time * s.s + s.p));
      ctx.globalAlpha = tw * (1 - s.y / 340);
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // moon
    ctx.fillStyle = '#f4ead0';
    ctx.beginPath(); ctx.arc(1120, 92, 34, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(23,18,51,0.55)';
    ctx.beginPath(); ctx.arc(1108, 84, 30, 0, 6.29); ctx.fill();
    // slow clouds, painted as overlapping ellipses
    ctx.fillStyle = 'rgba(58,35,88,0.75)';
    for (var c = 0; c < 4; c++) {
      var cx = ((c * 330 + state.time * (6 + c * 2)) % 1500) - 120;
      var cy = 70 + c * 62;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 150, 26, 0, 0, 6.29);
      ctx.ellipse(cx + 90, cy + 12, 110, 20, 0, 0, 6.29);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(224,138,78,0.35)';
    ctx.beginPath(); ctx.ellipse(640, 462, 700, 26, 0, 0, 6.29); ctx.fill();
  }

  function drawSea() {
    var g = ctx.createLinearGradient(0, 470, 0, H);
    g.addColorStop(0, '#274b63');
    g.addColorStop(0.5, '#16324a');
    g.addColorStop(1, '#0a1c30');
    ctx.fillStyle = g;
    ctx.fillRect(0, 470, W, H - 470);
    // sun's last road on the water
    ctx.fillStyle = 'rgba(224,138,78,0.28)';
    ctx.beginPath();
    ctx.moveTo(560, 470); ctx.lineTo(760, 470); ctx.lineTo(900, 720); ctx.lineTo(420, 720); ctx.closePath(); ctx.fill();
    // waves
    ctx.strokeStyle = 'rgba(190,220,235,0.35)';
    ctx.lineWidth = 2;
    for (var row = 0; row < 5; row++) {
      var y = 500 + row * 44;
      ctx.beginPath();
      for (var x = 0; x <= W; x += 16) {
        var yy = y + Math.sin(x * 0.02 + state.time * (1.1 + row * 0.22) + row * 1.7) * 5;
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    for (var i = 0; i < grains.length; i++) {
      var gr = grains[i];
      ctx.globalAlpha = gr.a;
      ctx.fillStyle = '#cfe4ee';
      ctx.beginPath(); ctx.arc(gr.x, gr.y, gr.r, 0, 6.29); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawShip() {
    // The Kestrel: small supply ship on the horizon, bobbing, edging closer.
    // She sails the open water left of the lighthouse, clear of the cottage.
    var bx = 460 + Math.sin(state.time * 0.5) * 6;
    var by = 484 + Math.sin(state.time * 1.3) * 2.5;
    var lean = state.lampLit ? -0.06 : 0.05;
    ctx.save();
    ctx.translate(bx, by); ctx.rotate(lean);
    ctx.fillStyle = '#1c1210';
    ctx.beginPath(); ctx.moveTo(-58, 0); ctx.lineTo(58, 0); ctx.lineTo(44, 14); ctx.lineTo(-44, 14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a2a1c'; ctx.fillRect(-46, -4, 92, 5);
    ctx.fillStyle = '#2c1e14'; ctx.fillRect(-4, -52, 5, 52);
    ctx.fillStyle = state.lampLit ? '#f4e6c0' : '#d8cdb4';
    ctx.beginPath(); ctx.moveTo(2, -50); ctx.lineTo(2, -8); ctx.lineTo(44, -8); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-2, -44); ctx.lineTo(-2, -10); ctx.lineTo(-34, -10); ctx.closePath(); ctx.fill();
    // running lights
    ctx.fillStyle = state.lampLit ? '#ffd76a' : '#ff5a4a';
    ctx.beginPath(); ctx.arc(52, -6, 3, 0, 6.29); ctx.fill();
    ctx.restore();
  }

  function drawCliff() {
    // foreground rock the path runs over
    ctx.fillStyle = '#241a20';
    ctx.beginPath();
    ctx.moveTo(0, 720); ctx.lineTo(0, 600);
    ctx.lineTo(180, 566); ctx.lineTo(360, 588); ctx.lineTo(520, 566);
    ctx.lineTo(700, 600); ctx.lineTo(880, 580); ctx.lineTo(1080, 604);
    ctx.lineTo(1280, 584); ctx.lineTo(1280, 720); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2e2229';
    ctx.beginPath();
    ctx.moveTo(0, 720); ctx.lineTo(0, 660);
    ctx.lineTo(220, 632); ctx.lineTo(480, 660); ctx.lineTo(760, 636);
    ctx.lineTo(1040, 664); ctx.lineTo(1280, 640); ctx.lineTo(1280, 720); ctx.closePath(); ctx.fill();
    // path stones
    ctx.fillStyle = 'rgba(216,205,180,0.25)';
    for (var i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.ellipse(420 + i * 62, 628 + (i % 2) * 10, 26, 8, 0, 0, 6.29); ctx.fill();
    }
    // tufts of sea grass
    ctx.strokeStyle = '#4a5a3a'; ctx.lineWidth = 2;
    for (var t = 0; t < 14; t++) {
      var gx = 40 + t * 92 + Math.sin(t * 7.3) * 20, gy = 640 + (t % 3) * 18;
      ctx.beginPath();
      ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx - 6, gy - 18, gx - 12, gy - 26);
      ctx.moveTo(gx + 4, gy); ctx.quadraticCurveTo(gx + 4, gy - 20, gx + 8, gy - 30);
      ctx.moveTo(gx + 8, gy); ctx.quadraticCurveTo(gx + 14, gy - 16, gx + 20, gy - 22);
      ctx.stroke();
    }
  }

  function drawCottage() {
    // keeper's cottage, left, stone walls and a slate roof
    ctx.fillStyle = '#3d3230';
    ctx.fillRect(60, 452, 250, 150);
    ctx.fillStyle = '#2a211f';
    ctx.beginPath(); ctx.moveTo(44, 456); ctx.lineTo(185, 380); ctx.lineTo(326, 456); ctx.closePath(); ctx.fill();
    // slate roof with a lighter ridge line at the peak
    ctx.strokeStyle = 'rgba(216,205,180,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(185, 380); ctx.lineTo(185, 392); ctx.stroke();
    // warm window
    ctx.fillStyle = '#f4c96a';
    ctx.fillRect(96, 500, 44, 52);
    ctx.strokeStyle = '#2a211f'; ctx.lineWidth = 3;
    ctx.strokeRect(96, 500, 44, 52);
    ctx.beginPath(); ctx.moveTo(118, 500); ctx.lineTo(118, 552); ctx.moveTo(96, 526); ctx.lineTo(140, 526); ctx.stroke();
    // door
    ctx.fillStyle = state.doorOpen ? '#120d0b' : '#4a2f1e';
    ctx.fillRect(196, 478, 76, 124);
    ctx.strokeStyle = '#241812'; ctx.lineWidth = 3; ctx.strokeRect(196, 478, 76, 124);
    if (!state.doorOpen) {
      ctx.fillStyle = '#c8a24a'; ctx.beginPath(); ctx.arc(258, 542, 5, 0, 6.29); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.moveTo(196, 512); ctx.lineTo(272, 512); ctx.moveTo(196, 546); ctx.lineTo(272, 546); ctx.stroke();
    } else {
      // lamplight spilling from the open door
      ctx.fillStyle = 'rgba(244,201,106,0.25)';
      ctx.beginPath(); ctx.moveTo(196, 602); ctx.lineTo(272, 602); ctx.lineTo(300, 640); ctx.lineTo(168, 640); ctx.closePath(); ctx.fill();
    }
    // brass key on its hook on the wall above the door
    if (!state.hasKey) {
      ctx.strokeStyle = '#e8c96a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(235, 428, 5, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.arc(235, 442, 7, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(235, 449); ctx.lineTo(235, 458); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(235, 453); ctx.lineTo(243, 453); ctx.moveTo(235, 458); ctx.lineTo(243, 458); ctx.stroke();
    } else {
      ctx.strokeStyle = '#6a5a3a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(235, 428, 5, 0, 6.29); ctx.stroke();
    }
    // crate with the oil can
    ctx.fillStyle = '#5a4028';
    ctx.fillRect(338, 566, 72, 54);
    ctx.strokeStyle = '#3a2812'; ctx.lineWidth = 2; ctx.strokeRect(338, 566, 72, 54);
    ctx.beginPath(); ctx.moveTo(338, 566); ctx.lineTo(410, 620); ctx.moveTo(410, 566); ctx.lineTo(338, 620); ctx.stroke();
    if (!state.hasOil && !state.lampOiled) {
      ctx.fillStyle = '#c8a24a';
      rr(356, 528, 34, 30, 6); ctx.fill();
      ctx.fillStyle = '#8a6a2a'; ctx.fillRect(382, 520, 14, 8);
      ctx.fillStyle = '#e8c96a'; ctx.beginPath(); ctx.arc(366, 516, 4, 0, 6.29); ctx.fill();
    }
    // barrel with the journal
    ctx.fillStyle = '#4a3423';
    ctx.beginPath(); ctx.ellipse(105, 540, 40, 12, 0, 0, 6.29); ctx.fill();
    ctx.fillRect(65, 540, 80, 58);
    ctx.beginPath(); ctx.ellipse(105, 598, 40, 12, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#2c1e12'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(65, 560); ctx.lineTo(145, 560); ctx.moveTo(65, 580); ctx.lineTo(145, 580); ctx.stroke();
    ctx.fillStyle = '#e8dcc0';
    ctx.save(); ctx.translate(105, 534); ctx.rotate(-0.12);
    ctx.fillRect(-22, -14, 44, 28);
    ctx.strokeStyle = '#7a6a4a'; ctx.lineWidth = 1;
    for (var l = 0; l < 4; l++) { ctx.beginPath(); ctx.moveTo(-16, -8 + l * 6); ctx.lineTo(16, -8 + l * 6); ctx.stroke(); }
    ctx.restore();
  }

  function drawLighthouse() {
    // tower, banded white and rust-red, with a gallery and glass lamp room
    var tx = 880;
    ctx.fillStyle = '#20242e';
    ctx.beginPath(); ctx.moveTo(tx, 620); ctx.lineTo(tx + 180, 620); ctx.lineTo(tx + 168, 300); ctx.lineTo(tx + 12, 300); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ddd3c0';
    ctx.beginPath(); ctx.moveTo(tx + 6, 620); ctx.lineTo(tx + 174, 620); ctx.lineTo(tx + 164, 300); ctx.lineTo(tx + 16, 300); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a83c2e';
    ctx.beginPath(); ctx.moveTo(tx + 10, 540); ctx.lineTo(tx + 170, 540); ctx.lineTo(tx + 166, 460); ctx.lineTo(tx + 14, 460); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(tx + 14, 380); ctx.lineTo(tx + 166, 380); ctx.lineTo(tx + 162, 310); ctx.lineTo(tx + 18, 310); ctx.closePath(); ctx.fill();
    // a small tower window, lit
    ctx.fillStyle = '#f4c96a'; ctx.fillRect(tx + 82, 420, 16, 26);
    ctx.strokeStyle = '#20242e'; ctx.lineWidth = 2; ctx.strokeRect(tx + 82, 420, 16, 26);
    // gallery rail
    ctx.fillStyle = '#20242e'; ctx.fillRect(tx - 6, 288, 192, 14);
    ctx.strokeStyle = '#20242e'; ctx.lineWidth = 3;
    for (var i = 0; i < 9; i++) { ctx.beginPath(); ctx.moveTo(tx + 4 + i * 22, 288); ctx.lineTo(tx + 4 + i * 22, 268); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(tx - 6, 268); ctx.lineTo(tx + 186, 268); ctx.stroke();
    // neck joining the lamp room to the gallery so it does not float
    ctx.fillStyle = '#20242e';
    ctx.fillRect(tx + 34, 214, 112, 56);
    // lamp room: glass house
    var lit = state.lampLit;
    var glow = lit ? 0.75 + 0.25 * Math.sin(state.time * 3) : (state.lampOiled ? 0.18 : 0.06);
    ctx.fillStyle = lit ? '#ffe9a8' : (state.lampOiled ? '#8a7a4a' : '#1a2028');
    ctx.fillRect(tx + 26, 150, 128, 66);
    ctx.fillStyle = 'rgba(255,233,168,' + glow.toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(tx + 90, 183, 30 + glow * 16, 0, 6.29); ctx.fill();
    // lamp glass panes
    ctx.strokeStyle = '#20242e'; ctx.lineWidth = 4;
    ctx.strokeRect(tx + 26, 150, 128, 66);
    ctx.beginPath();
    ctx.moveTo(tx + 68, 150); ctx.lineTo(tx + 68, 216);
    ctx.moveTo(tx + 112, 150); ctx.lineTo(tx + 112, 216);
    ctx.stroke();
    // the lamp itself
    ctx.fillStyle = lit ? '#fff3c0' : '#3a3a30';
    ctx.beginPath(); ctx.arc(tx + 90, 183, 16, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#20242e'; ctx.fillRect(tx + 84, 200, 12, 14);
    // roof cap
    ctx.fillStyle = '#a83c2e';
    ctx.beginPath(); ctx.moveTo(tx + 18, 150); ctx.lineTo(tx + 90, 108); ctx.lineTo(tx + 162, 150); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8c96a'; ctx.beginPath(); ctx.arc(tx + 90, 104, 5, 0, 6.29); ctx.fill();
    // rotating beam once lit
    if (lit) {
      var ang = -0.5 + Math.sin(state.time * 0.7) * 0.55;
      var bx = tx + 90, by = 183;
      var grad = ctx.createLinearGradient(bx, by, bx + Math.cos(ang) * 560, by + Math.sin(ang) * 560);
      grad.addColorStop(0, 'rgba(255,233,168,0.55)');
      grad.addColorStop(1, 'rgba(255,233,168,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(ang - 0.10) * 560, by + Math.sin(ang - 0.10) * 560);
      ctx.lineTo(bx + Math.cos(ang + 0.10) * 560, by + Math.sin(ang + 0.10) * 560);
      ctx.closePath(); ctx.fill();
      // spill of light on the rocks
      ctx.fillStyle = 'rgba(255,233,168,0.20)';
      ctx.beginPath(); ctx.ellipse(tx + 90, 620, 150, 22, 0, 0, 6.29); ctx.fill();
    }
  }

  function drawWren() {
    // Wren, the apprentice keeper, standing on the rocks east of the tower
    // with her storm lantern, clear of the dialogue box and the hotspots.
    var bob = Math.sin(state.time * 1.6) * 2;
    var x = 1168, y = 612 + bob;
    ctx.save();
    ctx.translate(x, y);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(0, 4, 34, 7, 0, 0, 6.29); ctx.fill();
    // cloak
    ctx.fillStyle = '#3a4a5e';
    ctx.beginPath();
    ctx.moveTo(-14, -58); ctx.lineTo(14, -58); ctx.lineTo(24, 0); ctx.lineTo(-24, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2c3a4a';
    ctx.beginPath(); ctx.moveTo(-14, -58); ctx.lineTo(-24, 0); ctx.lineTo(-8, 0); ctx.lineTo(-4, -58); ctx.closePath(); ctx.fill();
    // belt and clasp
    ctx.fillStyle = '#c8a24a'; ctx.fillRect(-14, -22, 28, 4);
    ctx.beginPath(); ctx.arc(0, -20, 4, 0, 6.29); ctx.fill();
    // head and hood
    ctx.fillStyle = '#e8b98a';
    ctx.beginPath(); ctx.arc(0, -72, 12, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#3a4a5e';
    ctx.beginPath(); ctx.arc(0, -74, 14, Math.PI, 0); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-14, -74); ctx.lineTo(-20, -58); ctx.lineTo(-8, -66); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(14, -74); ctx.lineTo(20, -58); ctx.lineTo(8, -66); ctx.closePath(); ctx.fill();
    // hair
    ctx.fillStyle = '#6a3a22';
    ctx.beginPath(); ctx.arc(-4, -70, 12, Math.PI * 0.6, Math.PI * 1.5); ctx.fill();
    // arm holding the storm lantern out
    ctx.strokeStyle = '#3a4a5e'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(10, -50); ctx.lineTo(30, -38); ctx.stroke();
    // the storm lantern, warm
    ctx.fillStyle = '#20242e'; ctx.fillRect(28, -52, 18, 26);
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.arc(37, -39, 7 + Math.sin(state.time * 5) * 0.8, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,215,106,0.30)';
    ctx.beginPath(); ctx.arc(37, -39, 22 + Math.sin(state.time * 5) * 2, 0, 6.29); ctx.fill();
    // boots
    ctx.fillStyle = '#241812';
    ctx.fillRect(-12, -4, 10, 6); ctx.fillRect(2, -4, 10, 6);
    ctx.restore();
  }

  function drawHotspotMarkers() {
    var list = visibleHotspots();
    for (var i = 0; i < list.length; i++) {
      var h = list[i], r = h.rect;
      var cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2;
      var pulse = 1 + 0.12 * Math.sin(state.time * 3 + i * 1.3);
      var isHover = state.hoverId === h.id;
      var isFocus = list[state.focusIdx] === h && document.activeElement === canvas;
      ctx.strokeStyle = isHover || isFocus ? '#ffd76a' : 'rgba(255,215,106,0.75)';
      ctx.lineWidth = isHover || isFocus ? 3 : 2;
      ctx.beginPath(); ctx.arc(cx, cy, 26 * pulse, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 6.29);
      ctx.fillStyle = isHover || isFocus ? '#ffd76a' : 'rgba(255,215,106,0.9)'; ctx.fill();
      // label tag above the hotspot
      var label = h.label;
      ctx.font = 'bold 13px Georgia, serif';
      var tw = ctx.measureText(label).width;
      var lx = Math.max(4, Math.min(W - tw - 16, cx - tw / 2 - 8));
      var ly = r[1] - 30;
      ctx.fillStyle = 'rgba(10,8,20,0.82)';
      rr(lx, ly, tw + 16, 22, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,106,0.6)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText(label, lx + 8, ly + 15);
      // keyboard focus ring
      if (isFocus) {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(r[0] - 6, r[1] - 6, r[2] + 12, r[3] + 12);
        ctx.setLineDash([]);
      }
    }
    // hover tooltip with the hint line
    if (state.hoverId) {
      var hov = null;
      for (var k = 0; k < list.length; k++) if (list[k].id === state.hoverId) hov = list[k];
      if (hov) {
        ctx.font = 'italic 13px Georgia, serif';
        var hw = ctx.measureText(hov.hint).width;
        var hx = Math.max(8, Math.min(W - hw - 20, state.mouse.x + 14));
        var hy = Math.max(8, state.mouse.y - 34);
        ctx.fillStyle = 'rgba(10,8,20,0.9)';
        rr(hx, hy, hw + 16, 22, 5); ctx.fill();
        ctx.fillStyle = '#d8cdb4';
        ctx.fillText(hov.hint, hx + 8, hy + 15);
      }
    }
  }

  function drawHUD() {
    // title + objective checklist, top bar
    ctx.fillStyle = 'rgba(10,8,20,0.55)';
    ctx.fillRect(0, 0, W, 44);
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 19px Georgia, serif';
    ctx.fillText('The Last Light of Gull Rock', 16, 29);
    ctx.font = '13px Georgia, serif';
    ctx.fillStyle = '#d8cdb4';
    var steps = [
      ['Find the oil can', state.hasOil || state.lampOiled],
      ['Find the brass key', state.hasKey],
      ['Open the lamp room', state.doorOpen],
      ['Oil the lamp', state.lampOiled],
      ['Light the lamp', state.lampLit],
    ];
    var sx = W - 640;
    for (var i = 0; i < steps.length; i++) {
      var done = steps[i][1];
      ctx.fillStyle = done ? '#8fd08a' : '#8f86b8';
      ctx.fillText((done ? '✓ ' : '○ ') + steps[i][0], sx + i * 128, 29);
    }
  }

  function drawInventory() {
    ctx.fillStyle = 'rgba(10,8,20,0.78)';
    ctx.fillRect(0, 640, W, 80);
    ctx.strokeStyle = 'rgba(255,215,106,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 640); ctx.lineTo(W, 640); ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.font = 'bold 14px Georgia, serif';
    ctx.fillText('Inventory', 24, 668);
    ctx.font = '12px Georgia, serif';
    ctx.fillStyle = '#8f86b8';
    ctx.fillText('click an item, then click where to use it  ·  1 / 2 selects', 24, 690);
    var inv = inventory();
    for (var i = 0; i < 2; i++) {
      var r = slotRect(i);
      var filled = i < inv.length;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      rr(r[0], r[1], r[2], r[3], 6); ctx.fill();
      var sel = filled && state.selected === inv[i].id;
      ctx.strokeStyle = sel ? '#ffd76a' : 'rgba(255,215,106,0.4)';
      ctx.lineWidth = sel ? 3 : 1.5;
      ctx.stroke();
      if (filled) {
        drawItemIcon(inv[i].id, r[0] + 12, r[1] + 10);
        ctx.fillStyle = '#ffe9a8';
        ctx.font = '11px Georgia, serif';
        ctx.fillText(inv[i].name, r[0] + 38, r[1] + 24);
        ctx.fillStyle = '#8f86b8';
        ctx.fillText('[' + (i + 1) + ']', r[0] + 38, r[1] + 42);
      } else {
        ctx.fillStyle = 'rgba(143,134,184,0.6)';
        ctx.font = 'italic 12px Georgia, serif';
        ctx.fillText('empty', r[0] + 24, r[1] + 32);
      }
    }
    if (state.selected) {
      ctx.fillStyle = '#ffd76a';
      ctx.font = 'bold 13px Georgia, serif';
      var nm = state.selected === 'oil' ? 'Oil can' : 'Brass key';
      ctx.fillText('Holding: ' + nm + ' — click a hotspot to use it, Esc to put it away', 700, 682);
    }
    ctx.fillStyle = '#8f86b8';
    ctx.font = '12px Georgia, serif';
    ctx.fillText(muted ? 'M: sound off' : 'M: sound on', 1150, 682);
  }

  function drawItemIcon(id, x, y) {
    if (id === 'oil') {
      ctx.fillStyle = '#c8a24a';
      rr(x, y + 6, 22, 20, 4); ctx.fill();
      ctx.fillStyle = '#8a6a2a'; ctx.fillRect(x + 18, y, 9, 6);
      ctx.fillStyle = '#e8c96a'; ctx.beginPath(); ctx.arc(x + 6, y + 2, 3, 0, 6.29); ctx.fill();
    } else {
      ctx.strokeStyle = '#e8c96a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x + 8, y + 8, 6, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 8, y + 14); ctx.lineTo(x + 8, y + 26); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 8, y + 20); ctx.lineTo(x + 15, y + 20); ctx.moveTo(x + 8, y + 25); ctx.lineTo(x + 15, y + 25); ctx.stroke();
    }
  }

  function drawDialogue() {
    if (state.dialogue) {
      var d = state.dialogue;
      if (d.shown < d.text.length && !d.done) d.shown = Math.min(d.text.length, d.shown + 0.9);
      if (d.shown >= d.text.length) d.done = true;
      // Top-left panel: the scene below — character, cottage, hotspots —
      // stays fully visible while someone is talking.
      ctx.fillStyle = 'rgba(10,8,20,0.88)';
      rr(16, 52, 640, 140, 10); ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,106,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#ffd76a';
      ctx.font = 'bold 15px Georgia, serif';
      ctx.fillText(d.speaker, 40, 80);
      ctx.fillStyle = '#f4ead0';
      ctx.font = '16px Georgia, serif';
      wrapText(d.text.slice(0, Math.floor(d.shown)), 40, 106, 592, 22);
      ctx.fillStyle = '#8f86b8';
      ctx.font = 'italic 12px Georgia, serif';
      ctx.fillText(d.done ? 'click or press Enter to continue…' : '…', 40, 178);
    } else if (!state.won) {
      // objective line when no dialogue is open
      ctx.fillStyle = 'rgba(10,8,20,0.6)';
      rr(330, 596, 620, 30, 8); ctx.fill();
      ctx.fillStyle = '#d8cdb4';
      ctx.font = 'italic 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('Light the lamp before the Kestrel reaches the rocks.', 640, 616);
      ctx.textAlign = 'left';
    }
  }

  function wrapText(text, x, y, maxW, lh) {
    var words = text.split(' ');
    var line = '';
    var yy = y;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, yy);
        line = words[i];
        yy += lh;
      } else line = test;
    }
    ctx.fillText(line, x, yy);
  }

  function drawEnding() {
    if (!state.won) return;
    var secs = Math.floor((state.wonAt - state.startedAt) / 1000);
    var mm = Math.floor(secs / 60), ss = ('0' + (secs % 60)).slice(-2);
    ctx.fillStyle = 'rgba(8,6,18,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10,8,20,0.92)';
    rr(340, 210, 600, 260, 14); ctx.fill();
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('THE LIGHT IS LIT', 640, 272);
    ctx.fillStyle = '#f4ead0';
    ctx.font = '17px Georgia, serif';
    ctx.fillText('The Kestrel rounds the point, safe in the beam.', 640, 312);
    ctx.fillText('Gull Rock keeps its watch. The storm can come now.', 640, 340);
    ctx.fillStyle = '#8fd08a';
    ctx.font = '15px Georgia, serif';
    ctx.fillText('Finished in ' + mm + ':' + ss + '  ·  all five steps done', 640, 386);
    ctx.fillStyle = '#8f86b8';
    ctx.font = 'italic 14px Georgia, serif';
    ctx.fillText('Press R or click anywhere to play again', 640, 428);
    ctx.textAlign = 'left';
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawSky();
    drawSea();
    drawShip();
    drawLighthouse();
    drawCottage();
    drawCliff();
    drawWren();
    if (!state.won) drawHotspotMarkers();
    drawHUD();
    drawDialogue();
    drawInventory();
    drawEnding();
  }

  /* ---------- input ---------- */
  function toCanvas(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }
  canvas.addEventListener('mousemove', function (e) {
    var p = toCanvas(e);
    state.mouse = p;
    var h = hotspotAt(p.x, p.y);
    state.hoverId = h ? h.id : null;
    canvas.style.cursor = h ? 'pointer' : (itemAtSlot(p.x, p.y) ? 'pointer' : 'default');
  });
  canvas.addEventListener('click', function (e) {
    var p = toCanvas(e);
    if (state.won) {
      // A win can still have its last line on screen: close it first,
      // restart only on a click with nothing left to read.
      if (state.dialogue) { advanceDialogue(); return; }
      restart(); return;
    }
    if (state.dialogue) { advanceDialogue(); return; }
    var item = itemAtSlot(p.x, p.y);
    if (item) {
      state.selected = state.selected === item.id ? null : item.id;
      sfx('click');
      return;
    }
    var h = hotspotAt(p.x, p.y);
    if (h) useHotspot(h);
  });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); state.selected = null; });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'm' || e.key === 'M') { muted = !muted; return; }
    if (e.key === 'Escape') {
      if (state.dialogue) { advanceDialogue(); return; }
      state.selected = null;
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (state.dialogue) { advanceDialogue(); return; }
      if (state.won) { restart(); return; }
      var list = visibleHotspots();
      if (list.length) useHotspot(list[state.focusIdx % list.length]);
      return;
    }
    if (state.won) {
      if (e.key === 'r' || e.key === 'R') restart();
      return;
    }
    if (e.key === '1' || e.key === '2') {
      var inv = inventory();
      var idx = Number(e.key) - 1;
      if (inv[idx]) { state.selected = state.selected === inv[idx].id ? null : inv[idx].id; sfx('click'); }
      return;
    }
    if (e.key === 'Tab' || e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      var n = visibleHotspots().length;
      if (!n) return;
      var dir = (e.key === 'Tab' && e.shiftKey) || e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      state.focusIdx = (state.focusIdx + dir + n) % n;
      return;
    }
  });

  function restart() {
    state.hasOil = false; state.hasKey = false;
    state.doorOpen = false; state.lampOiled = false; state.lampLit = false;
    state.won = false; state.wonAt = 0;
    state.selected = null; state.focusIdx = 0;
    state.dialogue = null; state.dialogueQueue = [];
    state.startedAt = Date.now();
    say('Wren', 'Dusk already, and the lamp cold. The Kestrel is due before dark — if I don\'t light the lamp, she\'ll find the rocks instead of the harbour.');
  }

  /* ---------- debug handle for playtesting (state only, no cheats in UI) ---------- */
  window.GULLROCK = {
    state: state,
    hotspots: HOTSPOTS,
    visibleHotspots: visibleHotspots,
    inventory: inventory,
    restart: restart,
  };

  /* ---------- main loop ---------- */
  var startPerf = performance.now();
  var last = startPerf;
  function frame(now) {
    state.time = (now - startPerf) / 1000;
    last = now;
    draw();
    requestAnimationFrame(frame);
  }
  canvas.focus();
  say('Wren', 'Dusk already, and the lamp cold. The Kestrel is due before dark — if I don\'t light the lamp, she\'ll find the rocks instead of the harbour.');
  requestAnimationFrame(frame);
})();
