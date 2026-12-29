/**
 * The sleeve of an album that has no artwork and lives on this computer.
 *
 * A blank square reads as a broken image, so it is paper with the album's name written on it: the
 * sleeve a person makes for a tape they recorded themselves. It is only ever reached when there is
 * no cover at all, which is why the caller gates it on both halves rather than on "local": a local
 * album whose tags carry a cover shows the cover.
 *
 * It carries no lip. The lip belongs to a case, and a sleeve has none.
 */
export function AlbumJCard({ name }: { name: string }) {
  return (
    <span className="album-jcard">
      <span className="album-jcard__name" dir="auto">{name}</span>
    </span>
  );
}
