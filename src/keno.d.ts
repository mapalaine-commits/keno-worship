export {};

declare global {
  interface Window {
    keno?: {
      openProjector(): Promise<void>;
      saveFile(name: string, data: Uint8Array): Promise<{ path: string; commit: string | null; relative?: string; error?: string } | null>;
    };
  }
}
