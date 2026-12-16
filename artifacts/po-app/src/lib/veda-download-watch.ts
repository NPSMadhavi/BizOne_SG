/**
 * Did pressing Export really start a download? A person sees the browser's download bar; the
 * assistant watches the same thing the page uses to start one: a link with a `download` name
 * clicked (SheetJS XLSX.writeFile, jsPDF .save, FileSaver), a file object URL, or a new window
 * (some PDFs open in a tab). It used to report "Pressed Export" as done when only the menu opened
 * and nothing downloaded, so it told the user to check the download bar three times.
 */

export type DownloadSeen = { files: string[]; opened: string[]; blobs: number; fileWindows: number };

type Env = {
  anchorProto: { click: (this: any) => void; dispatchEvent: (this: any, ev: Event) => boolean };
  url: { createObjectURL: (obj: any) => string };
  win: { open: (...args: any[]) => any };
  /** HTMLInputElement.prototype: a file input clicked is the computer's file window (Import). */
  inputProto?: { click: (this: any) => void };
};

function defaultEnv(): Env | null {
  if (typeof window === "undefined" || typeof HTMLAnchorElement === "undefined") return null;
  return { anchorProto: HTMLAnchorElement.prototype as any, url: URL as any, win: window as any, inputProto: HTMLInputElement.prototype as any };
}

function fileNameOf(a: any): string {
  const name = String(a?.getAttribute?.("download") ?? a?.download ?? "").trim();
  if (name) return name;
  const href = String(a?.href || "");
  return /^blob:|^data:/i.test(href) ? "file" : "";
}

/**
 * Start watching; call the returned stop() to restore everything and get what was seen.
 * Nothing the page does is blocked: each call goes through as before.
 */
export type DownloadWatch = (() => DownloadSeen) & { /** What was seen so far, still watching. */ peek: () => DownloadSeen };

export function watchDownloads(env: Env | null = defaultEnv()): DownloadWatch {
  const seen: DownloadSeen = { files: [], opened: [], blobs: 0, fileWindows: 0 };
  if (!env) return Object.assign(() => seen, { peek: () => seen });
  const { anchorProto, url, win } = env;
  const origClick = anchorProto.click;
  const origDispatch = anchorProto.dispatchEvent;
  const origCreate = url.createObjectURL;
  const origOpen = win.open;
  const inputProto = env.inputProto;
  const origInputClick = inputProto?.click;
  const noteAnchor = (a: any) => {
    const f = fileNameOf(a);
    if (f && !seen.files.includes(f)) seen.files.push(f);
  };
  anchorProto.click = function (this: any) {
    noteAnchor(this);
    return origClick.call(this);
  };
  anchorProto.dispatchEvent = function (this: any, ev: Event) {
    if (ev && ev.type === "click") noteAnchor(this);
    return origDispatch.call(this, ev);
  };
  url.createObjectURL = function (obj: any) {
    seen.blobs++;
    return origCreate.call(url, obj);
  };
  win.open = function (...args: any[]) {
    seen.opened.push(String(args[0] ?? ""));
    return origOpen.apply(win, args);
  };
  if (inputProto && origInputClick) {
    inputProto.click = function (this: any) {
      if (String(this?.type || "").toLowerCase() === "file") seen.fileWindows++;
      return origInputClick.call(this);
    };
  }
  let stopped = false;
  return Object.assign(() => {
    if (!stopped) {
      stopped = true;
      anchorProto.click = origClick;
      anchorProto.dispatchEvent = origDispatch;
      url.createObjectURL = origCreate;
      win.open = origOpen;
      if (inputProto && origInputClick) inputProto.click = origInputClick;
    }
    return seen;
  }, { peek: () => seen });
}

/** A file was handed to the browser to save (or a window opened for it). */
export function downloadStarted(s: DownloadSeen): boolean {
  return s.files.length > 0 || s.opened.length > 0;
}
