export {};

declare global {
  interface Window {
    keno?: {
      openProjector(): Promise<void>;
      saveFile(name: string, data: Uint8Array): Promise<{ path: string } | null>;
      commitLocal?(name: string, data: Uint8Array): Promise<{ commit: string; relative: string } | null>;
    };
  }
}
