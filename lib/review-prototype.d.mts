export interface ReviewPrototype {
  id: string;
  frameId: string;
  digest: string;
  label: string;
  url: string;
}
export function reviewPrototypeUrl(value: unknown): string | null;
export function reviewPrototypeEntries(value: unknown, frameIds: ReadonlySet<string>): ReviewPrototype[];
