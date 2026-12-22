// Privileged host handlers for the Muse File Manager.
//
// The portable actions bundle cannot touch the local filesystem, so the
// one operation that needs it — reading a single workspace file from disk
// to build an on-demand preview — lives here. The handler only ever reads
// inside ~/workspace (the resolved real path is re-checked, so symlinks
// cannot escape it), returns at most a few MB (oversized images come back
// as a downscaled JPEG thumbnail and oversized videos as a poster frame,
// both made with ffmpeg), and never writes anything.

import { execFile } from "node:child_process";
import { open, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import {
  definePrivilegedContracts,
  definePrivilegedHandlers,
  z,
} from "@hatch/space-sdk";

// NOTE: the contract specs below are copied verbatim into the generated
// `@space/privileged` module, so the schemas must be written inline here —
// referencing a schema declared elsewhere in this file would not resolve
// in the generated copy.
export const privileged = definePrivilegedContracts({
  readWorkspaceFile: {
    request: z.object({ path: z.string().min(1).max(600) }),
    response: z.object({
      status: z.enum(["ok", "too_large", "unsupported", "not_found", "error"]),
      kind: z.enum(["image", "audio", "video", "text", "pdf"]).nullable(),
      mimeType: z.string().nullable(),
      dataBase64: z.string().nullable(),
      text: z.string().nullable(),
      thumbnailed: z.boolean(),
      truncated: z.boolean(),
      message: z.string(),
    }),
    capabilities: ["workspace.read"],
    timeoutMs: 60_000,
  },
});

type PreviewResult = z.infer<(typeof privileged)["readWorkspaceFile"]["response"]>;

function result(
  partial: Partial<PreviewResult> & Pick<PreviewResult, "status" | "message">,
): PreviewResult {
  return {
    kind: null,
    mimeType: null,
    dataBase64: null,
    text: null,
    thumbnailed: false,
    truncated: false,
    ...partial,
  };
}

const TEXT_MAX_BYTES = 512 * 1024;
const IMAGE_ORIGINAL_MAX = 2_500_000;
const AUDIO_MAX = 4_000_000;
const VIDEO_MAX = 6_000_000;
const PDF_MAX = 5_000_000;

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
};

const AUDIO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
  m4a: "audio/mp4",
  aac: "audio/aac",
  opus: "audio/ogg",
};

const VIDEO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  m4v: "video/mp4",
};

const TEXT_EXTS = new Set([
  "md", "mdx", "txt", "log", "srt", "json", "jsonc", "ts", "tsx", "js",
  "jsx", "mjs", "cjs", "css", "scss", "less", "html", "htm", "xml", "yaml",
  "yml", "toml", "ini", "env", "sh", "bash", "zsh", "py", "sql", "csv",
  "diff",
]);

function fmtBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function runFfmpeg(bin: string, args: string[]): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      bin,
      args,
      { maxBuffer: 32 * 1024 * 1024, encoding: "buffer" },
      (err, stdout) => {
        if (err) reject(err);
        else resolvePromise(stdout as unknown as Buffer);
      },
    );
  });
}

/**
 * One JPEG frame of the file at at most 1280 px on the long edge — a
 * thumbnail for a still image, or a poster frame for a video when
 * `seekSeconds` is set. Uses the system ffmpeg, falling back to the
 * persistent toolchain build in ~/tools.
 */
async function ffmpegJpegFrame(filePath: string, seekSeconds: number | null): Promise<Buffer> {
  const args = ["-v", "error"];
  if (seekSeconds !== null) args.push("-ss", String(seekSeconds));
  args.push(
    "-i", filePath,
    "-frames:v", "1",
    "-vf", "scale='min(1280,iw)':'-2'",
    "-f", "image2pipe",
    "-vcodec", "mjpeg",
    "-q:v", "5",
    "pipe:1",
  );
  const candidates = ["ffmpeg", join(homedir(), "tools", "ffmpeg", "bin", "ffmpeg")];
  let lastError: unknown = null;
  for (const bin of candidates) {
    try {
      const buf = await runFfmpeg(bin, args);
      if (buf.length > 0) return buf;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("ffmpeg produced no output");
}

async function readWorkspaceFile(args: { path: string }): Promise<PreviewResult> {
  const root = join(homedir(), "workspace");
  const rel = args.path;
  if (
    !rel ||
    rel.startsWith("/") ||
    rel.split("/").some((s) => s === ".." || s === "." || s === "")
  ) {
    return result({ status: "error", message: "That path is not inside the workspace folder." });
  }

  let abs: string;
  try {
    abs = await realpath(resolve(root, rel));
  } catch {
    return result({
      status: "not_found",
      message:
        "This file is no longer on disk — it may have been moved or deleted since the last snapshot. Refresh the snapshot to update the list.",
    });
  }
  if (abs !== root && !abs.startsWith(root + sep)) {
    return result({ status: "error", message: "That path is not inside the workspace folder." });
  }

  let size: number;
  try {
    const info = await stat(abs);
    if (!info.isFile()) {
      return result({ status: "unsupported", message: "That is a folder, not a file." });
    }
    size = info.size;
  } catch {
    return result({
      status: "not_found",
      message:
        "This file is no longer on disk — it may have been moved or deleted since the last snapshot. Refresh the snapshot to update the list.",
    });
  }

  const dot = abs.lastIndexOf(".");
  const ext = dot > 0 ? abs.slice(dot + 1).toLowerCase() : "";

  // ---- Images -------------------------------------------------------------
  const imageMime = IMAGE_MIME[ext];
  if (imageMime) {
    if (size <= IMAGE_ORIGINAL_MAX) {
      const buf = await readFile(abs);
      return result({
        status: "ok",
        kind: "image",
        mimeType: imageMime,
        dataBase64: buf.toString("base64"),
        message: "",
      });
    }
    if (ext === "svg") {
      return result({
        status: "too_large",
        message: `This SVG is ${fmtBytes(size)}, over the on-demand limit for images, and vector files cannot be thumbnailed. Ask Muse in chat if you need it opened.`,
      });
    }
    try {
      const thumb = await ffmpegJpegFrame(abs, null);
      return result({
        status: "ok",
        kind: "image",
        mimeType: "image/jpeg",
        dataBase64: thumb.toString("base64"),
        thumbnailed: true,
        message:
          ext === "gif"
            ? `Showing a still frame as a downscaled copy — the original animated GIF is ${fmtBytes(size)}.`
            : `Showing a downscaled copy — the original image is ${fmtBytes(size)}.`,
      });
    } catch {
      return result({
        status: "error",
        message: "A thumbnail for this image could not be generated on the server.",
      });
    }
  }

  // ---- Audio ---------------------------------------------------------------
  const audioMime = AUDIO_MIME[ext];
  if (audioMime) {
    if (size > AUDIO_MAX) {
      return result({
        status: "too_large",
        message: `This audio file is ${fmtBytes(size)}. On-demand previews are limited to about 4 MB for audio, so it cannot be played here — ask Muse in chat to send or trim it.`,
      });
    }
    const buf = await readFile(abs);
    return result({
      status: "ok",
      kind: "audio",
      mimeType: audioMime,
      dataBase64: buf.toString("base64"),
      message: "",
    });
  }

  // ---- Video ---------------------------------------------------------------
  const videoMime = VIDEO_MIME[ext];
  if (videoMime) {
    if (size <= VIDEO_MAX) {
      const buf = await readFile(abs);
      return result({
        status: "ok",
        kind: "video",
        mimeType: videoMime,
        dataBase64: buf.toString("base64"),
        message: "",
      });
    }
    try {
      const poster = await ffmpegJpegFrame(abs, 1);
      return result({
        status: "ok",
        kind: "image",
        mimeType: "image/jpeg",
        dataBase64: poster.toString("base64"),
        thumbnailed: true,
        message: `The video is ${fmtBytes(size)} — too large to play here — so this is a poster frame from about a second in.`,
      });
    } catch {
      return result({
        status: "too_large",
        message: `This video is ${fmtBytes(size)}, over the on-demand limit of about 6 MB, and a poster frame could not be generated. Ask Muse in chat if you need it opened or sent.`,
      });
    }
  }

  // ---- PDF -----------------------------------------------------------------
  if (ext === "pdf") {
    if (size > PDF_MAX) {
      return result({
        status: "too_large",
        message: `This PDF is ${fmtBytes(size)}. On-demand previews are limited to about 5 MB for PDFs — ask Muse in chat if you need it opened.`,
      });
    }
    const buf = await readFile(abs);
    return result({
      status: "ok",
      kind: "pdf",
      mimeType: "application/pdf",
      dataBase64: buf.toString("base64"),
      message: "",
    });
  }

  // ---- Text / code / documents --------------------------------------------
  if (TEXT_EXTS.has(ext) || ext === "") {
    const truncated = size > TEXT_MAX_BYTES;
    let buf: Buffer;
    if (truncated) {
      const handle = await open(abs, "r");
      try {
        const chunk = Buffer.alloc(TEXT_MAX_BYTES);
        const { bytesRead } = await handle.read(chunk, 0, TEXT_MAX_BYTES, 0);
        buf = chunk.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    } else {
      buf = await readFile(abs);
    }
    // A NUL byte in the first chunk means this is really a binary file
    // wearing a text-like (or missing) extension.
    if (buf.subarray(0, 8192).includes(0)) {
      return result({
        status: "unsupported",
        message: "This file's contents are binary, so there is no text to render as a preview.",
      });
    }
    return result({
      status: "ok",
      kind: "text",
      text: buf.toString("utf8"),
      truncated,
      message: truncated ? "Showing the first 512 KB of this file." : "",
    });
  }

  return result({
    status: "unsupported",
    message: `Files of this type (.${ext}) cannot be rendered as a preview. The snapshot keeps its name, size, and date.`,
  });
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  readWorkspaceFile: (args) => readWorkspaceFile(args),
});
