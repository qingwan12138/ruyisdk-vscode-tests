export interface SelectionSample {
  element: string;
  text: string;
  document: string;
  fonts: string;
  box: string;
  hit: boolean;
  body: number;
  ms: number;
}
export function stableText(rows: SelectionSample[]) {
  const s = rows[0];
  return (
    rows.length >= 3 &&
    rows.at(-1)!.ms - s.ms >= 650 &&
    rows.every(
      (r) =>
        r.document === "complete" &&
        r.fonts === "loaded" &&
        r.hit &&
        r.text.trim().length > 0 &&
        r.element === s.element &&
        r.box === s.box &&
        r.text === s.text &&
        r.body === s.body,
    )
  );
}
export function onSelection(
  event: { trusted: boolean; selection: string; inside: boolean } | null,
  text: string,
) {
  return !!(text && event?.trusted && event.inside && event.selection === text);
}
