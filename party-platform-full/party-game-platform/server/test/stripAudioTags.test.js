const test = require("node:test");
const assert = require("node:assert");
const { stripTags } = require("../games/stripAudioTags");

function id3v2(payload) {
  const size = payload.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  return Buffer.concat([head, payload]);
}

test("removes ID3v2 and ID3v1 tags around the audio", () => {
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]);
  const v1 = Buffer.concat([Buffer.from("TAG"), Buffer.alloc(125, 0x41)]);
  const file = Buffer.concat([id3v2(Buffer.from("TIT2 Jingle Bells".padEnd(300, "\0"))), audio, v1]);
  assert.deepStrictEqual(stripTags(file), audio);
});

test("leaves untagged audio alone", () => {
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x00, 9, 9]);
  assert.strictEqual(stripTags(audio), audio);
});

test("does not empty a file whose tag size is bogus", () => {
  const bogus = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f, 1, 2]);
  assert.strictEqual(stripTags(bogus).length, bogus.length);
});
