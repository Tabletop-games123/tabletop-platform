declare module 'az' {
  export interface AzTag {
    POS?: string;
    [key: string]: unknown;
  }

  export interface AzParse {
    word: string;
    parser: string;
    score: number;
    tag: AzTag;
    normalize(keepPOS?: boolean): AzParse;
  }

  export interface AzMorphFn {
    (word: string, config?: Record<string, unknown>): AzParse[];
    init: (
      pathOrCallback: string | ((err: Error | null) => void),
      callback?: (err: Error | null) => void,
    ) => void;
  }

  export interface AzLibrary {
    Morph: AzMorphFn;
  }

  const Az: AzLibrary;
  export default Az;
}
