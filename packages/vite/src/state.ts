import { normalizePosixPath, toVirtualCssId } from "./options.js";

/**
 * In-memory state for active `.gcss` entries, last valid compiled CSS, and error tracking.
 */
export class GcssPluginState {
  private readonly entries = new Set<string>();
  private readonly lastValidCss = new Map<string, string>();
  private readonly activeErrors = new Map<string, string>();

  registerEntry(absGcssPath: string): void {
    this.entries.add(normalizePosixPath(absGcssPath));
  }

  getEntries(): string[] {
    return [...this.entries];
  }

  getEntryVirtualIds(): string[] {
    return [...this.entries].map(toVirtualCssId);
  }

  recordSuccess(absGcssPath: string, css: string): { recovered: boolean } {
    const key = normalizePosixPath(absGcssPath);
    const recovered = this.activeErrors.delete(key);
    this.lastValidCss.set(key, css);
    return { recovered };
  }

  recordError(absGcssPath: string, message: string): string {
    const key = normalizePosixPath(absGcssPath);
    this.activeErrors.set(key, message);
    return this.lastValidCss.get(key) ?? "";
  }

  getLastValid(absGcssPath: string): string | undefined {
    return this.lastValidCss.get(normalizePosixPath(absGcssPath));
  }

  hasErrors(): boolean {
    return this.activeErrors.size > 0;
  }

  getError(absGcssPath: string): string | undefined {
    return this.activeErrors.get(normalizePosixPath(absGcssPath));
  }

  clear(): void {
    this.entries.clear();
    this.lastValidCss.clear();
    this.activeErrors.clear();
  }
}
