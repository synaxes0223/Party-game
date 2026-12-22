// designs.js
// Two looks for the same pages. "classic" lives in public/ and is the default.
// "silly" lives in public-silly/, which holds only the files that differ, so
// anything missing there comes from public/. Each device picks its own look
// (public/shared/design-switch.js sets the cookie), and the URLs stay the same.

const express = require("express");

const COOKIE = "party-design";

function pickDesign(cookieHeader) {
  const silly = String(cookieHeader || "")
    .split(";")
    .some((pair) => pair.trim() === `${COOKIE}=silly`);
  return silly ? "silly" : "classic";
}

function createDesignStatic({ classicDir, sillyDir }) {
  // One URL has two possible files, so browsers must check back every time.
  const options = {
    setHeaders(res) {
      res.setHeader("Cache-Control", "no-cache");
      res.vary("Cookie");
    },
  };
  const classic = express.static(classicDir, options);
  const silly = express.static(sillyDir, options);

  return (req, res, next) => {
    if (pickDesign(req.headers.cookie) === "classic") return classic(req, res, next);
    silly(req, res, (err) => (err ? next(err) : classic(req, res, next)));
  };
}

module.exports = { pickDesign, createDesignStatic };
