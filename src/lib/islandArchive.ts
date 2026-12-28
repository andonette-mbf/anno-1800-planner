// Read only directory blocks and the two continental islands. Never load a whole RDA.

const read = async (f: File, p: number, n: number) => {
  if (p < 0 || p + n > f.size || n > 500000000) throw Error("Unexpected size");
  return new Uint8Array(await f.slice(p, p + n).arrayBuffer());
};
const view = (x: Uint8Array) => new DataView(x.buffer, x.byteOffset, x.length),
  u = (d: DataView, i: number) => d.getUint32(i, true),
  big = (d: DataView, i: number) => Number(d.getBigUint64(i, true));
const inflate = async (x: Uint8Array<ArrayBuffer>, expected: number) => {
  if (expected > 500000000) throw Error("Block too large");
  const data = new Uint8Array(expected);
  const reader = new Blob([x])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let used = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (used + value.length > expected) {
      await reader.cancel();
      throw Error("Block exceeds declared size");
    }
    data.set(value, used);
    used += value.length;
  }
  if (used !== expected) throw Error("Truncated block");
  return data;
};
export async function scan(f: File) {
  const hdr = await read(f, 0, 792),
    hits = [];
  if (new TextDecoder().decode(hdr.slice(0, 18)) !== "Resource File V2.2")
    throw Error("Expected RDA 2.2");
  let p = big(view(hdr), 784);
  while (p < f.size) {
    const d = view(await read(f, p, 32)),
      fl = u(d, 0),
      n = u(d, 4),
      c = big(d, 8),
      next = big(d, 24);
    if (next <= p || n > 500000) throw Error("Invalid block");
    if (n && !(fl & 8)) {
      if (fl & 2) throw Error("Unsupported block");
      const pForBlock = p;
      let start = p - c - (fl & 4 ? 16 : 0),
        h = await read(f, start, c);
      if (fl & 1) h = await inflate(h, 560 * n);
      if (h.length !== 560 * n) throw Error("Unexpected directory");
      const dec = new TextDecoder("utf-16le"),
        v = view(h);
      for (let i = 0; i < h.length; i += 560) {
        const path = dec
            .decode(h.subarray(i, i + 520))
            .split("\0")[0]
            .toLowerCase()
            .replaceAll("\\", "/"),
          name = path.split("/").pop() ?? "";
        if (
          path !== "data/config/export/main/asset/assets.xml" &&
          !/^(moderate_c_01|colony01_c_01)\.a7m(info)?$|^(moderate_c_01|colony01_l_01_dlc12enlarged)\.a7t(info)?$/.test(
            name,
          )
        )
          continue;
        const off = big(v, i + 520),
          len = big(v, i + 528),
          size = big(v, i + 536);
        hits.push({
          name,
          source: f.name,
          load: async () => {
            let data;
            if (fl & 4) {
              const count = big(view(await read(f, pForBlock - 16, 16)), 0);
              data = await read(f, start - count, count);
              if (fl & 1)
                data = await inflate(
                  data,
                  big(view(await read(f, pForBlock - 16, 16)), 8),
                );
              data = data.slice(off, off + size);
            } else {
              data = await read(f, off, len);
              if (fl & 1) data = await inflate(data, size);
            }
            if (data.length !== size) throw Error("Size mismatch");
            return data;
          },
        });
      }
    }
    p = next;
  }
  return hits;
}
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i;
});
function zip(entries: Map<string, Uint8Array<ArrayBuffer>>) {
  let chunks = [],
    dir = [],
    pos = 0,
    ds = 0;
  for (let [name, data] of entries) {
    let crc = -1;
    for (let i = 0; i < data.length; i++)
      crc = table[(crc ^ data[i]) & 255] ^ (crc >>> 8);
    let h = new Uint8Array(30 + name.length),
      d = view(h),
      w = (i: number, x: number) => d.setUint16(i, x, true),
      l = (i: number, x: number) => d.setUint32(i, x, true);
    l(0, 0x04034b50);
    w(4, 20);
    w(12, 33);
    l(14, ~crc);
    l(18, data.length);
    l(22, data.length);
    w(26, name.length);
    h.set(new TextEncoder().encode(name), 30);
    let a = new Uint8Array(46 + name.length);
    d = view(a);
    l(0, 0x02014b50);
    w(4, 20);
    a.set(h.slice(4, 30), 6);
    l(42, pos);
    a.set(h.slice(30), 46);
    chunks.push(h, data);
    dir.push(a);
    pos += h.length + data.length;
    ds += a.length;
  }
  let end = new Uint8Array(22),
    v = view(end);
  v.setUint32(0, 0x06054b50, true);
  for (let i of [8, 10]) v.setUint16(i, dir.length, true);
  v.setUint32(12, ds, true);
  v.setUint32(16, pos, true);
  return new Blob([...chunks, ...dir, end], { type: "application/zip" });
}

export async function islandArchive(
  files: File[],
  progress: (s: string) => void,
) {
  const matches = new Map<string, Awaited<ReturnType<typeof scan>>[number]>();
  const notes: string[] = [];
  // Later DLC and patch archives replace earlier assets with the same name.
  const numbered = files
    .filter((f) => /^data\d+\.rda$/i.test(f.name))
    .sort((a, b) => parseInt(b.name.slice(4)) - parseInt(a.name.slice(4)));
  if (!numbered.length)
    throw Error(
      "Select the numbered data archives in Anno 1800’s maindata folder.",
    );
  for (const f of numbered) {
    progress("Checking " + f.name);
    try {
      for (const hit of await scan(f))
        if (!matches.has(hit.name)) matches.set(hit.name, hit);
    } catch {
      notes.push("Could not read " + f.name);
    }
  }
  const items = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const [name, hit] of matches) {
    progress("Reading " + name);
    try {
      items.set(name, await hit.load());
      notes.push(name + " · " + hit.source);
    } catch {
      notes.push("Could not extract " + name);
    }
  }
  for (const name of [
    "assets.xml",
    "moderate_c_01.a7m",
    "colony01_c_01.a7m",
    "moderate_c_01.a7tinfo",
    "colony01_l_01_dlc12enlarged.a7tinfo",
  ])
    if (!items.has(name)) notes.push("Missing " + name);
  return { blob: items.size ? zip(items) : null, notes, count: items.size };
}
