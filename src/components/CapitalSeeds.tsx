"use client";
import { Panel, Disclosure, DisclosureTitle } from "./ui/PageLayout";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "./ui/table";
import { Label } from "./ui/label";
import { useRef, useState } from "react";
import type { CapitalMap, Deposits } from "@/lib/a7s";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Row = CapitalMap & { file: string };
const floor = (map: CapitalMap, key: keyof Deposits) =>
  Math.min(map.crown?.[key] ?? -1, map.manola?.[key] ?? -1);

export function CapitalSeeds({ preview }: { preview?: Row }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [oil, setOil] = useState("8"),
    [clay, setClay] = useState("3");
  const [bundle, setBundle] =
    useState<
      Awaited<ReturnType<typeof import("@/lib/islandArchive").islandArchive>>
    >();
  const [error, setError] = useState("");
  const saves = useRef<HTMLInputElement>(null),
    archives = useRef<HTMLInputElement>(null);
  const all = preview ? [preview, ...rows] : rows;
  const unique = Array.from(
    new Map(
      all.map((r) => [
        JSON.stringify([r.seed ?? r.file, r.crown, r.manola]),
        r,
      ]),
    ).values(),
  );
  const limit = (v: string) => Math.max(1, Math.ceil(Number(v) || 1));
  const match = (r: Row) =>
    floor(r, "clay") >= limit(clay) && floor(r, "oil") >= limit(oil);
  const ranked = unique.sort(
    (a, b) =>
      Number(match(b)) - Number(match(a)) ||
      Number(floor(b, "clay") > 0) - Number(floor(a, "clay") > 0) ||
      floor(b, "oil") - floor(a, "oil") ||
      floor(b, "clay") - floor(a, "clay"),
  );
  async function compare(files: File[]) {
    if (busy || !files.length) return;
    setBusy("Reading saves…");
    try {
      const { readCapitalMap } = await import("@/lib/a7s");
      // Read sequentially, keeping only counts. Each save can expand to hundreds of MB.
      for (const [i, f] of files.entries()) {
        setBusy("Reading " + (i + 1) + " of " + files.length + " · " + f.name);
        try {
          const { seed, crown, manola } = await readCapitalMap(f);
          setRows((prev) => [...prev, { file: f.name, seed, crown, manola }]);
        } catch {
          setFailed((prev) => [...prev, f.name]);
        }
      }
    } finally {
      setBusy("");
    }
  }
  async function extract(files: File[]) {
    if (busy || !files.length) return;
    setError("");
    setBundle(undefined);
    setBusy("Checking archives…");
    try {
      const { islandArchive } = await import("@/lib/islandArchive");
      setBundle(await islandArchive(files, setBusy));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not read the selected archives.",
      );
    } finally {
      setBusy("");
    }
  }
  function download() {
    if (!bundle?.blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(bundle.blob);
    a.download = "Anno-island-files.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const amounts = (d?: Deposits) =>
    d ? d.oil + " oil · " + d.clay + " clay" : "Unknown";
  function verdict(r: Row) {
    if (r.manola?.clay === 0 && r.crown?.clay === 0) return "No clay on either";
    if (r.manola?.clay === 0) return "No clay on Manola";
    if (r.crown?.clay === 0) return "No clay on Crown Falls";
    if (!r.crown || !r.manola) return "Incomplete map";
    if (match(r)) return "Meets both";
    return (
      [
        floor(r, "clay") < limit(clay) ? "clay" : "",
        floor(r, "oil") < limit(oil) ? "oil" : "",
      ]
        .filter(Boolean)
        .join(" & ") + " below minimum"
    );
  }
  return (
    <Panel
      aria-label="Capital seed comparison"
      className="text-base"
    >
      <h2 className="m-0 text-xl">Crown Falls &amp; Manola</h2>
      <p>
        Check one Anno 1800 save or compare several. This reads oil and clay
        from saved maps. It can’t search unplayed seeds.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Label>
          Minimum oil springs per island
          <Input
            type="number"
            min={1}
            step={1}
            value={oil}
            onChange={(e) => setOil(e.target.value)}
            onBlur={() => setOil(String(limit(oil)))}
          />
        </Label>
        <Label>
          Minimum clay deposits per island
          <Input
            type="number"
            min={1}
            step={1}
            value={clay}
            onChange={(e) => setClay(e.target.value)}
            onBlur={() => setClay(String(limit(clay)))}
          />
        </Label>
        <input
          hidden
          ref={saves}
          type="file"
          multiple
          accept=".a7s"
          aria-label="Compare Anno saves"
          onChange={(e) => {
            void compare(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <Button
          variant="primary"
          disabled={!!busy}
          onClick={() => saves.current?.click()}
        >
          Choose .a7s save files
        </Button>
        {(rows.length > 0 || failed.length > 0) && (
          <Button
            variant="outline"
            disabled={!!busy}
            onClick={() => {
              setRows([]);
              setFailed([]);
            }}
          >
            Clear comparisons
          </Button>
        )}
      </div>
      <p>
        Both islands need at least <strong>{limit(oil)} oil springs</strong> and{" "}
        <strong>{limit(clay)} clay deposits</strong> each. Higher counts qualify.
      </p>
      <div className="border border-dashed border-neutral-400 p-3 text-sm"
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault();
          void compare(Array.from(e.dataTransfer.files));
        }}>
        <strong>Drop .a7s files here or use the file picker above.</strong>{" "}
        If the folder looks empty, check Downloads on this device. For saves still
        on Shadow, use Send to local computer first. Your files stay local and
        your tracker stays unchanged.
      </div>
      <div role="status">{busy}</div>
      {!!failed.length && (
        <p role="alert">
          Couldn’t read {failed.join(", ")}. Choose complete single-player
          saves.
        </p>
      )}
      {!!ranked.length && (
        <>
          <strong>
            {ranked.filter(match).length} of {ranked.length} meet both minimums
          </strong>
          <div className="tablewrap">
            <Table aria-label="Capital deposits">
              <TableHeader>
                <TableRow>
                  <TableHead>Seed / save</TableHead>
                  <TableHead>Crown Falls</TableHead>
                  <TableHead>Manola</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ranked.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      <strong>{r.seed ?? "Seed unknown"}</strong>
                      <div className="break-all">{r.file}</div>
                    </TableCell>
                    <TableCell>{amounts(r.crown)}</TableCell>
                    <TableCell>{amounts(r.manola)}</TableCell>
                    <TableCell>
                      <span className={match(r) ? "pill pn" : "pill"}>
                        {verdict(r)}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {ranked.some((r) => !r.crown || !r.manola) && (
            <p>
              Unknown means the save has no readable deposit map for that
              island. Try a later save with both regions explored.
            </p>
          )}
        </>
      )}
      <Disclosure className="mt-4">
        <DisclosureTitle className="cursor-pointer font-semibold">
          Extract island files on Shadow PC
        </DisclosureTitle>
        <p>
          Optional. Open this page on your Windows PC. In the file picker, paste
          this folder into File name and press Enter.
        </p>
        <code className="block break-all select-all bg-neutral-100 p-3">
          C:\Program Files (x86)\Steam\steamapps\common\Anno 1800\maindata
        </code>
        <p>
          Click a file, press Ctrl+A, then Enter. Only numbered game archives
          are scanned. The ZIP includes available island layouts, templates and
          configuration. It cannot predict deposits from a seed number.
        </p>
        <input
          hidden
          ref={archives}
          multiple
          type="file"
          accept=".rda"
          aria-label="Select Anno archives"
          onChange={(e) => {
            void extract(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <Button
          variant="primary"
          disabled={!!busy}
          onClick={() => archives.current?.click()}
        >
          Choose game archives
        </Button>
        {error && <p role="alert">{error}</p>}
        {bundle && (
          <>
            <p role="status">{bundle.count} files ready</p>
            {bundle.blob && (
              <Button variant="outline" onClick={download}>
                Save selected files as ZIP
              </Button>
            )}
            <ul className="break-all">
              {bundle.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </>
        )}
      </Disclosure>
    </Panel>
  );
}
