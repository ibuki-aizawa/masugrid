export class SpecError extends Error {}
/** 原稿に書かれた Masugrid の版が、動いている版と合わない */
export class VersionError extends SpecError {
  readonly wanted: string;
  constructor(message: string, wanted: string) { super(message); this.wanted = wanted; }
}
