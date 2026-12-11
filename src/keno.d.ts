export {};

declare global {
  interface Window {
    keno?: {
      openProjector(): Promise<void>;
      saveFile(name: string, data: Uint8Array): Promise<string | null>;
    };
  }
}
