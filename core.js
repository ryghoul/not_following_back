// Core logic: read an Instagram export (zip or JSON files) and compare followers/following.
// Everything runs locally in the browser; no file is ever uploaded.

const FOLLOWERS_RE = /^followers(_\d+)?\.json$/i;
const FOLLOWING_RE = /^following\.json$/i;
const HTML_EXPORT_RE = /^(followers(_\d+)?|following)\.html$/i;

const baseName = (path) => path.split(/[\\/]/).pop();

// ---------- Minimal ZIP reader (only reads the entries we need) ----------

async function readBytes(file, start, length) {
  return new Uint8Array(await file.slice(start, start + length).arrayBuffer());
}

async function listZipEntries(file) {
  const tailLen = Math.min(file.size, 65557); // EOCD (22) + max comment (65535)
  const tail = await readBytes(file, file.size - tailLen, tailLen);
  const tv = new DataView(tail.buffer);

  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("This doesn't look like a valid .zip file.");

  let count = tv.getUint16(eocd + 10, true);
  let cdSize = tv.getUint32(eocd + 12, true);
  let cdOffset = tv.getUint32(eocd + 16, true);

  // ZIP64 (very large exports)
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20;
    if (loc < 0 || tv.getUint32(loc, true) !== 0x07064b50) throw new Error("Unsupported zip format.");
    const z64Offset = Number(tv.getBigUint64(loc + 8, true));
    const z64 = new DataView((await readBytes(file, z64Offset, 56)).buffer);
    if (z64.getUint32(0, true) !== 0x06064b50) throw new Error("Unsupported zip format.");
    count = Number(z64.getBigUint64(32, true));
    cdSize = Number(z64.getBigUint64(40, true));
    cdOffset = Number(z64.getBigUint64(48, true));
  }

  const cd = await readBytes(file, cdOffset, cdSize);
  const v = new DataView(cd.buffer);
  const decoder = new TextDecoder();
  const entries = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    let compSize = v.getUint32(p + 20, true);
    let size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    let offset = v.getUint32(p + 42, true);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen));

    // ZIP64 extra field holds the real values for any field set to 0xFFFFFFFF
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = v.getUint16(e, true), len = v.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(v.getBigUint64(q, true)); q += 8; }
        if (compSize === 0xffffffff) { compSize = Number(v.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(v.getBigUint64(q, true)); }
      }
      e += 4 + len;
    }

    entries.push({ name, method, compSize, size, offset });
    p = extraEnd + commentLen;
  }
  return entries;
}

async function readZipEntryText(file, entry) {
  const header = new DataView((await readBytes(file, entry.offset, 30)).buffer);
  if (header.getUint32(0, true) !== 0x04034b50) throw new Error(`Corrupt zip entry: ${entry.name}`);
  const dataStart = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const blob = file.slice(dataStart, dataStart + entry.compSize);

  if (entry.method === 0) return new TextDecoder().decode(await blob.arrayBuffer());
  if (entry.method === 8) {
    const stream = blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return await new Response(stream).text();
  }
  throw new Error(`Unsupported compression in ${entry.name}`);
}

// ---------- Parsing Instagram's JSON ----------

function extractEntries(doc) {
  if (Array.isArray(doc)) return doc;
  if (doc && typeof doc === "object") {
    return Object.values(doc).filter(Array.isArray).flat();
  }
  return [];
}

function usernameFromEntry(entry) {
  const data = (entry.string_list_data && entry.string_list_data[0]) || {};
  let name = data.value || entry.title;
  if (!name && data.href) {
    // e.g. https://www.instagram.com/_u/username or https://www.instagram.com/username/
    name = data.href.replace(/\/+$/, "").split("/").pop();
  }
  return { name: name ? String(name).trim().toLowerCase() : null, timestamp: data.timestamp || null };
}

function buildMap(docs) {
  const map = new Map();
  for (const doc of docs) {
    for (const entry of extractEntries(doc)) {
      if (entry && typeof entry === "object") {
        const { name, timestamp } = usernameFromEntry(entry);
        if (name) map.set(name, timestamp);
      }
    }
  }
  return map;
}

// ---------- Loading files ----------

// files: array of File/Blob objects with a .name (zip files and/or JSON files)
async function loadExport(files) {
  const found = []; // { path, kind, read: () => Promise<string> }
  let sawHtml = false;

  for (const file of files) {
    const fname = file.webkitRelativePath || file.name;
    if (/\.zip$/i.test(file.name)) {
      for (const entry of await listZipEntries(file)) {
        const b = baseName(entry.name);
        if (HTML_EXPORT_RE.test(b)) sawHtml = true;
        const kind = FOLLOWERS_RE.test(b) ? "followers" : FOLLOWING_RE.test(b) ? "following" : null;
        if (kind) found.push({ path: entry.name, kind, read: () => readZipEntryText(file, entry) });
      }
    } else {
      const b = baseName(fname);
      if (HTML_EXPORT_RE.test(b)) sawHtml = true;
      const kind = FOLLOWERS_RE.test(b) ? "followers" : FOLLOWING_RE.test(b) ? "following" : null;
      if (kind) found.push({ path: fname, kind, read: () => file.text() });
    }
  }

  // Prefer the real followers_and_following folder if other matches exist elsewhere
  const preferred = found.filter((f) => /followers_and_following/i.test(f.path));
  const use = preferred.length ? preferred : found;

  const followersFiles = use.filter((f) => f.kind === "followers");
  const followingFiles = use.filter((f) => f.kind === "following");

  if (!followersFiles.length || !followingFiles.length) {
    if (sawHtml) {
      throw new Error("This export is in HTML format. Request a new export and set Format to JSON.");
    }
    const missing = !followersFiles.length ? "followers" : "following";
    throw new Error(
      `Couldn't find your ${missing} list in this file. Make sure you exported "Followers and following" in JSON format.`
    );
  }

  const parse = async (list) =>
    Promise.all(
      list.map(async (f) => {
        try { return JSON.parse(await f.read()); }
        catch { throw new Error(`Couldn't read ${baseName(f.path)}. The file may be damaged.`); }
      })
    );

  return analyze(buildMap(await parse(followersFiles)), buildMap(await parse(followingFiles)));
}

function analyze(followers, following) {
  const pick = (from, exclude) =>
    [...from.keys()].filter((u) => !exclude.has(u)).sort().map((u) => ({ username: u, timestamp: from.get(u) }));

  // Detect an export that wasn't made with "All time": followers only go back about a year
  // while the following list goes back much further.
  const times = (m) => [...m.values()].filter(Boolean);
  const fTimes = times(followers), gTimes = times(following);
  let possiblyIncomplete = false;
  if (fTimes.length && gTimes.length) {
    const oldestFollower = Math.min(...fTimes);
    const oldestFollowing = Math.min(...gTimes);
    const newest = Math.max(...fTimes, ...gTimes);
    const DAY = 86400;
    possiblyIncomplete = newest - oldestFollower < 400 * DAY && oldestFollower - oldestFollowing > 90 * DAY;
  }

  return {
    followersCount: followers.size,
    followingCount: following.size,
    notFollowingBack: pick(following, followers),
    fans: pick(followers, following),
    possiblyIncomplete,
  };
}

if (typeof module !== "undefined") module.exports = { loadExport, listZipEntries, analyze };
