// Actions for the Muse File Manager.
//
// The page is a read-only browser over a single stored snapshot of
// ~/workspace — the workspace folder is the only root; ~/tools (the former
// "System" root) is not part of the file manager. `getSnapshot` reads it; `importSnapshot` stores a
// complete replacement in one go (used for the initial import of the
// previous File Manager's verified snapshot); `refreshSnapshot` starts a
// background agent task that rescans the real folders, and the task returns
// the new snapshot through `saveSnapshot`, which stores it only via
// finishBackgroundRefresh — a failed or empty scan keeps the old snapshot.
// Files whose contents the snapshot did not embed can still be previewed:
// `loadFilePreview` reads the one file from disk on demand through the
// privileged host handler in privileged.ts and returns a renderable
// preview (or an explanation of why there is none).

import {
defineAction,
finishBackgroundRefresh,
refreshStatus,
refreshStatusSchema,
startBackgroundRefresh,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { privileged } from "@space/privileged";
import * as schema from "./schema";

export interface FsNode {
  kind: "dir" | "file";
  name: string;
  size?: number | null;
  date?: string;
  desc?: string;
  type?: string;
  text?: string;
  media?: string;
  preview?: string;
  children?: FsNode[];
}

const fsNodeSchema: z.ZodType<FsNode> = z.lazy(() =>
  z.object({
    kind: z.enum(["dir", "file"]),
    name: z.string(),
    size: z.number().nullable().optional(),
    date: z.string().optional(),
    desc: z.string().optional(),
    type: z.string().optional(),
    text: z.string().optional(),
    media: z.string().optional(),
    preview: z.string().optional(),
    children: z.array(fsNodeSchema).optional(),
  }),
);

export const snapshotPayloadSchema = z.object({
  version: z.number(),
  generatedAt: z.string(),
  generatedLabel: z.string(),
  kindLabel: z.string(),
  headline: z.string(),
  roots: z.array(fsNodeSchema),
  stats: z.object({
    diskUsedLabel: z.string(),
    diskTotalLabel: z.string(),
    diskFreeLabel: z.string(),
    diskPct: z.number(),
    diskNote: z.string(),
    workspaceLabel: z.string(),
    workspaceFiles: z.string(),
    workspaceNote: z.string(),
    sfxCount: z.number(),
    sfxNote: z.string(),
    skillsCount: z.number(),
    skillsNote: z.string(),
  }),
  usage: z.array(
    z.object({
      label: z.string(),
      mb: z.number(),
      note: z.string().optional(),
    }),
  ),
  usageTotalLabel: z.string(),
  usageUpdatedLabel: z.string(),
  userFolderNote: z.string(),
  clean: z.array(
    z.object({
      title: z.string(),
      body: z.string(),
      tag: z.string(),
    }),
  ),
  cleanDateLabel: z.string(),
  toolchain: z.array(
    z.object({
      name: z.string(),
      detail: z.string(),
      status: z.string(),
    }),
  ),
  toolchainSummary: z.string(),
  footerNote: z.string(),
});

export type SnapshotPayload = z.infer<typeof snapshotPayloadSchema>;

/**
 * Result of an on-demand preview load (the `loadFilePreview` action, backed
 * by the privileged `readWorkspaceFile` host handler in privileged.ts,
 * whose response schema mirrors this one). `dataBase64` carries image,
 * audio, video, or PDF bytes; `text` carries text-file contents; the
 * non-"ok" statuses explain why nothing renderable came back.
 */
export const filePreviewResultSchema = z.object({
  status: z.enum(["ok", "too_large", "unsupported", "not_found", "error"]),
  kind: z.enum(["image", "audio", "video", "text", "pdf"]).nullable(),
  mimeType: z.string().nullable(),
  dataBase64: z.string().nullable(),
  text: z.string().nullable(),
  thumbnailed: z.boolean(),
  truncated: z.boolean(),
  message: z.string(),
});

export type FilePreviewResult = z.infer<typeof filePreviewResultSchema>;

const SNAPSHOT_REFRESH = "snapshot";

/**
 * The file manager has exactly one root: the workspace folder. Older
 * snapshots also carried a second root for ~/tools (labelled "tools &
 * system", later "System"); that root is dropped here so stored snapshots
 * show only the workspace tree without needing a rescan.
 */
function workspaceOnlyRoots(roots: FsNode[]): FsNode[] {
  const workspace = roots.filter((root) => root.name === "workspace");
  if (workspace.length > 0) return workspace;
  return roots.filter(
    (root) => root.name !== "System" && root.name !== "tools & system" && root.name !== "tools",
  );
}

async function storePayload(ctx: Ctx, payload: SnapshotPayload) {
  const db = ctx.db<typeof schema>();
  payload.roots = workspaceOnlyRoots(payload.roots);
  const serialized = JSON.stringify(payload);
  const existing = await db.select().from(schema.snapshot);
  if (existing.length === 0) {
    await db.insert(schema.snapshot).values({ id: 1, payload: serialized, updatedAt: new Date() });
  } else {
    await db
      .update(schema.snapshot)
      .set({ payload: serialized, updatedAt: new Date() });
  }
}

async function readPayload(ctx: Ctx): Promise<SnapshotPayload | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.snapshot);
  const row = rows[0];
  if (!row) return null;
  try {
    const parsed = snapshotPayloadSchema.parse(JSON.parse(row.payload));
    // Single-root rule: drop any ~/tools / "System" root an older
    // snapshot still carries, so only the workspace root is served.
    parsed.roots = workspaceOnlyRoots(parsed.roots);
    return parsed;
  } catch {
    return null;
  }
}

const SCAN_ASSIGNMENT = [
  "Refresh the Muse File Manager snapshot by scanning the real filesystem, then save the result by calling the saveSnapshot action of this Space with the complete payload. Do not merely describe the scan — the save action call is the deliverable.",
  "",
  "Scan root: ~/workspace only. Do NOT scan or include ~/tools (no 'System' or 'tools & system' root) — the workspace folder is the file manager's only root. Walk the workspace tree but do NOT list the contents of any node_modules folder (record the folder itself with its total size). Skip .git internals similarly (record the folder, not its contents).",
  "",
  "Build the payload in exactly this shape (all display text in English):",
  "- version: 1",
  "- generatedAt: the scan time as an ISO 8601 string with the Asia/Jakarta offset (+07:00). generatedLabel: e.g. 'December 11, 2026 · 07:05 WIB'. kindLabel: 'Automatic snapshot' for the 07:00/19:00 runs, 'Manual snapshot' otherwise.",
  "- headline: one or two sentences on what changed most since the previous snapshot (new/deleted/large folders), in English.",
  "- roots: an array with exactly one directory node, for workspace (rooted at ~/workspace, name 'workspace'). Never add a second root for ~/tools or any other folder. Node shape: directories are { kind: 'dir', name, size (bytes, total incl. children), desc, children: [...] }; files are { kind: 'file', name, type, size (bytes, or null when unknown), date ('Dec 10, 2026 · 17:40' style, from mtime in Asia/Jakarta), desc }. type is one of: video, audio, image, doc, code, other (by extension: mp4/mov/etc=video, mp3/wav/etc=audio, jpg/png/etc=image, md/txt/pdf/doc=doc, json/ts/tsx/js/css/html/etc=code, else other). desc is a short English description of what the file or folder is, based on its name, location, and (for small text files) its content. Keep the tree curated like the previous snapshot: every top-level folder appears; deep trees are summarized at a sensible depth instead of listing thousands of files; big generated folders (e.g. sound effect collections) are summarized by counts in desc.",
  "- For small text-bearing files (Markdown, text, JSON, code; at most ~60 KB each), embed the file's full text in the node's 'text' field. This is a hard requirement for the files a reader opens: ALL files under user/ (including user/files/long_02-08nov.md, ~40 KB — its full text must be embedded so it can be read in the preview dialog), PANDUAN-*.md, README.md files, DATA-PLAN.md files, and small .txt/.srt/.json/.md files anywhere. When in doubt, embed it; only skip files over ~60 KB or binary files. Never truncate a file silently: if it is too large, leave 'text' out.",
  "- For exactly three small synthesized sounds in sound-effects/ — ding-benar.wav, fanfare-sukses.wav, pop.wav — set the node's 'media' field to its file name (for example \"media\": \"ding-benar.wav\"); these sounds are embedded in the page and playable in the preview dialog. No other node gets a 'media' field.",
  "- Embedded previews for images and media in the folders the user actually opens — imagine_media/ and user/ first, then anywhere else in the workspace: set the node's 'preview' field to a data URL. Images (jpg/jpeg/png/webp/gif/avif/svg) up to 400 KB are embedded as-is (\"data:<mime>;base64,...\" of the original bytes). Images over 400 KB and up to 10 MB are embedded as a downscaled JPEG thumbnail instead (ffmpeg -vf scale to at most 1280 px on the long edge, -q:v 5), so a single preview stays under ~500 KB. For video files up to 100 MB in those same folders, embed a JPEG poster frame the same way (ffmpeg, about 1 s in, same scale) in 'preview'. For audio files up to 400 KB outside sound-effects/, embed the file as a data URL in 'preview'. Embed at most 60 previews per snapshot, user-facing folders first. 'preview' is only for image, video, and audio nodes that have neither 'text' nor 'media' — it never replaces those fields.",
  "- stats: disk usage of the whole disk (df), workspace totals (file & folder counts excluding node_modules), sound-effects count, custom-skills count, with the same label fields as the previous payload (diskUsedLabel, diskTotalLabel, diskFreeLabel, diskPct, diskNote, workspaceLabel, workspaceFiles, workspaceNote, sfxCount, sfxNote, skillsCount, skillsNote).",
  "- usage: the largest workspace folders with sizes in MB, largest first, plus a final 'Everything else' entry; usageTotalLabel, usageUpdatedLabel ('Updated HH:MM WIB'), userFolderNote (size and file count of the user/ folder).",
  "- clean: cleanliness notes in the previous snapshot's style — new large items, removable candidates, and overall health — each { title, body, tag } with tag one of 'New', 'Check first', 'Clean'. cleanDateLabel like 'Dec 11, 2026'.",
  "- toolchain: verify each tool's real version by running it (node --version, npm --version, ffmpeg -version, yt-dlp --version, whisper/model presence, python version, Chrome Headless Shell, font count) and list { name, detail, status } rows with status 'Active', 'Ready', 'Healthy', or 'Removed' as appropriate; toolchainSummary one line.",
  "- footerNote: one or two sentences stating when the scan ran and that large files are metadata only.",
  "",
  "Measure everything from the live disk — never copy figures from the previous snapshot. Dates and sizes must come from the scan itself.",
].join("\n");

export const Actions = {
  getSnapshot: defineAction({
    description:
      "Returns the stored file-manager snapshot (workspace folder tree, storage stats, cleanliness notes, toolchain status) and the refresh status.",
    request: z.object({}),
    response: z.object({
      payload: snapshotPayloadSchema.nullable(),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      return {
        payload: await readPayload(ctx),
        status: await refreshStatus(ctx, SNAPSHOT_REFRESH),
      };
    },
  }),

  importSnapshot: defineAction({
    description:
      "Stores a complete snapshot payload as the file manager's current snapshot, replacing any previous one. Accepts the payload object directly, or as base64-encoded JSON in payloadBase64.",
    request: z.union([
      z.object({ payload: snapshotPayloadSchema }),
      z.object({ payloadBase64: z.string().min(1) }),
    ]),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const payload =
        "payload" in args
          ? args.payload
          : snapshotPayloadSchema.parse(JSON.parse(Buffer.from(args.payloadBase64, "base64").toString("utf8")));
      await storePayload(ctx, payload);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  refreshSnapshot: defineAction({
    description:
      "Starts a background rescan of ~/workspace (the file manager's only root); the new snapshot replaces the stored one when the scan finishes, and a failed scan keeps the previous snapshot.",
    request: z.object({}),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx) {
      const status = await startBackgroundRefresh(ctx, SNAPSHOT_REFRESH, {
        message: SCAN_ASSIGNMENT,
        expectsAction: "saveSnapshot",
        label: "file snapshot",
        timeoutMs: 300_000,
      });
      return { status };
    },
  }),

  saveSnapshot: defineAction({
    description:
      "Saves a completed filesystem rescan as the current snapshot; called by the refresh task, and an empty or failed scan keeps the previous snapshot.",
    request: z.object({ payload: snapshotPayloadSchema }),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx, args) {
      const status = await finishBackgroundRefresh(ctx, SNAPSHOT_REFRESH, {
        data: args.payload,
        label: "file snapshot",
        save: (data) => storePayload(ctx, data),
      });
      ctx.invalidateQueries();
      return { status };
    },
  }),

  loadFilePreview: defineAction({
    description:
      "Loads one workspace file from disk on demand and returns a renderable preview: image, audio, video, or PDF bytes as base64, or the file's text. Oversized images return a downscaled JPEG thumbnail and oversized videos a poster frame; files over the per-type limits or of unrenderable types return an explanatory status instead.",
    request: z.object({
      path: z
        .string()
        .min(1)
        .max(600)
        .refine(
          (p) =>
            !p.startsWith("/") &&
            !p.startsWith("~") &&
            p.split("/").every((s) => s !== ".." && s !== "." && s.length > 0),
          { message: "Path must be a file path inside the workspace folder." },
        ),
    }),
    response: filePreviewResultSchema,
    privileged: [privileged.readWorkspaceFile],
    async handler(ctx, args): Promise<FilePreviewResult> {
      return await ctx.executePrivileged(privileged.readWorkspaceFile, {
        path: args.path,
      });
    },
  }),
} satisfies ActionsModule;
