/* Deterministic procedural artefact illustrations — no external assets. */
(function () {
  "use strict";

  let uidCounter = 0;

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  function shade(hex, amt) {
    const n = parseInt(hex.replace("#", ""), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r + amt)));
    g = Math.max(0, Math.min(255, Math.round(g + amt)));
    b = Math.max(0, Math.min(255, Math.round(b + amt)));
    return `rgb(${r},${g},${b})`;
  }

  function petals(cx, cy, r, n, color, sw, rot) {
    let s = "";
    for (let i = 0; i < n; i++) {
      const a = (rot || 0) + (Math.PI * 2 * i) / n;
      const x = cx + Math.cos(a) * r * 0.55;
      const y = cy + Math.sin(a) * r * 0.55;
      s += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(r * 0.42).toFixed(1)}" ry="${(r * 0.2).toFixed(1)}"
             transform="rotate(${(a * 180 / Math.PI).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"
             fill="none" stroke="${color}" stroke-width="${sw}" opacity="0.65"/>`;
    }
    s += `<circle cx="${cx}" cy="${cy}" r="${(r * 0.16).toFixed(1)}" fill="${color}" opacity="0.7"/>`;
    return s;
  }

  function crackle(seed, x0, y0, x1, y1, color) {
    const r = rng(seed);
    let s = "";
    for (let i = 0; i < 7; i++) {
      let x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
      let d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
      for (let k = 0; k < 3; k++) {
        x += (r() - 0.5) * 26; y += (r() - 0.5) * 22;
        d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      s += `<path d="${d}" fill="none" stroke="${color}" stroke-width="0.8" opacity="0.35"/>`;
    }
    return s;
  }

  const renderers = {
    cup(a, id) {
      const [c1, c2] = a.p;
      const r = rng(a.seed);
      let motif = "";
      if (a.motif === "lotus") motif = petals(120, 146, 26, 7, shade(c1, -30), 2.2, -Math.PI / 2);
      else if (a.motif === "tenmoku") motif = crackle(a.seed + 7, 70, 100, 170, 175, "#e8c98a") +
        `<circle cx="120" cy="140" r="10" fill="#c9a86a" opacity="0.5"/>`;
      else if (a.motif && a.motif !== "seed-" + a.seed) motif = petals(120, 146, 22, 6, shade(c1, -25), 1.8);
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="0.55" stop-color="${c1}"/>
          <stop offset="1" stop-color="${shade(c1, -28)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="208" rx="72" ry="12" fill="#20292e" opacity="0.12"/>
        <path d="M48 92 C52 148 84 184 120 184 C156 184 188 148 192 92 Z" fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="2"/>
        <ellipse cx="120" cy="92" rx="72" ry="16" fill="${c2}" stroke="${shade(c1, -35)}" stroke-width="3"/>
        <ellipse cx="120" cy="92" rx="58" ry="10.5" fill="${shade(c1, -10)}" opacity="0.55"/>
        <path d="M100 182 h40 l-7 20 h-26 Z" fill="${shade(c1, -35)}"/>
        <ellipse cx="120" cy="202" rx="18" ry="5" fill="${shade(c1, -45)}"/>
        <path d="M66 106 C70 142 88 164 106 172" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity="0.45"/>
        ${motif}
        ${r() > 0.5 ? `<circle cx="160" cy="120" r="2.2" fill="#fff" opacity="0.5"/>` : ""}`;
    },

    vase(a, id) {
      const [c1, c2] = a.p;
      let motif = "";
      if (a.motif === "bluefloral") {
        motif = `<path d="M84 128 Q120 112 156 128" fill="none" stroke="${c1}" stroke-width="2.4" opacity="0.8"/>` +
          petals(120, 138, 20, 6, c1, 2) +
          `<path d="M96 158 q10 -8 20 0 q10 8 20 0" fill="none" stroke="${c1}" stroke-width="2" opacity="0.7"/>`;
      } else if (a.motif === "famille") {
        motif = petals(112, 132, 18, 5, c1, 2) + petals(140, 150, 14, 5, "#c98a3e", 1.8) +
          `<path d="M96 150 q14 -10 26 -2" stroke="#4f7d6b" stroke-width="2.5" fill="none"/>`;
      } else if (a.motif === "dehua") {
        motif = `<path d="M96 120 q24 14 48 0 M96 146 q24 14 48 0" stroke="${shade(c1, -20)}" stroke-width="1.8" fill="none" opacity="0.6"/>`;
      } else {
        motif = petals(120, 136, 18, 6, shade(c1, -25), 2);
      }
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="0.5" stop-color="${c1}"/>
          <stop offset="1" stop-color="${shade(c1, -30)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="206" rx="60" ry="10" fill="#20292e" opacity="0.12"/>
        <path d="M106 46 L106 72 C106 82 68 88 61 122 C53 160 82 188 120 188 C158 188 187 160 179 122 C172 88 134 82 134 72 L134 46 Z"
              fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="2"/>
        <ellipse cx="120" cy="46" rx="16" ry="5.5" fill="${c2}" stroke="${shade(c1, -35)}" stroke-width="2.5"/>
        <path d="M68 104 Q120 118 172 104" fill="none" stroke="${shade(c1, -30)}" stroke-width="2" opacity="0.55"/>
        <path d="M64 168 Q120 182 176 168" fill="none" stroke="${shade(c1, -30)}" stroke-width="2" opacity="0.55"/>
        <path d="M80 100 C74 130 80 160 96 176" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.4"/>
        ${motif}`;
    },

    bowl(a, id) {
      const [c1, c2] = a.p;
      const motif = a.motif === "ding"
        ? petals(120, 140, 24, 6, shade(c1, -40), 2) +
          `<path d="M84 158 q18 10 36 0 q18 -10 36 0" fill="none" stroke="${shade(c1, -40)}" stroke-width="1.8" opacity="0.6"/>`
        : petals(120, 142, 20, 6, shade(c1, -30), 1.8);
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${shade(c1, -25)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="206" rx="78" ry="11" fill="#20292e" opacity="0.12"/>
        <path d="M36 102 C44 160 84 192 120 192 C156 192 196 160 204 102 Z" fill="url(#${id}g)" stroke="${shade(c1, -45)}" stroke-width="2"/>
        <ellipse cx="120" cy="102" rx="84" ry="18" fill="${c2}" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <ellipse cx="120" cy="102" rx="68" ry="12" fill="${shade(c1, -12)}" opacity="0.4"/>
        <path d="M102 190 h36 l-5 14 h-26 Z" fill="${shade(c1, -35)}"/>
        <path d="M52 112 C58 150 84 176 104 182" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.4"/>
        ${motif}`;
    },

    plate(a, id) {
      const [c1, c2] = a.p;
      const r = rng(a.seed);
      let spots = "";
      if (a.motif === "jun") {
        for (let i = 0; i < 10; i++) {
          const ang = r() * Math.PI * 2, rr = 20 + r() * 46;
          spots += `<circle cx="${(120 + Math.cos(ang) * rr).toFixed(1)}" cy="${(128 + Math.sin(ang) * rr * 0.7).toFixed(1)}" r="${(3 + r() * 7).toFixed(1)}" fill="${i % 2 ? "#d9a7c0" : "#7fa8c9"}" opacity="0.5"/>`;
        }
      }
      return `
        <defs><radialGradient id="${id}g" cx="0.5" cy="0.45" r="0.65">
          <stop offset="0" stop-color="${c2}"/><stop offset="0.8" stop-color="${c1}"/>
          <stop offset="1" stop-color="${shade(c1, -30)}"/>
        </radialGradient></defs>
        <ellipse cx="120" cy="196" rx="88" ry="12" fill="#20292e" opacity="0.12"/>
        <ellipse cx="120" cy="132" rx="94" ry="66" fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <ellipse cx="120" cy="132" rx="72" ry="49" fill="none" stroke="${shade(c1, -35)}" stroke-width="2" opacity="0.7"/>
        <ellipse cx="120" cy="132" rx="40" ry="27" fill="${c2}" opacity="0.55" stroke="${shade(c1, -30)}" stroke-width="1.5"/>
        ${spots}
        ${petals(120, 132, 22, 8, shade(c1, -40), 2)}`;
    },

    pot(a, id) {
      const [c1, c2] = a.p;
      const black = c1.startsWith("#2b") || c1.startsWith("#24") || c1.startsWith("#1f");
      const ink = black ? "#f2ead8" : shade(c1, -40);
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="0.55" stop-color="${c1}"/>
          <stop offset="1" stop-color="${shade(c1, -25)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="208" rx="70" ry="11" fill="#20292e" opacity="0.12"/>
        <path d="M168 106 C192 102 200 88 202 74" fill="none" stroke="${c1}" stroke-width="11" stroke-linecap="round"/>
        <path d="M74 106 C48 106 44 142 66 148" fill="none" stroke="${c1}" stroke-width="10" stroke-linecap="round"/>
        <path d="M70 112 C70 162 92 188 120 188 C148 188 170 162 170 112 C170 92 150 84 120 84 C90 84 70 92 70 112 Z"
              fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="2"/>
        <ellipse cx="120" cy="84" rx="27" ry="8" fill="${c2}" stroke="${shade(c1, -35)}" stroke-width="2.5"/>
        <circle cx="120" cy="76" r="6" fill="${shade(c1, -20)}"/>
        <path d="M76 132 Q120 146 164 132 M78 158 Q120 172 162 158" fill="none" stroke="${ink}" stroke-width="2.4" opacity="0.75"/>
        ${petals(120, 142, 16, 5, ink, 1.8)}
        <path d="M84 104 C78 130 84 160 100 176" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="0.35"/>`;
    },

    scroll(a, id) {
      const [c1] = a.p;
      const r = rng(a.seed);
      let art = "";
      if (a.motif === "landscape" || a.motif === "landscape2") {
        const cols = [c1, shade(c1, -25), shade(c1, 18)];
        art = `<rect x="72" y="48" width="96" height="144" fill="#f2ecd8"/>`;
        for (let layer = 0; layer < 3; layer++) {
          let d = `M72 ${150 - layer * 26}`;
          let x = 72;
          while (x < 168) { x += 12 + r() * 14; d += ` L${Math.min(x, 168).toFixed(0)} ${(118 - layer * 22 - r() * 26).toFixed(0)}`; }
          d += ` L168 192 L72 192 Z`;
          art += `<path d="${d}" fill="${cols[layer]}" opacity="${0.35 + layer * 0.22}"/>`;
        }
        art += `<path d="M78 176 Q120 168 162 176" stroke="#46525a" stroke-width="1.4" fill="none" opacity="0.7"/>`;
        art += `<circle cx="140" cy="78" r="9" fill="#c9a86a" opacity="0.55"/>`;
      } else if (a.motif === "bamboo") {
        art = `<rect x="72" y="48" width="96" height="144" fill="#f2ecd8"/>`;
        for (let s = 0; s < 3; s++) {
          const x = 92 + s * 26 + (r() * 6 - 3);
          art += `<path d="M${x} 188 L${x + (r() * 6 - 3)} 58" stroke="${c1}" stroke-width="4" opacity="0.85"/>`;
          for (let y = 76; y < 180; y += 22) art += `<line x1="${x - 4}" y1="${y}" x2="${x + 4}" y2="${y}" stroke="${c1}" stroke-width="1.6" opacity="0.8"/>`;
          for (let l = 0; l < 5; l++) {
            const ly = 70 + r() * 100, dir = r() > 0.5 ? 1 : -1;
            art += `<path d="M${x} ${ly} q${dir * 16} -${6 + r() * 8} ${dir * 26} -${2 + r() * 6}" stroke="${c1}" stroke-width="2.2" fill="none" stroke-linecap="round" opacity="0.8"/>`;
          }
        }
      } else if (a.motif === "calligraphy") {
        art = `<rect x="72" y="48" width="96" height="144" fill="#f0ead9"/>`;
        for (let col = 0; col < 3; col++) {
          const x0 = 150 - col * 26;
          for (let row = 0; row < 7; row++) {
            const y = 62 + row * 19 + r() * 4;
            art += `<path d="M${x0 - 8} ${y} q${4 + r() * 6} ${r() * 6 - 3} ${12 + r() * 4} ${r() * 8 - 4}
                    M${x0 - 6} ${y + 6} h${10 + r() * 6}" stroke="${c1}" stroke-width="${1.8 + r() * 1.4}" fill="none" stroke-linecap="round" opacity="0.85"/>`;
          }
        }
      } else if (a.motif === "birdflower") {
        art = `<rect x="72" y="48" width="96" height="144" fill="#f2ecd8"/>`;
        art += `<path d="M76 180 Q110 150 150 120 Q160 112 166 100" stroke="#5a4632" stroke-width="3.4" fill="none" stroke-linecap="round"/>`;
        art += petals(104, 158, 12, 5, c1, 1.8) + petals(146, 116, 10, 5, "#c98a3e", 1.6);
        art += `<path d="M128 96 q10 -10 20 -2 q-8 10 -20 2 Z" fill="${c1}" opacity="0.85"/>
                <circle cx="143" cy="92" r="1.6" fill="#20292e"/>`;
      } else {
        art = `<rect x="72" y="48" width="96" height="144" fill="#f2ecd8"/>` + petals(120, 120, 30, 8, c1, 2.2);
      }
      return `
        <ellipse cx="120" cy="222" rx="70" ry="8" fill="#20292e" opacity="0.12"/>
        <rect x="44" y="24" width="152" height="12" rx="6" fill="#6b4a2b"/>
        <circle cx="44" cy="30" r="7" fill="#4e341d"/><circle cx="196" cy="30" r="7" fill="#4e341d"/>
        <rect x="58" y="34" width="124" height="172" fill="#b9a074"/>
        ${art}
        <rect x="146" y="168" width="17" height="17" rx="2" fill="#b3402f" opacity="0.92"/>
        <path d="M150 173 h9 M150 178 h9 M154 171 v11" stroke="#f6e3df" stroke-width="1.1" opacity="0.9"/>
        <rect x="44" y="204" width="152" height="11" rx="5.5" fill="#6b4a2b"/>
        <circle cx="44" cy="209.5" r="6.5" fill="#4e341d"/><circle cx="196" cy="209.5" r="6.5" fill="#4e341d"/>`;
    },

    jadebi(a, id) {
      const [c1, c2] = a.p;
      const r = rng(a.seed);
      let grains = "";
      for (let i = 0; i < 26; i++) {
        const ang = (Math.PI * 2 * i) / 26;
        const x = 120 + Math.cos(ang) * 56, y = 120 + Math.sin(ang) * 56;
        grains += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${shade(c1, -35)}" opacity="0.55"/>`;
      }
      return `
        <defs><radialGradient id="${id}g" cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c1}"/>
        </radialGradient></defs>
        <ellipse cx="120" cy="212" rx="80" ry="10" fill="#20292e" opacity="0.12"/>
        <circle cx="120" cy="120" r="84" fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <circle cx="120" cy="120" r="70" fill="none" stroke="${shade(c1, -30)}" stroke-width="1.6" opacity="0.6"/>
        ${grains}
        <circle cx="120" cy="120" r="27" fill="#f4f0e6" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <path d="M78 78 q14 -10 28 -2 M134 164 q14 10 28 2" stroke="#ffffff" stroke-width="4" opacity="0.35" fill="none" stroke-linecap="round"/>
        ${r() > 0.5 ? `<circle cx="96" cy="96" r="3" fill="#fff" opacity="0.4"/>` : ""}`;
    },

    cong(a, id) {
      const [c1, c2] = a.p;
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c1}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="214" rx="72" ry="9" fill="#20292e" opacity="0.12"/>
        <rect x="56" y="56" width="128" height="128" rx="12" fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <rect x="56" y="82" width="128" height="10" fill="${shade(c1, -25)}" opacity="0.55"/>
        <rect x="56" y="148" width="128" height="10" fill="${shade(c1, -25)}" opacity="0.55"/>
        <circle cx="120" cy="120" r="30" fill="#f4f0e6" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <g stroke="${shade(c1, -45)}" stroke-width="2.4" fill="none" opacity="0.8">
          <circle cx="106" cy="102" r="5" fill="${shade(c1, -45)}"/>
          <circle cx="134" cy="102" r="5" fill="${shade(c1, -45)}"/>
          <path d="M100 112 h40 M108 118 h24"/>
          <circle cx="106" cy="140" r="5" fill="${shade(c1, -45)}"/>
          <circle cx="134" cy="140" r="5" fill="${shade(c1, -45)}"/>
          <path d="M100 150 h40"/>
        </g>
        <path d="M66 66 L84 84 M174 66 L156 84 M66 174 L84 156 M174 174 L156 156" stroke="${shade(c1, -35)}" stroke-width="2" opacity="0.6"/>`;
    },

    pendant(a, id) {
      const [c1, c2] = a.p;
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c1}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="226" rx="40" ry="7" fill="#20292e" opacity="0.1"/>
        <path d="M120 36 C162 58 170 108 151 150 C141 176 129 196 120 202 C111 196 99 176 89 150 C70 108 78 58 120 36 Z"
              fill="url(#${id}g)" stroke="${shade(c1, -40)}" stroke-width="3"/>
        <circle cx="120" cy="60" r="8" fill="#f4f0e6" stroke="${shade(c1, -40)}" stroke-width="2.5"/>
        <path d="M120 92 C140 100 142 128 124 138 C108 147 96 132 104 118 C109 109 122 110 122 120"
              fill="none" stroke="${shade(c1, -40)}" stroke-width="2.6" stroke-linecap="round" opacity="0.75"/>
        <path d="M100 160 q20 14 40 0" fill="none" stroke="${shade(c1, -35)}" stroke-width="2" opacity="0.7"/>
        <circle cx="120" cy="206" r="6" fill="#b3402f"/>
        ${[0, 1, 2, 3, 4].map(i => `<line x1="${114 + i * 3}" y1="210" x2="${112 + i * 4}" y2="232" stroke="#b3402f" stroke-width="2" stroke-linecap="round"/>`).join("")}`;
    },

    ding(a, id) {
      const [c1, c2] = a.p;
      const r = rng(a.seed);
      let patina = "";
      for (let i = 0; i < 8; i++) {
        patina += `<circle cx="${(80 + r() * 80).toFixed(1)}" cy="${(118 + r() * 52).toFixed(1)}" r="${(1.5 + r() * 3).toFixed(1)}" fill="#7fb08a" opacity="0.45"/>`;
      }
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${shade(c1, -20)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="214" rx="78" ry="10" fill="#20292e" opacity="0.14"/>
        <path d="M76 108 L76 82 Q76 66 90 66 Q104 66 104 82 L104 108" fill="none" stroke="${c1}" stroke-width="8" stroke-linecap="round"/>
        <path d="M136 108 L136 82 Q136 66 150 66 Q164 66 164 82 L164 108" fill="none" stroke="${c1}" stroke-width="8" stroke-linecap="round"/>
        <line x1="88" y1="172" x2="80" y2="206" stroke="${shade(c1, -15)}" stroke-width="12" stroke-linecap="round"/>
        <line x1="152" y1="172" x2="160" y2="206" stroke="${shade(c1, -15)}" stroke-width="12" stroke-linecap="round"/>
        <line x1="120" y1="176" x2="120" y2="210" stroke="${shade(c1, -20)}" stroke-width="13" stroke-linecap="round"/>
        <path d="M62 108 C62 150 88 178 120 178 C152 178 178 150 178 108 Z" fill="url(#${id}g)" stroke="${shade(c1, -45)}" stroke-width="2.5"/>
        <ellipse cx="120" cy="108" rx="58" ry="12" fill="${c2}" stroke="${shade(c1, -45)}" stroke-width="3"/>
        <ellipse cx="120" cy="108" rx="46" ry="8" fill="${shade(c1, -30)}" opacity="0.6"/>
        <g fill="${shade(c1, -50)}" opacity="0.85">
          <circle cx="104" cy="134" r="5.5"/><circle cx="136" cy="134" r="5.5"/>
        </g>
        <path d="M96 124 l8 -6 l8 6 M128 124 l8 -6 l8 6 M92 152 h56 M96 160 h48" stroke="${shade(c1, -50)}" stroke-width="2.2" fill="none" opacity="0.8"/>
        ${patina}`;
    },

    gui(a, id) {
      const [c1, c2] = a.p;
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${shade(c1, -22)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="214" rx="82" ry="10" fill="#20292e" opacity="0.14"/>
        <path d="M66 116 C34 116 32 152 62 152" fill="none" stroke="${c1}" stroke-width="10" stroke-linecap="round"/>
        <path d="M174 116 C206 116 208 152 178 152" fill="none" stroke="${c1}" stroke-width="10" stroke-linecap="round"/>
        <path d="M56 112 C58 152 88 178 120 178 C152 178 182 152 184 112 Z" fill="url(#${id}g)" stroke="${shade(c1, -45)}" stroke-width="2.5"/>
        <ellipse cx="120" cy="112" rx="64" ry="13" fill="${c2}" stroke="${shade(c1, -45)}" stroke-width="3"/>
        <path d="M92 176 h56 l-6 22 h-44 Z" fill="${shade(c1, -30)}"/>
        <path d="M66 132 Q120 146 174 132 M70 152 Q120 166 170 152" stroke="${shade(c1, -45)}" stroke-width="2.4" fill="none" opacity="0.75"/>
        <g fill="${shade(c1, -50)}" opacity="0.8"><circle cx="104" cy="140" r="4.5"/><circle cx="136" cy="140" r="4.5"/></g>`;
    },

    zun(a, id) {
      const [c1, c2] = a.p;
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${shade(c1, -22)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="212" rx="66" ry="9" fill="#20292e" opacity="0.14"/>
        <path d="M74 48 C84 68 92 76 92 94 C92 112 66 120 66 142 C66 172 92 188 120 188 C148 188 174 172 174 142 C174 120 148 112 148 94 C148 76 156 68 166 48 Z"
              fill="url(#${id}g)" stroke="${shade(c1, -45)}" stroke-width="2.5"/>
        <ellipse cx="120" cy="48" rx="46" ry="10" fill="${c2}" stroke="${shade(c1, -45)}" stroke-width="3"/>
        <ellipse cx="120" cy="188" rx="40" ry="8" fill="${shade(c1, -28)}"/>
        <circle cx="92" cy="106" r="9" fill="none" stroke="${shade(c1, -45)}" stroke-width="3"/>
        <circle cx="148" cy="106" r="9" fill="none" stroke="${shade(c1, -45)}" stroke-width="3"/>
        <path d="M80 132 Q120 146 160 132 M82 158 Q120 170 158 158" stroke="${shade(c1, -45)}" stroke-width="2.2" fill="none" opacity="0.75"/>`;
    },

    lacquerbox(a, id) {
      const [c1, c2] = a.p;
      const gold = "#d9b36c";
      return `
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${shade(c1, 18)}"/><stop offset="1" stop-color="${shade(c1, -18)}"/>
        </linearGradient></defs>
        <ellipse cx="120" cy="200" rx="80" ry="11" fill="#20292e" opacity="0.14"/>
        <rect x="50" y="118" width="140" height="64" rx="16" fill="${c1}" stroke="${shade(c1, -45)}" stroke-width="2.5"/>
        <rect x="44" y="92" width="152" height="36" rx="18" fill="url(#${id}g)" stroke="${shade(c1, -45)}" stroke-width="2.5"/>
        <line x1="48" y1="128" x2="192" y2="128" stroke="${gold}" stroke-width="1.6" opacity="0.7"/>
        <circle cx="120" cy="92" r="8" fill="${gold}" stroke="#8a6420" stroke-width="1.5"/>
        ${petals(120, 110, 17, 6, gold, 1.8)}
        <path d="M70 150 q14 -8 28 0 q14 8 28 0 q14 -8 28 0" fill="none" stroke="${gold}" stroke-width="1.8" opacity="0.8"/>
        <circle cx="72" cy="166" r="2.4" fill="${gold}" opacity="0.8"/>
        <circle cx="168" cy="166" r="2.4" fill="${gold}" opacity="0.8"/>`;
    },

    tray(a, id) {
      const [c1] = a.p;
      const r = rng(a.seed);
      let inlay = "";
      for (let i = 0; i < 14; i++) {
        const ang = r() * Math.PI * 2, rr = 18 + r() * 48;
        inlay += `<circle cx="${(120 + Math.cos(ang) * rr).toFixed(1)}" cy="${(130 + Math.sin(ang) * rr * 0.68).toFixed(1)}" r="${(1.6 + r() * 2.4).toFixed(1)}" fill="${i % 3 ? "#bfe0ea" : "#e8f4f8"}" opacity="0.85"/>`;
      }
      return `
        <ellipse cx="120" cy="202" rx="90" ry="11" fill="#20292e" opacity="0.14"/>
        <ellipse cx="120" cy="132" rx="96" ry="72" fill="${c1}" stroke="#d9b38c" stroke-width="4"/>
        <ellipse cx="120" cy="132" rx="78" ry="56" fill="none" stroke="#d9b38c" stroke-width="1.6" opacity="0.8"/>
        <path d="M96 140 h48 l-8 -16 h-32 Z" fill="#bfe0ea" opacity="0.8"/>
        <rect x="112" y="122" width="16" height="18" fill="#e8f4f8" opacity="0.85"/>
        <path d="M150 108 q8 -8 16 0 q-8 6 -16 0 Z" fill="#e8f4f8" opacity="0.9"/>
        ${inlay}
        ${petals(120, 168, 14, 5, "#d9b38c", 1.6)}`;
    },
  };

  function svg(art, extraClass) {
    if (!art) return "";
    const kind = renderers[art.kind] || renderers.cup;
    const id = "art" + (++uidCounter) + "_" + (art.seed >>> 0);
    const body = kind(art, id);
    const label = `${art.kind} artefact illustration`;
    return `<svg class="art-svg ${extraClass || ""}" viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}">${body}</svg>`;
  }

  window.Art = { svg, rng };
})();
