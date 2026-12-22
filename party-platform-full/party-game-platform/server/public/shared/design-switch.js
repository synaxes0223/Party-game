// design-switch.js
// Lets each device pick how the pages look: "Classic" or "Silly".
// The choice is a cookie because the server has to know it before it sends the
// page (see designs.js). Loaded right after i18n.js by both designs; it fills
// the [data-design-switch] slot on each page's first panel, so the switch goes
// away with that panel once someone has joined.
(function () {
  const COOKIE = "party-design";
  const DESIGNS = [
    { id: "classic", label: "Classic" },
    { id: "silly", label: "Silly" },
  ];

  window.i18n.add({ Design: "设计", Classic: "经典版", Silly: "搞怪版" });

  const isSilly = document.cookie.split(";").some((pair) => pair.trim() === `${COOKIE}=silly`);
  const current = isSilly ? "silly" : "classic";

  function choose(id) {
    if (id === current) return;
    document.cookie = `${COOKIE}=${id}; path=/; max-age=${365 * 24 * 60 * 60}; SameSite=Lax`;
    location.reload();
  }

  // English text here: i18n.js translates it on load and on language changes.
  for (const slot of document.querySelectorAll("[data-design-switch]")) {
    slot.setAttribute("role", "group");
    slot.setAttribute("aria-label", "Design");
    const label = document.createElement("span");
    label.textContent = "Design";
    slot.append(label);
    for (const { id, label: text } of DESIGNS) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.dataset.design = id;
      button.setAttribute("aria-pressed", String(id === current));
      button.addEventListener("click", () => choose(id));
      slot.append(button);
    }
  }
})();
