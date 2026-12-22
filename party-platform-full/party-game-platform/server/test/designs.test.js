const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const express = require("express");
const { pickDesign, createDesignStatic } = require("../designs");

const ROOT = path.join(__dirname, "..");
const classicDir = path.join(ROOT, "public");
const sillyDir = path.join(ROOT, "public-silly");
const SILLY = "party-design=silly";
const PAGES = [
  ["host", "screen-start"],
  ["player", "screen-join"],
  ["christmas", "xmas-join"],
  ["christmas/admin", "admin-login"],
];

let server;
test.before(async () => {
  const app = express();
  app.use(createDesignStatic({ classicDir, sillyDir }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
});
test.after(() => server.close());

// Plain http.get: fetch() would tidy up the traversal path before sending it.
function get(url, cookie, headers = {}) {
  return new Promise((resolve, reject) => {
    const options = {
      host: "127.0.0.1",
      port: server.address().port,
      path: url,
      headers: { ...headers, ...(cookie ? { cookie } : {}) },
    };
    http.get(options, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on("error", reject);
  });
}
const read = (dir, file) => fs.readFileSync(path.join(dir, file), "utf8");

test("pickDesign is classic unless the cookie says exactly silly", () => {
  for (const header of [undefined, "", "party-design=xyz", "party-design=%E0%A4%A", "xparty-design=silly"]) {
    assert.equal(pickDesign(header), "classic", String(header));
  }
  assert.equal(pickDesign("a=1; party-design=silly; b=2"), "silly");
});

for (const [page] of PAGES) {
  test(`/${page}/ follows the device's design`, async () => {
    const file = `${page}/index.html`;
    assert.notEqual(read(classicDir, file), read(sillyDir, file));
    assert.equal((await get(`/${page}/`)).body, read(classicDir, file));
    assert.equal((await get(`/${page}/`, "party-design=nope")).body, read(classicDir, file));
    assert.equal((await get(`/${page}/`, SILLY)).body, read(sillyDir, file));
  });
}

test("silly falls back to classic files it did not change, and classic never sees silly-only files", async () => {
  const shared = await get("/shared/session.js", SILLY);
  assert.equal(shared.status, 200);
  assert.equal(shared.body, read(classicDir, "shared/session.js"));
  assert.equal((await get("/shared/party.css", SILLY)).status, 200);
  assert.equal((await get("/shared/party.css")).status, 404);
});

test("a cached file from one design is never reused for the other", async () => {
  const classic = await get("/host/style.css");
  assert.equal(classic.headers.vary, "Cookie");
  assert.equal(classic.headers["cache-control"], "no-cache");
  const same = await get("/host/style.css", null, { "if-none-match": classic.headers.etag });
  assert.equal(same.status, 304);
  const switched = await get("/host/style.css", SILLY, { "if-none-match": classic.headers.etag });
  assert.equal(switched.status, 200);
});

test("silly mode does not expose files outside the page folders", async () => {
  assert.notEqual((await get("/..%2findex.js", SILLY)).status, 200);
});

for (const dir of [classicDir, sillyDir]) {
  for (const [page, panelId] of PAGES) {
    test(`${path.basename(dir)}/${page} has the design switch on its first panel only`, () => {
      const html = read(dir, `${page}/index.html`);
      assert.equal(html.split("data-design-switch").length - 1, 1);
      const panel = html.slice(html.indexOf(`id="${panelId}"`)).split("</section>")[0];
      assert.match(panel, /data-design-switch/);
      const i18nAt = html.indexOf('src="/shared/i18n.js"');
      assert.ok(i18nAt > 0 && html.indexOf('src="/shared/design-switch.js"') > i18nAt);
    });
  }
}
