# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Players:** friends and family at a party, on their own phones, often in a dim, noisy room and mid-conversation. They join with a 4-letter code or QR and glance at the screen between talking.
- **Host:** one person running the room from a laptop, often shown on a TV. They choose games, move rounds along and usually play too.
- **Christmas admin:** the person running the Christmas event: points, groups, songs, votes and big-screen reveals.

## Product Purpose

Run in-person party games over the local WiFi with no app install and no accounts. Success: people join within seconds, always know what to do next, and spend the night looking at and laughing with each other.

## Positioning

One shared room holds many games, and it can give each phone something different at the same moment: another song, another word, a secret role or a hidden mission.

## Operating Context

- Phones, a laptop and often a TV on the same WiFi or hotspot, sometimes with no internet.
- People talk out loud; the screens support the conversation.
- The Christmas event adds a guest hub, an admin page, group draws, votes, and points that stay secret until the host reveals them.

## Capabilities and Constraints

- Plain HTML, CSS and JavaScript served by Node/Express with Socket.IO. No build step.
- Everything must work offline on the LAN, so fonts, icons and art are served by the app.
- English and Simplified Chinese everywhere. The English string is the translation key, so wording changes must update both.
- Secret information (roles, words, which song, hidden points) must never be hinted at by decoration.

## Brand Commitments

- Normal game pages: silly drawn characters, with short and clear wording.
- Christmas pages: loud gift-wrapping paper, ribbons and gift tags; points and rankings are unwrapped.
- Headings, waiting messages and results may be funny in both languages. Rules, buttons and errors stay plain.

## Product Principles

1. The next action is obvious at a glance, across a noisy room.
2. The joke never hides the instruction.
3. Never leak a secret through colour, art or motion.
4. Nobody gets stuck: every screen shows what is happening and has a way out.

## Accessibility & Inclusion

Readable in dim light and from sofa distance, usable by all ages, keyboard operable on the host and admin pages, and respectful of reduced-motion settings.
