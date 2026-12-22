// party-ui.js
// Things every game page shares: the "How to play" sheet, the top bar, and
// pressed-state for tab-like buttons. Load after i18n.js and cast.js.
(function () {
  const RULES = {
    "find-the-imposter": ["Find the Imposter", [
      "Earphones in. Everyone hears the same song, except one imposter.",
      "Dance, hum and describe it. Who seems to be hearing something else?",
      "Vote on your phone. The imposter wins if only two players are left.",
    ]],
    "word-wolf": ["Word Wolf", [
      "Everyone gets the same secret word, except the wolf, whose word is slightly different.",
      "Talk about your word without ever saying it.",
      "Vote out whoever sounds a little off.",
    ]],
    "who-wrote-that": ["Who Wrote That?", [
      "Everyone answers the same question anonymously.",
      "Answers appear on the big screen one at a time.",
      "Guess who wrote each one. You also score for fooling people.",
    ]],
    "x-people": ["X People In This Room", [
      "Answer yes or no. Nobody ever sees your answer.",
      "Guess how many people said yes.",
      "The closer your guess, the more points you get.",
    ]],
    "pass-the-bomb": ["Pass The Bomb", [
      "Holding the bomb? Say something that fits the category out loud.",
      "Tap PASS to throw it to the next person.",
      "Don't be holding it when it blows. Fewest booms wins.",
    ]],
    "secret-missions": ["Secret Mission Bingo", [
      "You get three missions to do in real life without being noticed.",
      "Tap Claim after you finish one.",
      "Spot someone doing theirs? Accuse them. You only get a few accusations.",
    ]],
    "slip-up": ["Slip-Up", [
      "Everyone can see your forbidden word or action, except you.",
      "Trick the others into doing theirs.",
      "The host marks who gets caught. Fewest catches wins.",
    ]],
    avalon: ["Avalon", [
      "The leader picks a team and everyone votes on it.",
      "The team does the quest. Evil players may secretly make it fail.",
      "Good needs three successes, and then Merlin must stay hidden from the Assassin.",
    ]],
    botc: ["Blood on the Clocktower", [
      "At night, some players wake up and use their power on their phone.",
      "By day, talk, nominate and vote on who to execute.",
      "Good wins when the Demon dies. Evil wins when two players are left alive.",
    ]],
  };

  const bar = document.querySelector(".topbar");
  const btn = document.getElementById("btn-rules");
  const sheet = document.getElementById("rules-sheet");

  function currentRules() {
    return RULES[document.body.dataset.game];
  }
  btn.addEventListener("click", () => {
    const rules = currentRules();
    if (!rules) return;
    sheet.querySelector("h2").textContent = t(rules[0]);
    const list = sheet.querySelector("ol");
    list.innerHTML = "";
    for (const step of rules[1]) {
      const li = document.createElement("li");
      li.textContent = t(step);
      list.appendChild(li);
    }
    sheet.showModal();
  });

  // Close a sheet by its button or by clicking outside it.
  document.querySelectorAll("dialog.sheet").forEach((d) => {
    d.addEventListener("click", (e) => {
      if (e.target === d || e.target.closest("[data-close]")) d.close();
    });
  });

  // Escape closes the wheel panel, like the sheets.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".wheel-panel:not(.hidden)").forEach((p) => p.classList.add("hidden"));
  });

  function sync() {
    btn.hidden = !currentRules();
    const lang = document.getElementById("lang-toggle");
    if (lang && lang.parentElement !== bar) bar.appendChild(lang);
    document.querySelectorAll(".tab-btn, .spice-btn").forEach((b) => {
      const on = String(b.classList.contains("active"));
      if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
    });
  }
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "data-game"] });
  sync();
})();
