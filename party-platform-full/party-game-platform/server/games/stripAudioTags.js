// stripAudioTags.js
// Removes ID3 tags (title, artist, cover art) from an uploaded MP3 so that a
// phone's lock screen or media notification has no song name to show —
// in Find the Imposter, players must not be able to read what they hear.
const fs = require("fs");

function id3v2Length(buf) {
  if (buf.length < 10 || buf.toString("latin1", 0, 3) !== "ID3") return 0;
  // Sizes are "syncsafe": 7 bits per byte.
  const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
  const hasFooter = (buf[5] & 0x10) !== 0;
  return 10 + size + (hasFooter ? 10 : 0);
}

function stripTags(buf) {
  let start = 0;
  // Some files carry more than one ID3v2 block back to back.
  for (let n; start < buf.length && (n = id3v2Length(buf.subarray(start))) > 0; ) start += n;
  let end = buf.length;
  if (end - start >= 128 && buf.toString("latin1", end - 128, end - 125) === "TAG") end -= 128;
  if (start >= end || (start === 0 && end === buf.length)) return buf; // nothing to strip, or a bogus tag
  return buf.subarray(start, end);
}

function stripFileTags(filePath) {
  if (!/\.mp3$/i.test(filePath)) return false;
  const buf = fs.readFileSync(filePath);
  const out = stripTags(buf);
  if (out.length === buf.length) return false;
  fs.writeFileSync(filePath, out);
  return true;
}

module.exports = { stripTags, stripFileTags };
