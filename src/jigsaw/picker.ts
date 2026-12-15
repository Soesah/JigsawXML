export type JigsawPickerKind = 'link' | 'image';
export interface JigsawPickerItem { url: string; label: string }
export interface JigsawPickerOpenDetail {
  kind: JigsawPickerKind;
  currentUrl: string;
  respondWith(value: JigsawPickerItem | null | PromiseLike<JigsawPickerItem | null>): void;
}
export interface JigsawPickerSearchDetail {
  kind: JigsawPickerKind;
  query: string;
  respondWith(value: JigsawPickerItem[] | PromiseLike<JigsawPickerItem[]>): void;
}
