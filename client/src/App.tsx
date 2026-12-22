import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Archive,
Braces,
ChevronLeft,
ChevronRight,
ClipboardCopy,
Copy,
Database,
Eye,
File,
FileCode2,
FileJson2,
FileText,
Film,
Folder,
HardDrive,
Home,
Image as ImageIcon,
Loader2,
Music,
Palette,
PanelLeftClose,
PanelLeftOpen,
RefreshCw,
Search,
Terminal,
Wrench,
X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { RefreshStatusLine } from "@hatch/space-sdk/client";
import { PdfViewer } from "@hatch/space-sdk/pdf";
import type { FsNode, SnapshotPayload } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { MEDIA } from "./media";
import { Markdown } from "./Markdown";
import { CodeBlock } from "@/components/agents/code-block";
import {
Breadcrumb,
BreadcrumbItem,
BreadcrumbLink,
BreadcrumbList,
BreadcrumbPage,
BreadcrumbSeparator,
} from "@/components/motion/breadcrumb";
import { FileTree, FileTreeFile, FileTreeFolder } from "@/components/motion/file-tree";
import { Loader } from "@/components/motion/loader";
import {
MorphSelect,
MorphSelectContent,
MorphSelectItem,
MorphSelectTrigger,
MorphSelectValue,
} from "@/components/motion/select-morph";
import { Table, type TableColumn } from "@/components/motion/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { AnimatedToastStack, useAnimatedToastStack } from "@/components/motion/animated-toast-stack";

type Located = { node: FsNode; path: number[]; crumbs: string[] };
type MobileTab = "folders" | "files";

const TYPE_META: Record<string, { label: string; Icon: ComponentType<{ size?: number | string; className?: string }> }> = {
  video: { label: "Video", Icon: Film },
  audio: { label: "Audio", Icon: Music },
  image: { label: "Images", Icon: ImageIcon },
  doc: { label: "Documents", Icon: FileText },
  code: { label: "Code", Icon: FileCode2 },
  other: { label: "Other", Icon: File },
};

const TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "video", label: "Video" },
  { value: "audio", label: "Audio" },
  { value: "image", label: "Images" },
  { value: "doc", label: "Documents" },
  { value: "code", label: "Code" },
  { value: "other", label: "Other" },
];

function fmtSize(size: number | null | undefined): string {
  if (size === null || size === undefined) return "—";
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = size / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${units[u]}`;
}

type IconSpec = { Icon: ComponentType<{ size?: number | string; className?: string }>; tone: string };

/**
 * Per-extension icon + colour, following the beui FileTree example: code
 * files sky, JSON amber, stylesheets pink, Markdown grey, and a distinct
 * colour per media/document family, so a folder's contents can be scanned
 * by colour before reading a single name. The tone is a fixed colour on
 * the icon itself — it does not follow the row hover, by design.
 */
function fileIcon(node: FsNode): IconSpec {
  if (node.kind === "dir") return { Icon: Folder, tone: "text-amber-400" };
  const dot = node.name.lastIndexOf(".");
  const ext = dot > 0 ? node.name.slice(dot + 1).toLowerCase() : "";
  switch (ext) {
    case "tsx":
    case "jsx":
      return { Icon: Braces, tone: "text-sky-400" };
    case "ts":
    case "js":
    case "mjs":
    case "cjs":
      return { Icon: FileCode2, tone: "text-sky-400" };
    case "json":
      return { Icon: FileJson2, tone: "text-amber-500" };
    case "css":
    case "scss":
    case "less":
      return { Icon: Palette, tone: "text-pink-500" };
    case "md":
    case "mdx":
    case "txt":
    case "log":
    case "srt":
      return { Icon: FileText, tone: "text-zinc-400" };
    case "html":
    case "htm":
    case "xml":
      return { Icon: FileCode2, tone: "text-orange-400" };
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
    case "svg":
    case "ico":
    case "avif":
      return { Icon: ImageIcon, tone: "text-emerald-400" };
    case "mp4":
    case "mov":
    case "mkv":
    case "webm":
    case "avi":
      return { Icon: Film, tone: "text-violet-400" };
    case "mp3":
    case "wav":
    case "ogg":
    case "flac":
    case "m4a":
      return { Icon: Music, tone: "text-rose-400" };
    case "pdf":
      return { Icon: FileText, tone: "text-red-400" };
    case "doc":
    case "docx":
    case "odt":
      return { Icon: FileText, tone: "text-blue-400" };
    case "xls":
    case "xlsx":
    case "csv":
      return { Icon: FileText, tone: "text-green-400" };
    case "zip":
    case "tar":
    case "gz":
    case "rar":
    case "7z":
      return { Icon: Archive, tone: "text-yellow-500" };
    case "py":
      return { Icon: FileCode2, tone: "text-blue-400" };
    case "sh":
    case "bash":
    case "zsh":
      return { Icon: Terminal, tone: "text-green-400" };
    case "yaml":
    case "yml":
    case "toml":
    case "ini":
      return { Icon: Braces, tone: "text-teal-400" };
    case "sql":
    case "db":
    case "sqlite":
      return { Icon: Database, tone: "text-cyan-400" };
    default:
      break;
  }
  switch (node.type) {
    case "video":
      return { Icon: Film, tone: "text-violet-400" };
    case "audio":
      return { Icon: Music, tone: "text-rose-400" };
    case "image":
      return { Icon: ImageIcon, tone: "text-emerald-400" };
    case "code":
      return { Icon: FileCode2, tone: "text-sky-400" };
    case "doc":
      return { Icon: FileText, tone: "text-zinc-400" };
    default:
      return { Icon: File, tone: "text-zinc-400" };
  }
}

/** "2 hours ago"-style age for the snapshot freshness line. */
function relativeAge(fromMs: number, nowMs: number): string {
  const age = Math.max(0, nowMs - fromMs);
  if (age < 5 * 60_000) return "just now";
  if (age < 3_600_000) {
    const m = Math.floor(age / 60_000);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (age < 86_400_000) {
    const h = Math.floor(age / 3_600_000);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  const d = Math.floor(age / 86_400_000);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** Short pill label for the table's Type column, Drive-style (Folder, MD, JSON…). */
function typeBadge(node: FsNode): string {
  if (node.kind === "dir") return "Folder";
  const dot = node.name.lastIndexOf(".");
  if (dot > 0) {
    const ext = node.name.slice(dot + 1);
    if (ext.length >= 1 && ext.length <= 5) return ext.toUpperCase();
  }
  return TYPE_META[node.type ?? "other"]?.label ?? "File";
}

function itemCount(node: FsNode): number {
  return (node.children ?? []).length;
}

/**
 * Count label for a folder. Summarized folders don't list their children, so
 * a children count would read as "0 items" for folders that hold many files;
 * the snapshot's own description carries the real file count for those
 * ("51 files, 1.1 MB", "741 files in total"), so prefer it when present.
 */
function folderCountLabel(node: FsNode): string {
  const desc = node.desc ?? "";
  const m = desc.match(/([\d,]+)\s+files?\b/);
  if (m) return `${m[1]} files`;
  const n = itemCount(node);
  if (n > 0) return `${n} item${n === 1 ? "" : "s"}`;
  if (/summarized|not listed/i.test(desc)) return "Contents summarized";
  return "0 items";
}

function isMarkdown(node: FsNode): boolean {
  return /\.md$/i.test(node.name);
}

function codeLanguage(name: string): "bash" | "diff" | "json" | "text" | "tsx" | "typescript" {
  if (/\.json$/i.test(name)) return "json";
  if (/\.tsx$/i.test(name)) return "tsx";
  if (/\.ts$/i.test(name)) return "typescript";
  if (/\.(sh|bash)$/i.test(name)) return "bash";
  if (/\.diff$/i.test(name)) return "diff";
  return "text";
}

/** True below the md breakpoint, where the table drops its Modified column
 * so Name / Type / Size fit without the table scrolling sideways. */
function useCompactTable(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    setCompact(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setCompact(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return compact;
}

function dateValue(node: FsNode): number {
  if (!node.date) return 0;
  const t = Date.parse(node.date.replace("·", " "));
  return Number.isNaN(t) ? 0 : t;
}

function locateAt(roots: FsNode[], path: number[]): FsNode | null {
  let node: FsNode | undefined = roots[path[0] ?? 0];
  for (let i = 1; i < path.length; i++) {
    node = node?.children?.[path[i] ?? 0];
    if (!node) return null;
  }
  return node ?? null;
}

function walkFiles(roots: FsNode[]): Located[] {
  const out: Located[] = [];
  const rec = (node: FsNode, path: number[], crumbs: string[]) => {
    if (node.kind === "file") {
      out.push({ node, path, crumbs });
      return;
    }
    (node.children ?? []).forEach((child, i) => rec(child, [...path, i], [...crumbs, child.name]));
  };
  roots.forEach((root, i) => rec(root, [i], [root.name]));
  return out;
}

function fullPath(loc: Located): string {
  // The workspace folder is the only root, so every path starts there.
  const base = "~/workspace";
  const rest = loc.crumbs.slice(1);
  return rest.length ? `${base}/${rest.join("/")}` : base;
}

function nextSnapshotLabel(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  if (hour < 7) return "today, 07:00 WIB";
  if (hour < 19) return "today, 19:00 WIB";
  return "tomorrow, 07:00 WIB";
}

const MONTH_ABBR: Record<string, string> = {
  January: "Jan",
  February: "Feb",
  March: "Mar",
  April: "Apr",
  May: "May",
  June: "Jun",
  July: "Jul",
  August: "Aug",
  September: "Sep",
  October: "Oct",
  November: "Nov",
  December: "Dec",
  Januari: "Jan",
  Februari: "Feb",
  Maret: "Mar",
  Mei: "May",
  Juni: "Jun",
  Juli: "Jul",
  Agustus: "Aug",
  Oktober: "Oct",
  Desember: "Dec",
};

/** "December 10, 2026 · 19:00 WIB" -> "Dec 10, 2026 · 19:00 WIB", so the
 * sidebar footer's snapshot line fits on a single line. */
function shortMonthLabel(label: string): string {
  return label.replace(
    /January|February|March|April|May|June|July|August|September|October|November|December|Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember/g,
    (m) => MONTH_ABBR[m] ?? m,
  );
}

const REQUEST_TEXT =
  "Please run a manual Muse File Manager snapshot now: rescan ~/workspace, then rebuild the page with the latest data.";

export function App() {
  const queryClient = useQueryClient();
  const snapshot = useQuery({ queryKey: ["snapshot"], queryFn: () => api.getSnapshot({}) });
  const refresh = useMutation({
    mutationFn: async () => await api.refreshSnapshot({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["snapshot"] }),
    onError: () => {},
  });
  const toastStack = useAnimatedToastStack({ limit: 3 });

  const copyText = useCallback(
    (text: string, title = "Copied to clipboard") => {
      void navigator.clipboard
        .writeText(text)
        .then(() => toastStack.showToast({ title, status: "success" }))
        .catch(() =>
          toastStack.showToast({
            title: "Copy failed",
            description: "Your browser blocked clipboard access.",
            status: "error",
          }),
        );
    },
    [toastStack],
  );

  const payload = snapshot.data?.payload ?? null;

  return (
    <div className="min-h-dvh">
      {snapshot.isPending ? (
        <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4">
          <Loader variant="dots" size={36} label="Loading snapshot" />
          <p className="text-sm text-(--dim)">Loading snapshot…</p>
        </div>
      ) : snapshot.error ? (
        <div className="mx-auto mt-16 max-w-md rounded-xl border border-(--border) bg-(--surface) p-6 text-center">
          <p className="font-semibold">The snapshot could not be loaded.</p>
          <p className="mt-1 text-sm text-(--dim)">Check your connection and try again.</p>
          <button
            type="button"
            onClick={() => void snapshot.refetch()}
            className="mt-4 rounded-lg bg-(--accent) px-4 font-semibold text-(--on-accent)"
          >
            Retry
          </button>
        </div>
      ) : !payload ? (
        <div className="mx-auto mt-16 max-w-md rounded-xl border border-(--border) bg-(--surface) p-6 text-center">
          <HardDrive className="mx-auto text-(--dim)" size={32} aria-hidden />
          <p className="mt-3 font-semibold">No snapshot yet</p>
          <p className="mt-1 text-sm text-(--dim)">
            Run a scan of ~/workspace to fill this page.
          </p>
          <button
            type="button"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-(--accent) px-4 font-semibold text-(--on-accent) disabled:opacity-60"
          >
            <RefreshCw size={16} aria-hidden /> Refresh snapshot
          </button>
          <RefreshStatusLine status={snapshot.data?.status} mutation={refresh} className="mt-3 text-sm text-(--dim)" />
        </div>
      ) : (
        <FileManager
          payload={payload}
          refresh={{ isPending: refresh.isPending, error: refresh.error, mutate: () => refresh.mutate() }}
          copyText={copyText}
        />
      )}
      <AnimatedToastStack
        toasts={toastStack.toasts}
        onDismiss={toastStack.dismissToast}
        onPause={toastStack.pause}
        onResume={toastStack.resume}
        position="bottom-center"
        fixed
      />
    </div>
  );
}

type RefreshMutation = {
  isPending: boolean;
  error: unknown;
  mutate: () => void;
};

function FileManager({
  payload,
  refresh,
  copyText,
}: {
  payload: SnapshotPayload;
  refresh: RefreshMutation;
  copyText: (text: string, title?: string) => void;
}) {
  // Single root: the workspace folder only. The server already strips the
  // old ~/tools ("System") root, but filter here too so a stale payload can
  // never surface it in the tree, search, or paths.
  const roots = useMemo(() => {
    const workspace = payload.roots.filter((root) => root.name === "workspace");
    if (workspace.length > 0) return workspace;
    return payload.roots.filter(
      (root) => root.name !== "System" && root.name !== "tools & system" && root.name !== "tools",
    );
  }, [payload.roots]);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [folderPath, setFolderPath] = useState<number[]>([0]);
  // The workspace root itself is not shown in the sidebar — its contents
  // are listed directly at the top level — so nothing starts expanded.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Located | null>(null);
  const [showToolchain, setShowToolchain] = useState(false);
  const compactTable = useCompactTable();
  const [mobileTab, setMobileTab] = useState<MobileTab>("files");
  const [nextLabel, setNextLabel] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Desktop sidebar collapse: hiding it gives the table the full width.
  // The choice is remembered across visits.
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("fm-sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const activeRowIdRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem("fm-sidebar-collapsed", sidebarCollapsed ? "1" : "0");
    } catch {
      // Storage can be unavailable (private mode); the toggle still works.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const update = () => {
      setNextLabel(nextSnapshotLabel(new Date()));
      setNowMs(Date.now());
    };
    update();
    const t = window.setInterval(update, 60_000);
    return () => window.clearInterval(t);
  }, []);

  const allFiles = useMemo(() => walkFiles(roots), [roots]);
  const currentFolder = locateAt(roots, folderPath) ?? roots[0] ?? { kind: "dir" as const, name: "", children: [] };
  const folderCrumbs = useMemo(() => {
    const names: string[] = [];
    let node: FsNode | undefined = roots[folderPath[0] ?? 0];
    if (node) names.push(node.name);
    for (let i = 1; i < folderPath.length; i++) {
      node = node?.children?.[folderPath[i] ?? 0];
      if (node) names.push(node.name);
    }
    return names;
  }, [roots, folderPath]);

  const searching = query.trim().length > 0;
  const searchResults = useMemo(() => {
    if (!searching) return [];
    const q = query.trim().toLowerCase();
    return allFiles.filter(
      (loc) =>
        (typeFilter === "all" || loc.node.type === typeFilter) &&
        (loc.node.name.toLowerCase().includes(q) || (loc.node.desc ?? "").toLowerCase().includes(q)),
    );
  }, [allFiles, query, searching, typeFilter]);

  const folderItems = useMemo(() => {
    const children = currentFolder.children ?? [];
    const dirs = children.filter((c) => c.kind === "dir");
    const files = children.filter(
      (c) => c.kind === "file" && (typeFilter === "all" || c.type === typeFilter),
    );
    const byName = (a: FsNode, b: FsNode) => a.name.localeCompare(b.name);
    return [...dirs.sort(byName), ...files.sort(byName)];
  }, [currentFolder, typeFilter]);

  const childIndex = (parent: FsNode, child: FsNode) => (parent.children ?? []).indexOf(child);

  const locatedItems = useMemo(
    () =>
      folderItems.map((item) => ({
        node: item,
        path: [...folderPath, childIndex(currentFolder, item)],
        crumbs: [...folderCrumbs, item.name],
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [folderItems, folderPath, folderCrumbs, currentFolder],
  );
  const tableRows = searching ? searchResults : locatedItems;

  const openFolder = (path: number[]) => {
    setFolderPath(path);
    setExpanded((prev) => new Set(prev).add(path.join(".")));
  };

  const openFile = (loc: Located) => {
    setPreview(loc);
  };

  const openItem = (loc: Located) => {
    if (loc.node.kind === "dir") openFolder(loc.path);
    else openFile(loc);
  };

  // Files sharing the previewed file's folder, in the folder's display
  // order — the preview dialog steps through these with its prev/next
  // buttons and the arrow keys, without closing.
  const previewSiblings = useMemo<Located[]>(() => {
    if (!preview) return [];
    const parentPath = preview.path.slice(0, -1);
    const parent = locateAt(roots, parentPath);
    if (!parent || parent.kind !== "dir") return [preview];
    const parentCrumbs = preview.crumbs.slice(0, -1);
    const children = parent.children ?? [];
    return children
      .filter((c) => c.kind === "file")
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => ({
        node: f,
        path: [...parentPath, children.indexOf(f)],
        crumbs: [...parentCrumbs, f.name],
      }));
  }, [preview, roots]);

  // Move keyboard focus through the table's row buttons in their on-screen
  // (sorted) order. The beui table virtualizes long lists, so when the
  // next row is not rendered yet, scroll the table's viewport one row and
  // retry once it has had a chance to render.
  const focusRowByOffset = useCallback((dir: 1 | -1) => {
    const wrap = tableWrapRef.current;
    if (!wrap) return;
    const btns = Array.from(wrap.querySelectorAll<HTMLElement>("[data-fm-row]"));
    if (btns.length === 0) return;
    const fromSearch = document.activeElement === searchRef.current;
    let idx = fromSearch
      ? -1
      : btns.findIndex((b) => b === document.activeElement || b.dataset.fmRow === activeRowIdRef.current);
    if (dir < 0 && idx < 0) idx = btns.length;
    let next = idx + dir;
    if (next < 0) next = 0;
    if (next >= btns.length) {
      const scroller = wrap.querySelector<HTMLElement>(".overflow-auto");
      const before = scroller?.scrollTop ?? 0;
      if (scroller && dir > 0) {
        scroller.scrollTop = before + 52;
        if (scroller.scrollTop !== before) {
          window.setTimeout(() => focusRowByOffset(dir), 90);
          return;
        }
      }
      next = btns.length - 1;
    }
    const btn = btns[next];
    if (btn) {
      activeRowIdRef.current = btn.dataset.fmRow ?? null;
      btn.focus();
    }
  }, []);

  // Keyboard shortcuts: "/" jumps to search, Esc clears it, ArrowUp /
  // ArrowDown move through the table, Enter opens the current row (from
  // the search box or the page body; a focused row button opens itself).
  // While a dialog is open it owns the keyboard instead.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      const isSearch = target === searchRef.current;
      const editable =
        !!target &&
        (target.isContentEditable ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          (tag === "INPUT" && !isSearch));
      if (e.key === "/" && !editable && tag !== "INPUT" && !preview && !showToolchain) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (preview || showToolchain) return;
      if (editable) return;
      if (e.key === "Escape") {
        if (query) {
          e.preventDefault();
          setQuery("");
        }
        return;
      }
      if (target?.closest(".fm-morph-select")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (tag === "A") return;
        e.preventDefault();
        focusRowByOffset(e.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (e.key === "Enter" && (isSearch || tag === "BODY")) {
        const loc =
          tableRows.find((r) => r.path.join(".") === activeRowIdRef.current) ?? tableRows[0];
        if (loc) {
          e.preventDefault();
          openItem(loc);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, preview, showToolchain, tableRows, focusRowByOffset]);

  // beui FileTree wiring: a row's value is its path joined with "."
  // ("0.2.1"). The tree owns expansion through onExpandedChange; selecting
  // a folder only navigates (the tree itself toggles that folder's branch
  // on the same click), and selecting a file opens its preview.
  const expandedIds = useMemo(() => Array.from(expanded), [expanded]);
  const treeValue = folderPath.length > 1 ? folderPath.join(".") : null;
  const handleTreeExpandedChange = useCallback((ids: string[]) => {
    setExpanded(new Set(ids));
  }, []);
  const handleTreeSelect = useCallback(
    (value: string) => {
      const path = value.split(".").map(Number);
      if (path.some((n) => Number.isNaN(n))) return;
      const node = locateAt(roots, path);
      if (!node) return;
      if (node.kind === "dir") {
        setFolderPath(path);
      } else {
        const crumbs: string[] = [];
        let cur: FsNode | undefined = roots[path[0] ?? 0];
        if (cur) crumbs.push(cur.name);
        for (let i = 1; i < path.length; i++) {
          cur = cur?.children?.[path[i] ?? 0];
          if (cur) crumbs.push(cur.name);
        }
        setPreview({ node, path, crumbs });
      }
    },
    [roots],
  );

  const sidebarProps = {
    roots,
    treeValue,
    expandedIds,
    onTreeSelect: handleTreeSelect,
    onExpandedChange: handleTreeExpandedChange,
    payload,
    nextLabel,
    nowMs,
    copyText,
  };

  return (
    <div
      className={
        sidebarCollapsed
          ? "lg:grid lg:grid-cols-[minmax(0,1fr)]"
          : "lg:grid lg:grid-cols-[300px_minmax(0,1fr)]"
      }
    >
      {/* Sidebar (desktop): folder tree scrolls, footer stays fixed at the bottom.
          No padding on the aside itself — spacing lives on the tree and
          footer elements, so the footer's top border spans the full sidebar
          width and the tree's scrollbar sits flush against the right border.
          Collapsing it (toolbar button) unmounts it so the table takes the
          full width. */}
      {!sidebarCollapsed ? (
        <aside className="sticky top-0 hidden h-dvh border-r border-(--border) bg-[#0e0e0e] lg:block">
          <SidebarContent {...sidebarProps} />
        </aside>
      ) : null}

      <main className="min-w-0 px-4 pb-20 sm:px-6">
        {/* Top toolbar: search + filters span the full width (no breadcrumb) */}
        <header className="sticky top-0 z-30 -mx-4 border-b border-(--border) bg-(--bg)/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
              className="hidden shrink-0 items-center justify-center rounded-lg border border-(--border) bg-(--surface) px-2.5 lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen size={16} aria-hidden />
              ) : (
                <PanelLeftClose size={16} aria-hidden />
              )}
            </button>
            <label className="relative min-w-44 flex-1">
              <span className="sr-only">Search files</span>
              <Search size={16} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-(--dim)" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search files…"
                className="w-full rounded-lg border border-(--border) bg-(--surface) pr-9 pl-9 text-sm outline-none placeholder:text-(--dim) focus:border-(--dim)"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-1 inline-flex -translate-y-1/2 items-center justify-center rounded-md px-2 text-(--dim)"
                >
                  <X size={15} aria-hidden />
                </button>
              ) : null}
            </label>
            <div className="w-40 shrink-0 sm:w-48">
              <span className="sr-only">Filter by file type</span>
              <MorphSelect sound value={typeFilter} onValueChange={setTypeFilter} className="fm-morph-select">
                <MorphSelectTrigger className="bg-(--surface) text-sm font-medium">
                  <MorphSelectValue placeholder="All types" />
                </MorphSelectTrigger>
                <MorphSelectContent className="bg-(--surface)">
                  {TYPE_FILTERS.map((f) => (
                    <MorphSelectItem key={f.value} value={f.value}>
                      {f.label}
                    </MorphSelectItem>
                  ))}
                </MorphSelectContent>
              </MorphSelect>
            </div>
            <button
              type="button"
              disabled={refresh.isPending}
              onClick={() => refresh.mutate()}
              className="inline-flex items-center gap-2 rounded-lg bg-(--accent) px-4 text-sm font-semibold text-(--on-accent) disabled:opacity-60"
            >
              <RefreshCw size={15} aria-hidden className={refresh.isPending ? "animate-spin" : undefined} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowToolchain(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-(--border) bg-(--surface) px-3.5 text-sm font-medium"
            >
              <Wrench size={15} aria-hidden /> Toolchain
            </button>
          </div>
        </header>

        {/* Mobile pane tabs */}
        <div className="mt-5 lg:hidden">
          <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(v as MobileTab)} variant="segment">
            <TabsList aria-label="Browser panes">
              <TabsTrigger value="folders" icon={<Folder size={15} aria-hidden />}>
                Folders
              </TabsTrigger>
              <TabsTrigger value="files" icon={<FileText size={15} aria-hidden />}>
                Files
              </TabsTrigger>
            </TabsList>
            <TabsContent value="folders">{null}</TabsContent>
            <TabsContent value="files">{null}</TabsContent>
          </Tabs>
        </div>

        {/* Folder tree + storage (mobile Folders pane). No padding here
            either: SidebarContent pads its own elements, so the footer
            border and the tree scrollbar stay flush with this card's edges. */}
        <div className={`${mobileTab === "folders" ? "block" : "hidden"} mt-4 overflow-hidden rounded-xl border border-(--border) bg-[#0e0e0e] lg:hidden`}>
          <SidebarContent {...sidebarProps} />
        </div>

        {/* Files pane: the folder's contents (or search results) as a beui table */}
        <div ref={tableWrapRef} className={`${mobileTab === "files" ? "block" : "hidden"} min-w-0 lg:block`}>
          <section aria-label={searching ? "Search results" : "Files"} className="mt-6">
            {/* Breadcrumb above the table: the current folder path (or the
                search context). Ancestor crumbs navigate up; long paths
                collapse into the breadcrumb's overflow menu. */}
            <FolderBreadcrumb
              crumbs={searching ? [folderCrumbs[0] ?? "workspace", "Search results"] : folderCrumbs}
              onNavigate={(index) => {
                if (searching) {
                  setQuery("");
                  openFolder([0]);
                } else {
                  openFolder(folderPath.slice(0, index + 1));
                }
              }}
            />
            <div className="mt-3 flex items-center justify-between px-1 text-xs text-(--dim)">
              <span>
                {tableRows.length.toLocaleString("en-US")} {tableRows.length === 1 ? "item" : "items"}
                {searching ? ` for “${query.trim()}”` : ""}
              </span>
              <span className="font-mono">{fmtSize(currentFolder.size)}</span>
            </div>
            <FilesTable
              key={searching ? `search-${typeFilter}` : folderPath.join(".")}
              rows={tableRows}
              showPath={searching}
              compact={compactTable}
              onOpen={openItem}
              copyText={copyText}
              onRowActivate={(id) => {
                activeRowIdRef.current = id;
              }}
              emptyState={
                searching
                  ? "No files match this search in the current snapshot."
                  : "This folder is empty in the snapshot."
              }
            />
          </section>
        </div>

      </main>

      {preview ? (
        <PreviewDialog
          loc={preview}
          siblings={previewSiblings}
          onNavigate={setPreview}
          onClose={() => setPreview(null)}
          copyText={copyText}
        />
      ) : null}

      {showToolchain ? (
        <ToolchainDialog payload={payload} onClose={() => setShowToolchain(false)} />
      ) : null}
    </div>
  );
}

/** One snapshot node as a declarative beui FileTree part. Folders keep the
 * component's own animated Folder/FolderOpen icon; files get their
 * per-extension icon and colour (see fileIcon), matching the table. */
function treeElement(node: FsNode, path: number[]): ReactNode {
  const value = path.join(".");
  if (node.kind === "dir") {
    return (
      <FileTreeFolder key={value} value={value} name={node.name}>
        {(node.children ?? []).map((child, i) => treeElement(child, [...path, i]))}
      </FileTreeFolder>
    );
  }
  const { Icon, tone } = fileIcon(node);
  return <FileTreeFile key={value} value={value} name={node.name} icon={<Icon className={`size-4 ${tone}`} />} />;
}

function SidebarContent({
  roots,
  treeValue,
  expandedIds,
  onTreeSelect,
  onExpandedChange,
  payload,
  nextLabel,
  nowMs,
  copyText,
}: {
  roots: FsNode[];
  treeValue: string | null;
  expandedIds: string[];
  onTreeSelect: (value: string) => void;
  onExpandedChange: (ids: string[]) => void;
  payload: SnapshotPayload;
  nextLabel: string;
  nowMs: number;
  copyText: (text: string, title?: string) => void;
}) {
  const generatedMs = Date.parse(payload.generatedAt);
  const snapshotStale = !Number.isNaN(generatedMs) && nowMs - generatedMs > 86_400_000;
  return (
    <div className="flex h-full flex-col">
      {/* The nav itself carries no padding, so its scrollbar sits flush
          against the sidebar's right border; the inner wrapper pads the
          tree instead. */}
      <nav aria-label="Folder tree" className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-3 pt-4 pb-4">
          {/* No "workspace" wrapper row: the workspace folder's contents are
              listed directly at the top level of the beui FileTree. Paths
              still include the root index internally (a row's value is its
              path, e.g. "0.2.1") so folder navigation, selection, and full
              paths (~/workspace/…) keep working unchanged. */}
          <FileTree
            ariaLabel="Folder tree"
            value={treeValue}
            onValueChange={onTreeSelect}
            expandedIds={expandedIds}
            onExpandedChange={onExpandedChange}
            className="fm-file-tree"
          >
            {roots.flatMap((root, rootIdx) =>
              (root.children ?? []).map((child, childIdx) => treeElement(child, [rootIdx, childIdx])),
            )}
          </FileTree>
        </div>
      </nav>

      {/* The border sits on this full-width footer element itself, so the
          divider line runs edge to edge; only its inner content is padded. */}
      <div className="shrink-0 border-t border-(--border)">
        <div className="px-4 pt-4 pb-5">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-semibold">Storage</span>
            <span className="text-(--dim)">{payload.stats.diskPct}% used</span>
          </div>
          <div
            className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-(--surface-2)"
            role="img"
            aria-label={`Disk ${payload.stats.diskPct}% used`}
          >
            <div className="h-full rounded-full bg-(--accent)" style={{ width: `${Math.max(payload.stats.diskPct, 1.5)}%` }} />
          </div>
          <p className="mt-2 text-[13px] text-(--dim)">
            {payload.stats.diskUsedLabel} of {payload.stats.diskTotalLabel} used
          </p>
          <button
            type="button"
            onClick={() => copyText(REQUEST_TEXT, "Request copied — paste it into the Muse chat")}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-(--border) bg-(--surface) px-4 text-sm font-medium"
          >
            <ClipboardCopy size={15} aria-hidden /> Request snapshot via chat
          </button>
          <p className="mt-3.5 mb-1.5 text-xs leading-relaxed text-(--dim)">
            <span className="block whitespace-nowrap">
              {payload.kindLabel} · {shortMonthLabel(payload.generatedLabel)}
            </span>
            {!Number.isNaN(generatedMs) ? (
              <span
                className={`block whitespace-nowrap ${snapshotStale ? "font-semibold text-(--warn)" : ""}`}
              >
                {snapshotStale
                  ? `Snapshot is over a day old · taken ${relativeAge(generatedMs, nowMs)}`
                  : `Snapshot taken ${relativeAge(generatedMs, nowMs)}`}
              </span>
            ) : null}
            {nextLabel ? (
              <span className="block whitespace-nowrap">Next automatic snapshot: {nextLabel}</span>
            ) : null}
          </p>
        </div>
      </div>
    </div>
  );
}

function FolderBreadcrumb({
  crumbs,
  onNavigate,
}: {
  crumbs: string[];
  onNavigate: (index: number) => void;
}) {
  const last = crumbs.length - 1;
  return (
    <Breadcrumb className="fm-breadcrumb px-1">
      <BreadcrumbList maxItems={4}>
        {crumbs.map((label, index) => (
          <BreadcrumbItem key={`${index}-${label}`}>
            {index > 0 ? <BreadcrumbSeparator /> : null}
            {index === last ? (
              <BreadcrumbPage>
                {index === 0 ? <Home aria-hidden="true" /> : null}
                {label}
              </BreadcrumbPage>
            ) : (
              <BreadcrumbLink
                href="#"
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  event.preventDefault();
                  onNavigate(index);
                }}
              >
                {index === 0 ? <Home aria-hidden="true" /> : null}
                {label}
              </BreadcrumbLink>
            )}
          </BreadcrumbItem>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

/**
 * The folder listing as a beui Table: sortable Name / Type / Size / Modified
 * columns. The table has no row-click prop, so the Name cell carries the
 * open action — a folder row navigates into it, a file row opens the preview
 * dialog. The name sort value prefixes folders so they stay grouped first.
 */
function FilesTable({
  rows,
  showPath,
  compact,
  onOpen,
  copyText,
  onRowActivate,
  emptyState,
}: {
  rows: Located[];
  showPath: boolean;
  compact: boolean;
  onOpen: (loc: Located) => void;
  copyText: (text: string, title?: string) => void;
  onRowActivate: (id: string) => void;
  emptyState: string;
}) {
  const columns = useMemo<TableColumn<Located>[]>(() => {
    // The beui table floors its width at the columns' preferred (max-content)
    // widths, so on a phone the full column set pushes Size off-screen. The
    // compact set is just Name + Size: the type badge and folder count move
    // into the Name cell's second line, and the name text is width-capped so
    // one long file name cannot stretch the table past the viewport.
    const nameColumn: TableColumn<Located> = {
      key: "name",
      header: "Name",
      sortable: true,
      width: "1.6fr",
      sortValue: (loc) => `${loc.node.kind === "dir" ? "0" : "1"}${loc.node.name.toLowerCase()}`,
      cell: (loc) => {
        const { Icon, tone } = fileIcon(loc.node);
        const rowId = loc.path.join(".");
        return (
          // The name text follows the row's colour; the icon keeps its
          // own per-extension colour (see fileIcon) at every hover state.
          // The meta sub-line has no colour transition — it snaps with
          // the rest of the row on group-hover. data-fm-row marks the
          // button as a table row target for the keyboard shortcuts.
          <button
            type="button"
            data-fm-row={rowId}
            onFocus={() => onRowActivate(rowId)}
            onClick={() => {
              onRowActivate(rowId);
              onOpen(loc);
            }}
            aria-label={loc.node.kind === "dir" ? `Open folder ${loc.node.name}` : `Preview ${loc.node.name}`}
            className="flex max-w-full min-w-0 items-center gap-2.5 text-left text-(--text)"
          >
            <Icon size={18} aria-hidden className={`shrink-0 ${tone}`} />
            <span className="min-w-0">
              <span
                className="block truncate font-medium"
                style={compact ? { maxWidth: "10rem" } : undefined}
              >
                {loc.node.name}
              </span>
              {showPath ? (
                <span
                  className="block truncate font-mono text-xs text-(--dim) group-hover:text-(--text)"
                  style={compact ? { maxWidth: "10rem" } : undefined}
                >
                  {fullPath(loc)}
                </span>
              ) : compact ? (
                <span className="block truncate text-xs text-(--dim) group-hover:text-(--text)">
                  {typeBadge(loc.node)}
                  {loc.node.kind === "dir" ? ` · ${folderCountLabel(loc.node)}` : ""}
                </span>
              ) : null}
            </span>
          </button>
        );
      },
    };
    const sizeColumn: TableColumn<Located> = {
      key: "size",
      header: "Size",
      sortable: true,
      align: "right",
      width: "130px",
      sortValue: (loc) => loc.node.size ?? -1,
      cell: (loc) => (
        <span>
          <span className="tabular-nums">{fmtSize(loc.node.size)}</span>
          {!compact && loc.node.kind === "dir" ? (
            <span className="block text-xs text-(--dim) group-hover:text-(--text)">
              {folderCountLabel(loc.node)}
            </span>
          ) : null}
        </span>
      ),
    };
    // Copy path: the page is read-only, so the practical next step after
    // finding a file is naming it in chat — one click copies its full
    // ~/workspace path.
    const actionsColumn: TableColumn<Located> = {
      key: "actions",
      header: <span className="sr-only">Row actions</span>,
      width: compact ? "48px" : "56px",
      align: "center",
      cell: (loc) => (
        <button
          type="button"
          aria-label={`Copy path for ${loc.node.name}`}
          title="Copy path"
          onClick={() => copyText(fullPath(loc), "Path copied")}
          className="inline-flex items-center justify-center rounded-md p-1.5 text-(--dim) group-hover:text-(--text)"
        >
          <Copy size={15} aria-hidden />
        </button>
      ),
    };
    if (compact) return [nameColumn, sizeColumn, actionsColumn];
    return [
      nameColumn,
      {
        key: "type",
        header: "Type",
        sortable: true,
        width: "110px",
        sortValue: (loc) => typeBadge(loc.node),
        cell: (loc) => (
          <span className="inline-block rounded-md border border-(--border) bg-(--surface) px-2 py-0.5 text-xs font-medium text-(--dim) group-hover:text-(--text)">
            {typeBadge(loc.node)}
          </span>
        ),
      },
      sizeColumn,
      {
        key: "modified",
        header: "Modified",
        sortable: true,
        width: "185px",
        sortValue: (loc) => dateValue(loc.node),
        cell: (loc) => (
          <span className="text-(--dim) group-hover:text-(--text)">{loc.node.date ?? "—"}</span>
        ),
      },
      actionsColumn,
    ];
  }, [onOpen, showPath, compact, copyText, onRowActivate]);

  return (
    <Table
      data={rows}
      columns={columns}
      getRowId={(loc) => loc.path.join(".")}
      defaultSort={{ key: "name", direction: "asc" }}
      height={Math.min(620, Math.max(156, (rows.length + 1) * 52))}
      rowHeight={52}
      emptyState={emptyState}
      className="mt-2 rounded-2xl"
    />
  );
}

function ToolchainDialog({ payload, onClose }: { payload: SnapshotPayload; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Toolchain and system"
    >
      {/* Overlay is a plain div, not a button: a full-screen button gets
          the platform's per-button hover/active wash, so the backdrop
          lightened wherever the pointer rested on it. Click-to-close is
          a mouse convenience only — the X button and Escape stay the
          accessible close paths. See .fm-dialog-overlay in theme.css. */}
      <div aria-hidden="true" onClick={onClose} className="fm-dialog-overlay absolute inset-0 bg-black/70" />
      <div className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-(--border) bg-(--surface) shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-(--border) px-4 py-3.5 sm:px-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-(--surface-2)">
            <Wrench size={19} className="text-(--text)" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold">Toolchain &amp; system</p>
            <p className="truncate text-xs text-(--dim)">{payload.toolchainSummary}</p>
          </div>
          <button
            type="button"
            aria-label="Close toolchain"
            onClick={onClose}
            className="inline-flex shrink-0 items-center justify-center rounded-lg border border-(--border) px-2.5"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ul className="divide-y divide-(--border)">
            {payload.toolchain.map((tool) => (
              <li key={tool.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-5">
                <span className="min-w-36 font-medium">{tool.name}</span>
                <span className="min-w-0 flex-1 font-mono text-[13px] text-(--dim)">{tool.detail}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    tool.status === "Removed"
                      ? "bg-(--surface-2) text-(--dim)"
                      : "bg-(--good-soft) text-(--good)"
                  }`}
                >
                  {tool.status}
                </span>
              </li>
            ))}
          </ul>
          <p className="px-4 py-4 text-sm leading-relaxed text-(--dim) sm:px-5">{payload.footerNote}</p>
        </div>
      </div>
    </div>
  );
}

type LoadResult = ApiResponse<typeof api, "loadFilePreview">;

/** The preview dialog's on-demand load button: reads the file from disk
 * (through the loadFilePreview action) when the snapshot did not embed its
 * contents, instead of leaving the reader at a dead-end message. */
function LoadPreviewButton({
  pending,
  onClick,
  label = "Load preview from disk",
}: {
  pending: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="inline-flex items-center gap-2 rounded-lg bg-(--accent) px-4 text-sm font-semibold text-(--on-accent) disabled:opacity-60"
    >
      {pending ? (
        <Loader2 size={15} aria-hidden className="animate-spin" />
      ) : (
        <Eye size={15} aria-hidden />
      )}
      {pending ? "Loading from disk…" : label}
    </button>
  );
}

function PreviewDialog({
  loc,
  siblings,
  onNavigate,
  onClose,
  copyText,
}: {
  loc: Located;
  siblings: Located[];
  onNavigate: (loc: Located) => void;
  onClose: () => void;
  copyText: (text: string, title?: string) => void;
}) {
  const node = loc.node;
  const [tab, setTab] = useState<"preview" | "source">("preview");
  const scrollRef = useRef<HTMLDivElement>(null);
  const locKey = loc.path.join(".");

  const siblingIndex = siblings.findIndex((s) => s.path.join(".") === locKey);
  const prevFile = siblingIndex > 0 ? siblings[siblingIndex - 1] : undefined;
  const nextFile =
    siblingIndex >= 0 && siblingIndex < siblings.length - 1 ? siblings[siblingIndex + 1] : undefined;

  // Stepping to another file restarts the dialog at its top, on the
  // Preview tab.
  useEffect(() => {
    setTab("preview");
    scrollRef.current?.scrollTo({ top: 0 });
  }, [locKey]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      // Leave the arrows to media players, form fields, and editable
      // text — they seek/edit with them.
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (
        target?.isContentEditable ||
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "AUDIO" ||
        tag === "VIDEO"
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && prevFile) {
        e.preventDefault();
        onNavigate(prevFile);
      } else if (e.key === "ArrowRight" && nextFile) {
        e.preventDefault();
        onNavigate(nextFile);
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose, onNavigate, prevFile, nextFile]);

  const mediaUrl = node.media ? MEDIA[node.media] : undefined;
  const { Icon, tone } = fileIcon(node);
  const text = node.text ?? "";
  const hasText = text.length > 0;
  const markdown = hasText && isMarkdown(node);

  // On-demand load: when the snapshot embedded nothing renderable for this
  // file, the reader can pull its contents from disk right now through the
  // loadFilePreview action instead of hitting a dead end. The result is
  // kept per file — stepping to a sibling resets it.
  const relPath = loc.crumbs.slice(1).join("/");
  const load = useMutation({
    mutationFn: async () => await api.loadFilePreview({ path: relPath }),
    onError: () => {},
  });
  const resetLoad = load.reset;
  useEffect(() => {
    resetLoad();
  }, [locKey, resetLoad]);

  const loaded: LoadResult | undefined = load.data;
  const loadedOk = loaded?.status === "ok";
  const loadedSrc =
    loadedOk && loaded.dataBase64 && loaded.mimeType
      ? `data:${loaded.mimeType};base64,${loaded.dataBase64}`
      : undefined;
  const loadedText = loadedOk && loaded.kind === "text" ? (loaded.text ?? "") : null;

  // PDFs render through PdfViewer from an object URL built from the loaded
  // bytes (never by navigating to the raw data).
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  useEffect(() => {
    if (loadedOk && loaded.kind === "pdf" && loaded.dataBase64) {
      const bytes = Uint8Array.from(atob(loaded.dataBase64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      setPdfUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setPdfUrl(null);
    return undefined;
  }, [loadedOk, loaded]);

  // Preview data the snapshot itself embedded at scan time (a data URL):
  // the image itself or a downscaled thumbnail, a video poster frame, or a
  // small audio file.
  const embeddedImage = node.type === "image" && !!node.preview;
  const embeddedPoster = node.type === "video" && !!node.preview;
  const embeddedAudio = node.type === "audio" && !!node.preview;
  const hasRenderable = hasText || !!mediaUrl || embeddedImage || embeddedPoster || embeddedAudio;
  const showPlaceholders = !hasRenderable && !loaded;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={`Preview of ${node.name}`}>
      <div aria-hidden="true" onClick={onClose} className="fm-dialog-overlay absolute inset-0 bg-black/70" />
      <div className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-(--border) bg-(--surface) shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-(--border) px-4 py-3.5 sm:px-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-(--surface-2)">
            <Icon size={19} className={tone} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-[15px] font-bold">{node.name}</p>
            <p className="truncate font-mono text-xs text-(--dim)">{fullPath(loc)}</p>
            <p className="mt-0.5 text-xs text-(--dim)">
              {fmtSize(node.size)}
              {node.date ? ` · ${node.date}` : ""} · {node.kind === "dir" ? "Folder" : (TYPE_META[node.type ?? "other"]?.label ?? "File")}
            </p>
          </div>
          {siblings.length > 1 && siblingIndex >= 0 ? (
            <div className="flex shrink-0 items-center gap-1 pt-0.5">
              <button
                type="button"
                aria-label="Previous file"
                disabled={!prevFile}
                onClick={() => prevFile && onNavigate(prevFile)}
                className="inline-flex items-center justify-center rounded-lg border border-(--border) px-2 disabled:opacity-40"
              >
                <ChevronLeft size={17} aria-hidden />
              </button>
              <span className="min-w-11 text-center text-xs whitespace-nowrap text-(--dim)">
                {siblingIndex + 1} / {siblings.length}
              </span>
              <button
                type="button"
                aria-label="Next file"
                disabled={!nextFile}
                onClick={() => nextFile && onNavigate(nextFile)}
                className="inline-flex items-center justify-center rounded-lg border border-(--border) px-2 disabled:opacity-40"
              >
                <ChevronRight size={17} aria-hidden />
              </button>
            </div>
          ) : null}
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="inline-flex shrink-0 items-center justify-center rounded-lg border border-(--border) px-2.5"
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {node.desc ? <p className="mb-4 text-sm leading-relaxed text-(--dim)">{node.desc}</p> : null}

          {mediaUrl && node.type === "audio" ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-4">
              <audio controls src={mediaUrl} className="w-full" aria-label={`Audio player for ${node.name}`} />
              <p className="mt-2 text-xs text-(--dim)">This sound is embedded in the snapshot and plays right here.</p>
            </div>
          ) : null}

          {mediaUrl && node.type === "video" ? (
            <video controls src={mediaUrl} className="w-full rounded-xl border border-(--border)" aria-label={`Video player for ${node.name}`} />
          ) : null}

          {mediaUrl && node.type === "image" ? (
            <img src={mediaUrl} alt={node.name} className="w-full rounded-xl border border-(--border)" />
          ) : null}

          {embeddedImage ? (
            <img src={node.preview} alt={node.name} className="w-full rounded-xl border border-(--border)" />
          ) : null}

          {embeddedPoster ? (
            <div>
              <img
                src={node.preview}
                alt={`Poster frame of ${node.name}`}
                className="w-full rounded-xl border border-(--border)"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-(--dim)">Poster frame embedded in the snapshot.</p>
                {!loadedOk ? (
                  <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} label="Load the video" />
                ) : null}
              </div>
            </div>
          ) : null}

          {embeddedAudio ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-4">
              <audio controls src={node.preview} className="w-full" aria-label={`Audio player for ${node.name}`} />
              <p className="mt-2 text-xs text-(--dim)">This sound is embedded in the snapshot and plays right here.</p>
            </div>
          ) : null}

          {loadedOk && loaded.kind === "image" && loadedSrc ? (
            <div className={embeddedPoster ? "mt-4" : undefined}>
              <img src={loadedSrc} alt={node.name} className="w-full rounded-xl border border-(--border)" />
              {loaded.thumbnailed && loaded.message ? (
                <p className="mt-2 text-xs text-(--dim)">{loaded.message}</p>
              ) : null}
            </div>
          ) : null}

          {loadedOk && loaded.kind === "audio" && loadedSrc ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-4">
              <audio controls src={loadedSrc} className="w-full" aria-label={`Audio player for ${node.name}`} />
              <p className="mt-2 text-xs text-(--dim)">Loaded from disk just now.</p>
            </div>
          ) : null}

          {loadedOk && loaded.kind === "video" && loadedSrc ? (
            <div className={embeddedPoster ? "mt-4" : undefined}>
              <video controls src={loadedSrc} className="w-full rounded-xl border border-(--border)" aria-label={`Video player for ${node.name}`} />
              <p className="mt-2 text-xs text-(--dim)">Loaded from disk just now.</p>
            </div>
          ) : null}

          {loadedOk && loaded.kind === "pdf" && pdfUrl ? (
            <div>
              <PdfViewer src={pdfUrl} ariaLabel={`PDF preview of ${node.name}`} className="w-full rounded-xl border border-(--border)" />
              <p className="mt-2 text-xs text-(--dim)">Loaded from disk just now.</p>
            </div>
          ) : null}

          {loadedText !== null ? (
            <div>
              {isMarkdown(node) ? (
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="text-xs text-(--dim)">Loaded from disk just now.</p>
                    <button
                      type="button"
                      onClick={() => copyText(loadedText, "File contents copied")}
                      className="inline-flex items-center gap-2 rounded-lg border border-(--border) px-3.5 text-sm font-medium"
                    >
                      <Copy size={15} aria-hidden /> Copy file contents
                    </button>
                  </div>
                  <Markdown text={loadedText} onCopied={(t) => copyText(t, "Code block copied")} />
                </div>
              ) : (
                <CodeBlock code={loadedText} language={codeLanguage(node.name)} filename={node.name} maxHeight={520} wrap={node.type !== "code"} />
              )}
              {loaded?.truncated && loaded.message ? (
                <p className="mt-2 text-xs text-(--dim)">{loaded.message}</p>
              ) : null}
            </div>
          ) : null}

          {loaded && !loadedOk ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-5 text-center">
              <File size={30} aria-hidden className="mx-auto text-(--dim)" />
              <p className="mt-2 text-sm font-medium">
                {loaded.status === "too_large"
                  ? "Too large to load here"
                  : loaded.status === "not_found"
                    ? "File not found on disk"
                    : loaded.status === "unsupported"
                      ? "This file type can't be previewed"
                      : "The preview could not be loaded"}
              </p>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-(--dim)">{loaded.message}</p>
              <div className="mt-3">
                <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} label="Try again" />
              </div>
            </div>
          ) : null}

          {load.error && !loaded ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-5 text-center">
              <File size={30} aria-hidden className="mx-auto text-(--dim)" />
              <p className="mt-2 text-sm font-medium">The preview could not be loaded</p>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-(--dim)">
                {load.error instanceof Error ? load.error.message : "Something went wrong while reading the file."}
              </p>
              <div className="mt-3">
                <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} label="Try again" />
              </div>
            </div>
          ) : null}

          {showPlaceholders && node.type === "video" ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-5 text-center">
              <Film size={30} aria-hidden className="mx-auto text-(--dim)" />
              <p className="mt-2 text-sm font-medium">Video preview is not embedded for this file</p>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-(--dim)">
                The snapshot lists this video as metadata only so the page stays light. Load it from disk to watch
                it here — videos up to about 6 MB play in full; larger ones show a poster frame.
              </p>
              <div className="mt-3">
                <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} />
              </div>
            </div>
          ) : null}

          {showPlaceholders && node.type === "audio" ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-5 text-center">
              <Music size={30} aria-hidden className="mx-auto text-(--dim)" />
              <p className="mt-2 text-sm font-medium">Audio preview is not embedded for this file</p>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-(--dim)">
                Only a few small sounds are embedded in the snapshot; this one is listed as metadata only. Load it
                from disk to play it here.
              </p>
              <div className="mt-3">
                <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} />
              </div>
            </div>
          ) : null}

          {showPlaceholders && node.type === "image" ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-5 text-center">
              <ImageIcon size={30} aria-hidden className="mx-auto text-(--dim)" />
              <p className="mt-2 text-sm font-medium">No embedded preview for this image</p>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-(--dim)">
                The snapshot only records this image's name, size, and date. Load it from disk to see it here —
                images up to a few MB load in full; larger ones load as a downscaled copy.
              </p>
              <div className="mt-3">
                <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} />
              </div>
            </div>
          ) : null}

          {hasText && markdown ? (
            <Tabs value={tab} onValueChange={(v) => setTab(v as "preview" | "source")} variant="pill">
              <TabsList aria-label="Document view">
                <TabsTrigger value="preview" icon={<FileText size={15} aria-hidden />}>
                  Preview
                </TabsTrigger>
                <TabsTrigger value="source" icon={<FileCode2 size={15} aria-hidden />}>
                  Source
                </TabsTrigger>
              </TabsList>
              <TabsContent value="preview" className="pt-4">
                <div className="mb-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => copyText(text, "File contents copied")}
                    className="inline-flex items-center gap-2 rounded-lg border border-(--border) px-3.5 text-sm font-medium"
                  >
                    <Copy size={15} aria-hidden /> Copy file contents
                  </button>
                </div>
                <Markdown text={text} onCopied={(t) => copyText(t, "Code block copied")} />
              </TabsContent>
              <TabsContent value="source" className="pt-4">
                <CodeBlock code={text} language="text" filename={node.name} maxHeight={520} wrap />
              </TabsContent>
            </Tabs>
          ) : null}

          {hasText && !markdown ? (
            <CodeBlock code={text} language={codeLanguage(node.name)} filename={node.name} maxHeight={520} wrap={node.type !== "code"} />
          ) : null}

          {showPlaceholders && node.type !== "video" && node.type !== "audio" && node.type !== "image" ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-2) p-5 text-center">
              <File size={30} aria-hidden className="mx-auto text-(--dim)" />
              <p className="mt-2 text-sm font-medium">No embedded preview for this file</p>
              <p className="mx-auto mt-1 max-w-[46ch] text-sm text-(--dim)">
                The snapshot records its name, size, and date, but its contents are not embedded. Load it from disk
                to read or view it here.
              </p>
              <div className="mt-3">
                <LoadPreviewButton pending={load.isPending} onClick={() => load.mutate()} />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
