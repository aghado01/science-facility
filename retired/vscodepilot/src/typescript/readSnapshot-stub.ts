export async function readRepoSnapshot(id: string): Promise<SnapshotCodex> {
  const manifest = await readJson<Manifest>(`${id}/manifest.json`);
  const toc = await readJsonl<TocEntry>(`${id}/toc.jsonl`);
  return {
    manifest,
    toc,
    getShard: (n) =>
      readJsonl(`${id}/shards/s${n.toString().padStart(3, "0")}.jsonl`),
  };
}
