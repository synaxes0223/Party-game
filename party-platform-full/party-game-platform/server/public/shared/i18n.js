// i18n.js
// English / 华文 (Simplified Chinese) switching for the host and player pages.
// Loaded as a classic script before every page script; exposes window.i18n
// plus the shorthands window.t and window.tr.
//
// - The English text IS the key: t("Join Room") returns "加入房间" in Chinese
//   mode and "Join Room" otherwise, so a missing translation degrades to
//   English instead of showing a key name.
// - t("{name} was voted out", { name }) fills {placeholders} after lookup.
// - tr(text) is for text that comes from the server (game names, prompts,
//   word pairs, error messages…). It tries an exact match, then the regex
//   patterns registered with addPatterns. Player-typed text never matches and
//   passes through unchanged.
// - Static HTML needs no markup: on load and on every switch, text nodes and
//   placeholder / aria-label / title attributes are translated in place.
//   Mark a subtree with data-no-i18n to leave it alone.
// - Each device picks its own language (stored in localStorage), so a room
//   can mix English and Chinese players. Switching fires an "i18n:change"
//   event on window; text that JS already rendered updates at the next render.
(function () {
  const STORAGE_KEY = "party-lang";
  const SUPPORTED = ["en", "zh"];
  const dict = { zh: Object.create(null) };
  const patterns = { zh: [] };

  function detectLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (SUPPORTED.includes(saved)) return saved;
    } catch (err) {
      // private browsing — fall through to the browser language
    }
    const nav = (navigator.language || "").toLowerCase();
    return nav.startsWith("zh") ? "zh" : "en";
  }

  let lang = detectLang();

  function fill(str, vars) {
    if (!vars) return str;
    return str.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }

  function lookup(key) {
    if (lang === "en") return undefined;
    const table = dict[lang];
    return table && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
  }

  // UI text written in our own code.
  function t(key, vars) {
    if (key == null) return "";
    const hit = lookup(key);
    return fill(hit !== undefined ? hit : key, vars);
  }

  // Text that came from the server. Exact match first, then patterns.
  function tr(text) {
    if (text == null) return "";
    const s = String(text);
    if (lang === "en") return s;
    const exact = lookup(s);
    if (exact !== undefined) return exact;
    const trimmed = s.trim();
    if (trimmed !== s) {
      const hit = lookup(trimmed);
      if (hit !== undefined) return s.replace(trimmed, hit);
    }
    for (const [re, out] of patterns[lang] || []) {
      const m = s.match(re);
      if (!m) continue;
      if (typeof out === "function") return out(m, tr);
      // "$1" style groups; each captured group is itself passed through tr()
      // so e.g. a role or game name inside a sentence is translated too.
      return out.replace(/\$(\d+)/g, (x, n) => (m[n] !== undefined ? tr(m[n]) : ""));
    }
    return s;
  }

  // Like tr(), but a "context:text" key wins when one exists. Used where a
  // word means something else elsewhere, e.g. the Word Wolf word "Wolf" (狼)
  // versus the role name "Wolf" (卧底).
  function trIn(context, text) {
    if (text == null) return "";
    const hit = lookup(context + ":" + String(text));
    return hit !== undefined ? hit : tr(text);
  }

  function add(table, targetLang) {
    const l = targetLang || "zh";
    dict[l] = dict[l] || Object.create(null);
    Object.assign(dict[l], table);
    reverse = null;
  }

  // list: [[RegExp, "replacement with $1" | (match, tr) => string], ...]
  function addPatterns(list, targetLang) {
    const l = targetLang || "zh";
    patterns[l] = patterns[l] || [];
    patterns[l].push(...list);
  }

  // ---- static DOM translation -------------------------------------------
  // For every text node / attribute we remember the English original and the
  // value we last wrote. If page code has since replaced the text itself, the
  // current text becomes the new original.
  const ATTRS = ["placeholder", "aria-label", "title"];
  const textState = new WeakMap(); // node -> { src, out }
  const attrState = new WeakMap(); // element -> { [attr]: { src, out } }

  function translateString(src) {
    const core = src.trim();
    if (!core) return src;
    const hit = lookup(core);
    return hit === undefined ? src : src.replace(core, hit);
  }

  // Chinese text -> its English key, so text that page code rendered with
  // t() while in Chinese mode can be switched back without a re-render.
  let reverse = null;
  function toEnglish(src) {
    const core = src.trim();
    if (!core || !dict.zh) return src;
    if (!reverse) {
      reverse = Object.create(null);
      // When two English keys share one Chinese value we can't tell which
      // was meant, so such values are left as they are.
      const AMBIGUOUS = {};
      for (const k of Object.keys(dict.zh)) {
        const v = dict.zh[k];
        if (v in reverse && reverse[v] !== k) reverse[v] = AMBIGUOUS;
        else reverse[v] = k;
      }
      for (const v of Object.keys(reverse)) if (reverse[v] === AMBIGUOUS) delete reverse[v];
    }
    const hit = reverse[core];
    return hit === undefined ? src : src.replace(core, hit);
  }

  function skip(el) {
    return !el || el.closest("script, style, [data-no-i18n]");
  }

  function translateTextNode(node) {
    if (skip(node.parentElement)) return;
    let st = textState.get(node);
    if (!st || node.nodeValue !== st.out) {
      st = { src: toEnglish(node.nodeValue), out: null };
    }
    st.out = lang === "en" ? st.src : translateString(st.src);
    if (node.nodeValue !== st.out) node.nodeValue = st.out;
    textState.set(node, st);
  }

  function translateAttrs(el) {
    if (skip(el)) return;
    let all = attrState.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      all = all || {};
      const cur = el.getAttribute(a);
      let st = all[a];
      if (!st || cur !== st.out) st = { src: toEnglish(cur), out: null };
      st.out = lang === "en" ? st.src : translateString(st.src);
      if (cur !== st.out) el.setAttribute(a, st.out);
      all[a] = st;
    }
    if (all) attrState.set(el, all);
  }

  function apply(root) {
    const start = root || document.body;
    if (!start) return;
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n = walker.currentNode;
    while (n) {
      if (n.nodeType === Node.TEXT_NODE) translateTextNode(n);
      else translateAttrs(n);
      n = walker.nextNode();
    }
    if (!titleSrc) titleSrc = document.title;
    document.title = lang === "en" ? titleSrc : translateString(titleSrc);
    document.documentElement.lang = lang === "zh" ? "zh-Hans" : "en";
  }
  let titleSrc = null;

  // ---- language switch button -------------------------------------------
  function renderToggle() {
    let btn = document.getElementById("lang-toggle");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "lang-toggle";
      btn.className = "lang-toggle";
      btn.setAttribute("data-no-i18n", "");
      btn.addEventListener("click", () => setLang(lang === "zh" ? "en" : "zh"));
      document.body.appendChild(btn);
    }
    // Show the language you would switch TO.
    btn.textContent = lang === "zh" ? "EN" : "中文";
    btn.setAttribute("aria-label", lang === "zh" ? "Switch to English" : "切换到华文");
  }

  function setLang(next) {
    if (!SUPPORTED.includes(next) || next === lang) return;
    lang = next;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch (err) {
      // not persisted — still switches for this page
    }
    apply();
    renderToggle();
    window.dispatchEvent(new CustomEvent("i18n:change", { detail: { lang } }));
  }

  function init() {
    apply();
    renderToggle();
  }

  window.i18n = {
    t,
    tr,
    trIn,
    add,
    addPatterns,
    apply,
    setLang,
    getLang: () => lang,
    isZh: () => lang === "zh",
  };
  window.t = t;
  window.tr = tr;

  // Dictionaries are loaded by later <script> tags, so translate the static
  // page once everything synchronous has run.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    setTimeout(init, 0);
  }
})();
