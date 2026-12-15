export type JigsawPickerKind = 'link' | 'image';
export interface JigsawPickerItem { url: string; label: string }
export type JigsawPickerCapabilities = Partial<Record<JigsawPickerKind, boolean>>;
export interface JigsawPickerSearchDetail {
  kind: JigsawPickerKind;
  query: string;
  respondWith(value: JigsawPickerItem[] | PromiseLike<JigsawPickerItem[]>): void;
}
