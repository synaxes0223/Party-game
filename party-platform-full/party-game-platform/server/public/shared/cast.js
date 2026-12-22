// cast.js
// The silly characters. Purely decorative: this file never touches game state
// and every drawing is aria-hidden.
//
// - A mascot is placed at the top of each .screen (see SCREENS) and the page
//   takes that game's colour through body[data-game].
// - Every player gets a face made from their name, the same on every device.
// - Eyes follow the pointer / the last tap.
//
// Mascots and moods depend only on which screen is showing, never on a
// player's role, so a glance at someone's phone gives nothing away.
(function () {
  const INK = "#21153a";
  const XMAS = (() => {
    const q = new URLSearchParams(location.search);
    return q.has("xmas") || q.get("from") === "christmas";
  })();

  // ---- faces ------------------------------------------------------------
  function eye(x, y, r, mood, lid) {
    const line = `fill="none" stroke="${lid.line || INK}" stroke-width="${r * 0.36}" stroke-linecap="round"`;
    if (mood === "sleep") return `<path d="M${x - r} ${y} q${r} ${r} ${2 * r} 0" ${line}/>`;
    if (mood === "happy") return `<path d="M${x - r} ${y + r * 0.4} q${r} ${-r * 1.7} ${2 * r} 0" ${line}/>`;
    if (mood === "dead") {
      const d = r * 0.7;
      return `<path d="M${x - d} ${y - d} l${2 * d} ${2 * d} M${x + d} ${y - d} l${-2 * d} ${2 * d}" ${line}/>`;
    }
    const pr = r * (mood === "shock" ? 0.3 : 0.54);
    const ball = `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><g class="pupil" style="--reach:${(r - pr) * 0.72}px"><circle cx="${x}" cy="${y}" r="${pr}" fill="${INK}"/><circle cx="${x + pr * 0.35}" cy="${y - pr * 0.4}" r="${pr * 0.3}" fill="#fff"/></g>`;
    const half = mood === "sneaky"
      ? `<path d="M${x - r - 1} ${y - r * 0.12} a${r + 1} ${r + 1} 0 0 1 ${2 * r + 2} 0 z" fill="${lid.fill}"/>`
      : "";
    return `<g class="eye">${ball}${half}</g>`;
  }

  function mouth(x, y, w, mood, color) {
    const c = color || INK;
    const line = `fill="none" stroke="${c}" stroke-width="${Math.max(3, w * 0.13)}" stroke-linecap="round"`;
    if (mood === "happy" || mood === "grin")
      return `<path d="M${x - w / 2} ${y} h${w} a${w / 2} ${w / 2} 0 0 1 ${-w} 0 z" fill="${c}"/><path d="M${x - w * 0.26} ${y + w * 0.34} a${w * 0.3} ${w * 0.22} 0 0 1 ${w * 0.52} 0 a${w / 2} ${w / 2} 0 0 1 ${-w * 0.52} 0 z" fill="#ff7d9c"/>`;
    if (mood === "shock") return `<ellipse cx="${x}" cy="${y + w * 0.2}" rx="${w * 0.24}" ry="${w * 0.34}" fill="${c}"/>`;
    if (mood === "sneaky") return `<path d="M${x - w / 2} ${y + 3} q${w * 0.6} ${w * 0.26} ${w} ${-w * 0.2}" ${line}/>`;
    if (mood === "sleep") return `<ellipse cx="${x}" cy="${y + 3}" rx="${w * 0.14}" ry="${w * 0.1}" fill="${c}"/>`;
    if (mood === "dead" || mood === "worry")
      return `<path d="M${x - w / 2} ${y + 6} q${w / 8} ${-w * 0.24} ${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0" ${line}/>`;
    return `<path d="M${x - w / 2} ${y} q${w / 2} ${w * 0.5} ${w} 0" ${line}/>`;
  }

  const limb = (d, color, w) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w || 18}" stroke-linecap="round" stroke-linejoin="round"/>`;

  // ---- mascots (240 x 240) ----------------------------------------------
  // body: behind the face. front: over it. eyes: [x, y, r]. mouth: [x, y, w].
  // hat: [x, y, scale, tilt] for the Santa hat in Christmas mode.
  const CAST = {
    party: {
      mood: "grin", skin: "#ff5c8d", hat: [120, 66, 1.1, 0], own: "hat",
      body: limb("M46 160 C20 140 18 112 26 92", "#ff5c8d") + limb("M196 160 C222 140 224 116 214 92", "#ff5c8d") +
        `<path d="M40 240 C28 128 62 62 120 62 C178 62 212 128 200 240 Z" fill="#ff5c8d"/>`,
      topper: `<path d="M88 76 L128 4 L158 78 Q122 92 88 76 Z" fill="#3b5bfd"/><path d="M102 52 L142 40 M94 68 L152 60" stroke="#ffe45c" stroke-width="8"/><circle cx="128" cy="8" r="12" fill="#ffe45c"/>`,
      eyes: [[94, 124, 22], [148, 120, 26]], mouth: [121, 164, 58],
    },
    imposter: {
      mood: "sneaky", skin: "#ff7f50", hat: [120, 50, 1.15, 0],
      body: `<path d="M34 240 C26 130 58 52 120 52 C182 52 214 130 206 240 Z" fill="#ff7f50"/><path d="M48 122 C44 20 196 20 192 122" fill="none" stroke="${INK}" stroke-width="14"/><rect x="26" y="102" width="34" height="58" rx="17" fill="#ffe45c"/><rect x="180" y="102" width="34" height="58" rx="17" fill="#ffe45c"/>`,
      front: `<g fill="none" stroke="${INK}" stroke-width="8"><circle cx="92" cy="116" r="29"/><circle cx="150" cy="116" r="29"/></g><ellipse cx="121" cy="146" rx="19" ry="24" fill="#ffb08f"/><path d="M121 164 C106 152 76 158 66 180 C86 190 108 188 121 176 C134 188 156 190 176 180 C166 158 136 152 121 164 Z" fill="${INK}"/>`,
      eyes: [[92, 116, 24], [150, 116, 24]],
    },
    wolf: {
      mood: "sneaky", skin: "#7c88a6", hat: [120, 40, 1.1, 0],
      body: [[60, 76, 34], [96, 50, 34], [146, 50, 34], [182, 76, 34], [198, 120, 36], [194, 168, 38], [186, 214, 40], [42, 120, 36], [46, 168, 38], [54, 214, 40], [120, 210, 60]]
        .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`).join("") +
        `<path d="M66 100 L56 40 L104 74 Z M174 100 L184 40 L136 74 Z" fill="#7c88a6"/><path d="M58 122 C58 78 88 66 120 66 C152 66 182 78 182 122 C182 170 146 206 120 206 C94 206 58 170 58 122 Z" fill="#7c88a6"/><ellipse cx="120" cy="166" rx="36" ry="28" fill="#b9c2d8"/><ellipse cx="120" cy="146" rx="15" ry="10" fill="${INK}"/>`,
      front: `<path d="M98 172 Q120 186 142 172" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><path d="M103 175 l6 14 l8 -10 z M137 175 l-6 14 l-8 -10 z" fill="#fff"/>`,
      eyes: [[94, 116, 20], [146, 116, 20]],
    },
    pencil: {
      mood: "sneaky", skin: "#3b5bfd", hat: [120, 34, 0.8, 8],
      body: limb("M66 170 C36 168 26 142 34 120", "#3b5bfd", 16) + limb("M174 170 C204 172 216 194 210 214", "#3b5bfd", 16) +
        `<path d="M66 92 L120 10 L174 92 Z" fill="#ffe0b8"/><path d="M103 36 L120 10 L137 36 Q120 46 103 36 Z" fill="${INK}"/><path d="M66 88 Q84 104 102 88 Q120 104 138 88 Q156 104 174 88 V240 H66 Z" fill="#3b5bfd"/><path d="M102 98 V240 M138 98 V240" stroke="#2a45d0" stroke-width="5"/>`,
      eyes: [[96, 142, 21], [146, 138, 24]], mouth: [121, 182, 46],
    },
    crowd: {
      mood: "grin", skin: "#36b37e", hat: [120, 30, 0.95, 0],
      body: limb("M196 176 C222 150 220 118 214 98", "#3b5bfd", 16) + `<path d="M72 240 V88 A48 48 0 0 1 168 88 V240 Z" fill="#36b37e"/>` +
        `<path d="M8 240 V166 A40 40 0 0 1 88 166 V240 Z" fill="#ffd21f"/><path d="M146 240 V176 A41 41 0 0 1 228 176 V240 Z" fill="#3b5bfd"/>`,
      eyes: [[104, 82, 17], [140, 82, 17], [36, 168, 13], [64, 168, 13], [174, 178, 15], [206, 176, 12]],
      mouth: [122, 112, 36], more: [[50, 196, 22], [189, 206, 26]],
    },
    bomb: {
      mood: "worry", skin: "#33264d", line: "#fff", hat: [112, 74, 1, -8],
      body: limb("M150 62 C158 30 184 28 196 44", "#e8b27a", 9) +
        `<g class="spark"><path d="M200 22 l6 14 l15 -3 l-9 13 l10 12 l-16 0 l-5 15 l-7 -14 l-15 3 l9 -13 l-10 -12 l16 0 z" fill="#ffe45c"/></g><rect x="122" y="56" width="50" height="30" rx="9" transform="rotate(14 147 71)" fill="#5a4a7c"/><circle cx="116" cy="154" r="84" fill="#33264d"/><path d="M56 128 A64 64 0 0 1 92 92" fill="none" stroke="#6b5a90" stroke-width="10" stroke-linecap="round"/>`,
      front: `<path class="sweat" d="M186 108 q14 20 0 28 q-14 -8 0 -28 z" fill="#8fe0ff"/><path class="sweat late" d="M48 100 q11 16 0 23 q-11 -7 0 -23 z" fill="#8fe0ff"/>`,
      eyes: [[88, 146, 25], [146, 146, 25]], mouth: [117, 190, 54],
    },
    boom: {
      mood: "dead", skin: "#33264d", line: "#fff",
      body: `<path d="M120 4 L144 50 L196 22 L184 78 L238 92 L196 128 L230 176 L172 176 L164 232 L120 196 L76 232 L68 176 L10 176 L44 128 L2 92 L56 78 L44 22 L96 50 Z" fill="#ffe45c"/><circle cx="120" cy="124" r="64" fill="#33264d"/><path d="M92 66 l-10 -24 M112 60 l0 -28 M132 60 l8 -26 M150 68 l18 -20" stroke="#33264d" stroke-width="9" stroke-linecap="round"/>`,
      eyes: [[98, 116, 17], [143, 116, 17]], mouth: [120, 150, 46],
    },
    duck: {
      mood: "sneaky", skin: "#ffd21f", hat: [120, 44, 1.05, 0], own: "hat",
      body: `<path d="M52 240 C52 196 74 178 120 178 C166 178 188 196 188 240 Z" fill="#c98f54"/><path d="M84 176 L118 226 L66 214 Z M156 176 L122 226 L174 214 Z" fill="#e3b27c"/><ellipse cx="120" cy="124" rx="66" ry="68" fill="#ffd21f"/>`,
      front: `<path d="M74 152 C88 134 152 134 166 152 C174 164 150 178 120 178 C90 178 66 164 74 152 Z" fill="#ff7f32"/><path d="M80 156 Q120 170 160 156" fill="none" stroke="#c9541a" stroke-width="5" stroke-linecap="round"/>`,
      topper: `<ellipse cx="120" cy="76" rx="90" ry="15" fill="${INK}"/><path d="M70 74 C68 26 88 18 104 24 Q120 32 136 24 C152 18 172 26 170 74 Z" fill="${INK}"/><path d="M69 62 H171 V74 H69 Z" fill="#ff5c8d"/>`,
      eyes: [[94, 110, 20], [146, 110, 20]],
    },
    banana: {
      mood: "shock", skin: "#ffe13a", hat: [84, 26, 0.75, -24],
      body: limb("M72 130 C40 130 24 108 20 82", "#e5b800", 13) + limb("M150 114 C176 100 190 78 188 52", "#e5b800", 13) + limb("M124 212 C120 226 104 232 90 230", "#e5b800", 13) + limb("M186 196 C200 206 218 204 226 192", "#e5b800", 13) +
        `<path d="M66 24 C40 120 84 216 206 218 C222 216 224 200 212 194 C156 172 124 116 112 26 C108 10 72 8 66 24 Z" fill="#ffe13a"/><path d="M66 24 C70 8 108 10 112 26 L108 42 Q88 48 64 40 Z" fill="#8a5a2b"/><path d="M84 60 C82 126 118 184 188 206" fill="none" stroke="#f3c600" stroke-width="7" stroke-linecap="round"/>`,
      eyes: [[82, 96, 18], [118, 88, 21]], mouth: [110, 132, 42],
    },
    knight: {
      mood: "worry", skin: "#c8d2e8", hat: [120, 40, 1.1, 0],
      body: `<path d="M118 44 C92 -6 176 -10 196 40 C204 62 190 78 178 66 C168 46 146 40 128 48 Z" fill="#ff4d5e"/><path d="M50 240 C54 204 80 192 120 192 C160 192 186 204 190 240 Z" fill="#8d9bbd"/><path d="M50 200 V118 C50 66 82 42 120 42 C158 42 190 66 190 118 V200 Q120 226 50 200 Z" fill="#c8d2e8"/><rect x="60" y="94" width="120" height="50" rx="25" fill="${INK}"/><path d="M120 144 V208" stroke="#8d9bbd" stroke-width="7"/><g fill="#8d9bbd"><circle cx="88" cy="168" r="5"/><circle cx="88" cy="186" r="5"/><circle cx="104" cy="177" r="5"/><circle cx="152" cy="168" r="5"/><circle cx="152" cy="186" r="5"/><circle cx="136" cy="177" r="5"/></g>`,
      eyes: [[94, 119, 18], [146, 119, 18]], line: "#fff",
    },
    candle: {
      mood: "shock", skin: "#ffe7c7", hat: null,
      body: `<g class="spark"><path d="M120 4 C148 34 146 62 120 66 C94 62 92 34 120 4 Z" fill="#ff8a3d"/><path d="M120 28 C132 44 132 58 120 60 C108 58 108 44 120 28 Z" fill="#ffe45c"/></g><path d="M120 62 V82" stroke="${INK}" stroke-width="6"/><path d="M70 214 V96 Q70 80 88 82 Q120 92 152 82 Q170 80 170 96 V214 Z" fill="#ffe7c7"/><path d="M70 100 Q62 100 60 116 V134 a9 9 0 0 0 18 0 V112 Z M170 100 Q178 100 180 116 V158 a9 9 0 0 1 -18 0 V112 Z" fill="#fff5e4"/><path d="M34 212 H206 Q200 240 168 240 H72 Q40 240 34 212 Z" fill="#7be0c3"/>`,
      eyes: [[100, 132, 18], [142, 132, 18]], mouth: [121, 164, 38],
    },
    ghost: {
      mood: "dead", skin: "#fff", hat: [120, 44, 1.05, 0],
      body: `<path d="M40 226 V120 C40 70 74 38 120 38 C166 38 200 70 200 120 V226 Q184 206 168 226 Q152 206 136 226 Q120 206 104 226 Q88 206 72 226 Q56 206 40 226 Z" fill="#fff"/><ellipse cx="78" cy="150" rx="13" ry="8" fill="#ffc2d1"/><ellipse cx="162" cy="150" rx="13" ry="8" fill="#ffc2d1"/>`,
      eyes: [[94, 116, 18], [146, 116, 18]], mouth: [120, 150, 40],
    },
    // Christmas cast
    santa: {
      mood: "grin", skin: "#ffc9a8", hat: [120, 82, 1.25, 0], alwaysHat: true,
      body: `<path d="M22 240 C22 196 60 178 120 178 C180 178 218 196 218 240 Z" fill="#e0263c"/><ellipse cx="120" cy="124" rx="68" ry="64" fill="#ffc9a8"/>`,
      front: `<path d="M50 126 C40 178 66 226 120 226 C174 226 200 178 190 126 C178 146 158 150 120 150 C82 150 62 146 50 126 Z" fill="#fff"/><path d="M120 146 C104 134 78 142 70 162 C90 172 110 168 120 158 C130 168 150 172 170 162 C162 142 136 134 120 146 Z" fill="#eef1f8"/><circle cx="120" cy="136" r="15" fill="#ff7d6b"/><path d="M98 178 h44 a22 22 0 0 1 -44 0 z" fill="${INK}"/>`,
      eyes: [[94, 112, 17], [146, 112, 17]],
    },
    deer: {
      mood: "sneaky", skin: "#a8683a", hat: [120, 62, 0.95, 0],
      body: `<g fill="none" stroke="#5b3417" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path d="M84 74 C70 50 66 30 72 8 M72 44 L44 28 M68 24 L48 6"/><path d="M156 74 C170 50 174 30 168 8 M168 44 L196 28 M172 24 L192 6"/></g><path d="M62 100 C36 78 16 86 12 98 C22 122 46 126 64 118 Z M178 100 C204 78 224 86 228 98 C218 122 194 126 176 118 Z" fill="#8a5129"/><path d="M58 112 C58 72 88 58 120 58 C152 58 182 72 182 112 C182 150 172 180 160 206 C150 232 90 232 80 206 C68 180 58 150 58 112 Z" fill="#a8683a"/><ellipse cx="120" cy="190" rx="46" ry="36" fill="#d9a273"/>`,
      front: `<circle cx="120" cy="168" r="24" fill="#ff2d44"/><circle cx="112" cy="159" r="7" fill="#ff9aa6"/><path d="M98 206 Q120 220 142 204" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`,
      eyes: [[94, 118, 20], [146, 114, 24]],
    },
    gift: {
      mood: "sneaky", skin: "#ff9fc0", hat: null,
      body: `<path d="M120 62 C92 6 34 20 48 50 C56 68 96 68 120 66 C144 68 184 68 192 50 C206 20 148 6 120 62 Z" fill="#ffc72e"/><path d="M118 58 C98 32 70 30 68 42 C68 54 98 58 118 58 Z M122 58 C142 32 170 30 172 42 C172 54 142 58 122 58 Z" fill="#d99a00"/><rect x="34" y="100" width="172" height="140" fill="#ff9fc0"/><rect x="24" y="64" width="192" height="44" rx="8" fill="#ffb7d0"/><rect x="104" y="64" width="32" height="176" fill="#ffc72e"/>`,
      eyes: [[80, 146, 23], [160, 144, 26]], mouth: [120, 196, 52],
    },
    snowman: {
      mood: "grin", skin: "#fff", hat: [120, 56, 1, 6],
      body: limb("M52 200 C28 190 20 170 14 152 M22 172 L6 172", "#6b3f1d", 8) + limb("M188 200 C212 190 220 170 226 152 M218 172 L234 170", "#6b3f1d", 8) +
        `<circle cx="120" cy="222" r="74" fill="#fff"/><circle cx="120" cy="110" r="62" fill="#fff"/><path d="M66 150 Q120 184 174 150 L178 170 Q120 206 62 170 Z" fill="#0e7a50"/><path d="M146 172 l22 6 l-6 46 l-24 -6 z" fill="#0e7a50"/>`,
      front: `<path d="M118 108 L176 122 L118 126 Z" fill="#ff7f32"/>`,
      eyes: [[96, 96, 14], [142, 94, 16]], mouth: [116, 136, 40],
    },
  };

  function santaHat(x, y, s, tilt) {
    return `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${s})"><path d="M-58 6 C-50 -58 10 -84 76 -34 C60 -36 50 -32 56 6 Z" fill="#e0263c"/><path d="M20 -58 C44 -48 58 -34 60 -8" fill="none" stroke="#a81428" stroke-width="5" stroke-linecap="round"/><rect x="-68" y="-8" width="136" height="28" rx="14" fill="#fff"/><circle cx="78" cy="-30" r="16" fill="#fff"/></g>`;
  }

  function mascot(name, mood) {
    const c = CAST[name] || CAST.party;
    const m = mood || c.mood;
    const lid = { fill: c.skin, line: c.line };
    // Closed or crossed-out eyes need a light line on dark faces only.
    const hat = c.hat && (XMAS || c.alwaysHat) ? santaHat(...c.hat) : c.topper || "";
    return `<svg viewBox="0 0 240 240" focusable="false">${c.body}${c.eyes.map((e) => eye(...e, m, lid)).join("")}${c.mouth ? mouth(...c.mouth, m, c.line) : ""}${(c.more || []).map((e) => mouth(...e, m, c.line)).join("")}${c.front || ""}${hat}</svg>`;
  }

  // ---- player faces (64 x 64) -------------------------------------------
  const SKINS = ["#ff5c8d", "#3b8bfd", "#36b37e", "#ff8a3d", "#9b6bff", "#ffc91f", "#19b7c4", "#ef5350"];
  const SHAPES = [
    "M6 64 C4 26 16 12 32 12 C48 12 60 26 58 64 Z",
    "M8 64 V28 Q8 12 24 12 H40 Q56 12 56 28 V64 Z",
    "M4 64 C4 44 14 40 16 28 C18 14 46 14 48 28 C50 40 60 44 60 64 Z",
    "M12 64 V30 A20 20 0 0 1 52 30 V64 Z",
  ];
  const TOPS = [
    "",
    (c) => `<path d="M32 14 V6" stroke="${c}" stroke-width="4"/><circle cx="32" cy="5" r="4.5" fill="${c}"/>`,
    (c) => `<path d="M14 22 L10 4 L26 14 Z M50 22 L54 4 L38 14 Z" fill="${c}"/>`,
    (c) => `<path d="M24 14 Q20 4 28 6 Q30 0 35 5 Q44 3 40 14 Z" fill="${c}"/>`,
  ];
  function hash(s) {
    let h = 40503;
    for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    h ^= h >>> 15;
    h = Math.imul(h, 2246822519);
    return (h ^ (h >>> 13)) >>> 0;
  }
  function face(name) {
    const h = hash(String(name).trim().toLowerCase());
    const skin = SKINS[h % 8];
    const pick = (shift, n) => (h >>> shift) % n;
    const eyes = [
      [[23, 33, 7], [42, 33, 7]],
      [[32, 32, 11]],
      [[22, 34, 5.5], [42, 32, 9]],
      [[18, 34, 5], [32, 30, 6.5], [46, 34, 5]],
    ][pick(5, 4)];
    const top = XMAS || document.body.classList.contains("xmas-page")
      ? santaHat(32, 15, 0.29, pick(9, 2) ? 4 : -4)
      : pick(9, 4) ? TOPS[pick(9, 4)](SKINS[(h + 3) % 8]) : "";
    const m = ["smile", "grin", "sneaky", "worry"][pick(13, 4)];
    const eyeMood = m === "sneaky" ? "sneaky" : "open";
    return `<svg viewBox="0 0 64 64" focusable="false"><path d="${SHAPES[pick(3, 4)]}" fill="${skin}"/>${eyes.map((e) => eye(...e, eyeMood, { fill: skin })).join("")}${mouth(32, 48, 17, m)}${top}</svg>`;
  }
  function faceEl(name) {
    const s = document.createElement("span");
    s.className = "face";
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = face(name);
    return s;
  }

  // ---- which mascot on which screen -------------------------------------
  const GAME_MASCOT = {
    "find-the-imposter": "imposter", "word-wolf": "wolf", "who-wrote-that": "pencil", "x-people": "crowd",
    "pass-the-bomb": "bomb", "secret-missions": "duck", "slip-up": "banana", avalon: "knight", botc: "candle",
  };
  // [screen id prefix, game (null = whichever is being played), mascot, mood]
  const SCREENS = [
    ["start", "", "party"], ["join", "", "party"], ["waiting", "", "party", "grin"], ["lobby", ""],
    ["audio-ready", "find-the-imposter"], ["track-select", "find-the-imposter"], ["game", "find-the-imposter"],
    ["word-", "word-wolf"], ["playing", null], ["round-results", null, null, "shock"],
    ["spectator", "out", "ghost"], ["results", null, null, "happy"],
    ["setup", "slip-up"], ["referee", "slip-up"], ["slipup-", "slip-up"],
    ["wwt-results", "who-wrote-that", null, "happy"], ["wwt-", "who-wrote-that"],
    ["xp-results", "x-people", null, "happy"], ["xp-", "x-people"],
    ["ptb-boom", "pass-the-bomb", "boom"], ["ptb-results", "pass-the-bomb", null, "happy"], ["ptb-", "pass-the-bomb"],
    ["sm-results", "secret-missions"], ["sm-", "secret-missions"],
    ["avalon-results", "avalon", null, "happy"], ["avalon-", "avalon"],
    ["botc-", "botc"],
  ];
  let playing = "find-the-imposter";

  function update() {
    const active = document.querySelector(".screen.active");
    if (!active) return;
    const id = active.id.replace(/^screen-/, "");
    const row = SCREENS.find(([p]) => (p.endsWith("-") ? id.startsWith(p) : id === p)) || SCREENS[0];
    const game = row[1] === null ? playing : row[1];
    const key = `${id}|${game}`;
    if (document.body.dataset.castKey === key) return;
    document.body.dataset.castKey = key;
    document.body.dataset.game = game || "lobby";
    document.body.dataset.screen = id;
    window.scrollTo(0, 0);
    const name = row[2] || GAME_MASCOT[game];
    let box = active.querySelector(":scope > .cast");
    if (!name) return;
    if (!box) {
      box = document.createElement("div");
      box.className = "cast";
      box.setAttribute("aria-hidden", "true");
      active.prepend(box);
    }
    box.innerHTML = mascot(name, row[3]);
  }

  // ---- faces next to names ----------------------------------------------
  const NAMES = [
    "#player-list li", "#vote-list .vote-btn:not([data-skip])", "#wwt-vote-list .vote-btn", "#avalon-assassin-picker .vote-btn",
    "#botc-night-choice-targets .vote-btn[data-name]", ".results-list li:not([data-plain])", ".ptb-ring-member", ".referee-row", ".slipup-entry-row",
    "#avalon-team-picker .entry-row", ".botc-seat-row-main", ".xmas-leaderboard li", ".xmas-vote-option", ".xmas-vote-results li",
    ".qr-overlay-list li", ".xmas-greeting",
  ].join(",");

  function nameIn(el) {
    if (el.dataset.name) return el.dataset.name;
    const src = el.matches(".vote-btn, .ptb-ring-member, .xmas-vote-option")
      ? el
      : el.matches(".xmas-greeting")
      ? el.querySelector("strong")
      : el.querySelector(".name, .botc-seat-nickname, strong, span:not(.rank):not(.face)") || el;
    const own = Array.from(src.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join("");
    return (own || src.textContent).replace(/\s*[(（][^()（）]*[)）]\s*$/, "").trim();
  }
  function addFaces() {
    document.querySelectorAll(NAMES).forEach((el) => {
      const name = nameIn(el);
      if (!name) return;
      const old = el.querySelector(":scope > .face");
      if (old && old.dataset.for === name) return;
      if (old) old.remove();
      const f = faceEl(name);
      f.dataset.for = name;
      el.prepend(f);
    });
  }

  // ---- eyes follow the pointer or the last tap ----------------------------
  let look = null;
  let queued = false;
  function aim() {
    queued = false;
    if (!look) return;
    document.querySelectorAll(".cast svg, .roaming svg, .tile-cast svg").forEach((svg) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const dx = look.x - (r.left + r.width / 2);
      const dy = look.y - (r.top + r.height * 0.5);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 90);
      svg.style.setProperty("--lx", ((dx / d) * k).toFixed(2));
      svg.style.setProperty("--ly", ((dy / d) * k).toFixed(2));
    });
  }
  function lookAt(e) {
    look = { x: e.clientX, y: e.clientY };
    if (!queued) {
      queued = true;
      requestAnimationFrame(aim);
    }
  }
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    addEventListener("pointermove", lookAt, { passive: true });
    addEventListener("pointerdown", lookAt, { passive: true });
  }

  let pending = false;
  function refresh() {
    pending = false;
    update();
    addFaces();
  }
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    queueMicrotask(refresh);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  document.querySelectorAll("[data-mascot]").forEach((n) => {
    n.innerHTML = mascot(n.dataset.mascot);
  });
  if (XMAS) document.body.classList.add("xmas-game");

  window.Cast = {
    mascot,
    face,
    gameMascot: (id) => mascot(GAME_MASCOT[id] || "party"),
    setGame(id) {
      if (id) playing = id;
      document.body.dataset.castKey = "";
      update();
    },
  };
  refresh();
})();
