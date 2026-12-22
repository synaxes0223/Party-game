---
name: Party Game Platform
description: One flat colour and one silly character per game; loud gift wrap for Christmas.
colors:
  ink: "#21153a"
  lobby: "#ffb720"
  find-the-imposter: "#2ec4d6"
  word-wolf: "#74b4ff"
  who-wrote-that: "#ff9d4d"
  x-people: "#ff97cd"
  pass-the-bomb: "#ff6250"
  secret-missions: "#b69dff"
  slip-up: "#5fdca6"
  avalon: "#a5d64c"
  clocktower: "#251a45"
  panel: "#ffffff"
  xmas-red: "#cf2238"
  xmas-green: "#0b6b45"
  xmas-pink: "#ffb3c7"
  xmas-gold: "#ffc72e"
  xmas-ink: "#0c3325"
typography:
  display:
    fontFamily: "Bagel Fat One, KuaiLe, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontWeight: 400
    lineHeight: 1.08
  display-christmas:
    fontFamily: "Chango, KuaiLe, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontWeight: 400
    lineHeight: 1.15
  body:
    fontFamily: "Rubik, system-ui, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: "1.0625rem"
    lineHeight: 1.5
rounded:
  sm: "16px"
  lg: "26px"
  pill: "999px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    rounded: "{rounded.pill}"
    height: "60px"
---

# Design System: Party Game Platform

## Overview
Normal games: the whole screen is the game's flat colour, a drawn character reacts on top, and controls sit in white cards. Christmas pages: patterned gift wrap everywhere, with text only on solid labels, tags and cards. Tokens live in `server/public/shared/party.css`; Christmas overrides are in `christmas/christmas.css`.

## Colors
`body[data-game]` picks `--ground` and `--soft` (the quiet fill inside cards). `cast.js` sets that attribute. Text on a ground is ink; Clocktower is the one dark game, so a phone never lights up a secret. Christmas-mode rooms add `body.xmas-game`.

## Typography
Display faces are for headings, codes and big numbers. Small numbers use Rubik 700-800, because the display faces close up below about 20px. All fonts are bundled subsets so they work offline. The Chinese display font holds only characters found in `shared/i18n/*.js` when it was built; new ones fall back to the system font.

## Layout
Phones: mascot, heading, card, one thumb-sized main button. Host from 900px: mascot left, task right; the lobby has the room code on the left and games on the right, with a sticky start bar. The top bar holds rules, wheel, quit and language.

## Elevation & Depth
Flat. Shadows only on things that truly float: dialogs, the wheel panel, toasts, the sticky start bar.

## Shapes
Pills for buttons and people, 26px cards. Presses squash (`scale(1.04, 0.86)`) and spring back.

## Components
- **Cast** (`cast.js`): 16 mascots with moods; a stable face for every player name. Decorative, always `aria-hidden`.
- **Icons** (`icons.css`): `data-ico="name"`, takes the text colour. No emoji in the interface.
- **Rules sheet** (`party-ui.js`): three steps per game. A new game needs an entry here, in `GAME_MASCOT`, and a colour.
- **Present**: the hidden Christmas leaderboard is wrapped and tears open at the reveal.

## Do's and Don'ts
- Do write jokes in headings, waiting and result text, in both languages. Keep rules, buttons and errors plain.
- Do keep tap targets at 44px or more and body text at 4.5:1 contrast.
- Don't put text straight on the detailed gift-wrap pattern.
- Don't animate anything without honouring reduced motion.
