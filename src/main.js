// 편집기: Vditor 3.11.3 소스를 가져와 글담에 맞게 고쳐 쓰는 코드 (src/vditor)
import Vditor from "./vditor/index.ts";
import "./style.css";
import { invoke, isTauri, convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getVersion } from "@tauri-apps/api/app";
import * as dialog from "@tauri-apps/plugin-dialog";
import * as DiffMatchPatch from "diff-match-patch";

// Ctrl+S 처럼 키로 연 Windows 대화상자에서 마우스 포인터가 숨겨진 채 남아
// 버튼을 누를 수 없는 일이 있어, 대화상자를 열기 전후로 포인터를 되살린다.
const showCursor = () => invoke("restore_cursor").catch(() => {});
const withCursor = (fn) => async (...args) => {
  await showCursor();
  try { return await fn(...args); } finally { showCursor(); }
};
const openDialog = withCursor(dialog.open);
const saveDialog = withCursor(dialog.save);
const message = withCursor(dialog.message);
import { installMenu } from "./menu.js";
import { TOOLBAR_ITEMS, applyToolbar, applyHeading, wrapSelection, insertBlock } from "./format.js";
import { buildHtml, buildPng, markdownToDom, buildDocx, buildRtf, buildText } from "./export.js";
import { installTableTools } from "./table.js";
import { t, getLang, setLang, reloadLang, LANG_KEY } from "./i18n.js";

// scripts/copy-vditor.mjs 가 node_modules/vditor/dist 를 public/vditor/dist 로 복사한다.
const VDITOR_CDN = "/vditor";
const mdFilters = () => [
  { name: "Markdown", extensions: ["md", "markdown"] },
  { name: t("allFiles"), extensions: ["*"] },
];
// 열기 창에서는 PDF 도 고를 수 있다. (PDF 는 보기 전용 새 창으로 연다)
const openFilters = () => [
  { name: t("openableFiles"), extensions: ["md", "markdown", "pdf"] },
  { name: "Markdown", extensions: ["md", "markdown"] },
  { name: "PDF", extensions: ["pdf"] },
  { name: t("allFiles"), extensions: ["*"] },
];
const MD_EXT = /\.(md|markdown|mdown|mkd)$/i;
const PDF_EXT = /\.pdf$/i;
const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"];
const IMAGE_EXT = new RegExp(`\\.(${IMAGE_EXTS.join("|")})$`, "i");
const SIDEBAR_KEY = "mdnote.sidebarHidden";
const SIDEBAR_PANEL_KEY = "mdnote.sidebarPanel"; // "files" | "outline"
// Alt+글자로 여는 메뉴 (파일·편집·본문·서식·보기·테마·도움말)
const MENU_KEYS = { KeyF: "f", KeyE: "e", KeyP: "p", KeyO: "o", KeyV: "v", KeyT: "t", KeyH: "h" };
const THEME_KEY = "mdnote.theme"; // "system" | "light" | "dark"
const SIDEBAR_WIDTH_KEY = "mdnote.sidebarWidth";
const SIDEBAR_DEFAULT_WIDTH = 180;
const SIDEBAR_MIN_WIDTH = 120;
const SIDEBAR_MAX_WIDTH = 480;

const state = {
  vditor: null,
  mode: "ir", // "ir" | "sv"(원문)
  filePath: null,
  savedContent: "",
  // 파일에 실제로 저장돼 있는 글자. 편집하지 않은 부분은 이 글자 그대로 저장한다.
  savedRaw: "",
  dirty: false,
  folder: null,
  expanded: new Set(),
  busy: false,
  /** 메뉴의 체크 표시를 맞추는 함수들 (Tauri 창에서만) */
  menu: null,
};

const $ = (id) => document.getElementById(id);
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const appWindow = isTauri() ? getCurrentWindow() : null;
// 창 제목에 붙일 버전 (tauri.conf.json 의 version)
let appVersion = "";

const basename = (p) => p.split(/[\\/]/).pop();
const dirname = (p) => p.replace(/[\\/][^\\/]*$/, "");
const docName = () => (state.filePath ? basename(state.filePath) : t("untitled"));

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* 무시 */
  }
}

/* ---------------- 편집기 ---------------- */

function themePref() {
  const t = storageGet(THEME_KEY);
  return t === "light" || t === "dark" ? t : "system";
}

function isDark() {
  const pref = themePref();
  return pref === "dark" || (pref === "system" && darkQuery.matches);
}

/** 테마 메뉴에서 고른 값을 저장하고 적용한다. 다른 창도 storage 이벤트로 따라온다. */
function setTheme(pref) {
  storageSet(THEME_KEY, pref === "system" ? null : pref);
  applyTheme();
}

function createEditor(value) {
  return new Promise((resolve) => {
    if (state.vditor) state.vditor.destroy();
    const dark = isDark();
    state.vditor = new Vditor("vditor", {
      cdn: VDITOR_CDN,
      lang: getLang() === "en" ? "en_US" : "ko_KR",
      mode: state.mode,
      value: protectIndent(value),
      height: "100%",
      width: "100%",
      theme: dark ? "dark" : "classic",
      placeholder: t("placeholder"),
      // 서식 명령용 툴바 (화면에는 CSS 로 숨김)
      toolbar: TOOLBAR_ITEMS,
      toolbarConfig: { hide: true },
      cache: { enable: false },
      counter: { enable: false },
      outline: { enable: false },
      tab: "    ",
      preview: {
        mode: "editor",
        maxWidth: 860,
        theme: {
          current: dark ? "dark" : "light",
          path: `${VDITOR_CDN}/dist/css/content-theme`,
        },
        hljs: { style: dark ? "github-dark" : "github", lineNumber: false },
        markdown: { toc: true, mark: true, footnotes: true, autoSpace: false },
        math: { engine: "KaTeX" },
      },
      input: onInput,
      after: () => {
        updateCount();
        resolve();
      },
    });
  });
}

function getValue() {
  return state.vditor ? fixTableGap(restoreIndent(state.vditor.getValue())) : "";
}

/** 편집기(Lute)가 표 앞에 빈 줄을 하나 더 넣는 것을 되돌린다. (코드·수식 블록 안은 그대로) */
function fixTableGap(markdown) {
  let fence = null;
  const out = [];
  for (const line of markdown.split("\n")) {
    const mark = line.match(/^\s*(`{3,}|~{3,}|\$\$)/)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null;
    } else if (!fence && /^\s*\|/.test(line) && out.length >= 2 && out.at(-1) === "" && out.at(-2) === "") {
      out.pop();
    }
    out.push(line);
  }
  return out.join("\n");
}

/*
 * 저장할 글자: 편집기는 문서를 다시 쓰면서 목록 사이 빈 줄 같은 모양을 바꾼다(정규화).
 * Typora 처럼 고치지 않은 부분은 파일의 원래 글자를 그대로 두기 위해,
 * 열었을 때(정규화된) 내용과 지금 내용의 차이만 원래 파일 글자에 적용한다.
 * 차이를 깔끔하게 적용할 수 없으면 지금 내용을 그대로 저장한다.
 * 표는 손대지 않았어도 저장할 때마다 모두 반듯하게 정렬한다. (편집기가 정렬한 표로 바꿔 끼움)
 */
const dmp = new DiffMatchPatch.diff_match_patch();
function documentText() {
  const value = getValue();
  // Windows 줄바꿈(CRLF) 파일은 줄바꿈도 그대로 유지한다.
  const crlf = state.savedRaw.includes("\r\n");
  const raw = crlf ? state.savedRaw.replace(/\r\n/g, "\n") : state.savedRaw;
  let text = value;
  if (value === state.savedContent) {
    text = raw;
  } else if (raw !== state.savedContent) {
    const [patched, applied] = dmp.patch_apply(dmp.patch_make(state.savedContent, value), raw);
    if (applied.every(Boolean)) text = patched;
  }
  text = alignTables(text, value);
  return crlf ? text.replace(/\n/g, "\r\n") : text;
}

/** 코드·수식 블록 밖에 있는 표의 줄 범위 [시작, 끝) 목록. 표 = 머리 줄 + 구분 줄 + 이어지는 | 줄 */
function findTables(lines) {
  const tables = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const mark = lines[i].match(/^\s*(`{3,}|~{3,}|\$\$)/)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      continue;
    }
    if (fence || !lines[i].includes("|")) continue;
    const delimiter = lines[i + 1] ?? "";
    if (!delimiter.includes("|") || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(delimiter)) continue;
    let end = i + 2;
    while (end < lines.length && lines[end].trim() !== "" && lines[end].includes("|")) end++;
    tables.push([i, end]);
    i = end - 1;
  }
  return tables;
}

/** text 의 표들을 편집기가 정렬한 표(aligned 안의 같은 순서 표)로 바꾼다. 표 수가 다르면 그대로 둔다. */
function alignTables(text, aligned) {
  const lines = text.split("\n");
  const alignedLines = aligned.split("\n");
  const mine = findTables(lines);
  const theirs = findTables(alignedLines);
  if (!mine.length || mine.length !== theirs.length) return text;
  for (let k = mine.length - 1; k >= 0; k--) {
    const [s, e] = mine[k];
    const [as, ae] = theirs[k];
    lines.splice(s, e - s, ...alignedLines.slice(as, ae));
  }
  return lines.join("\n");
}

/*
 * 줄 앞 공백 보존: 마크다운 규칙은 문단 줄 앞의 공백을 지워서, 그대로 두면 화면에서 사라지고
 * 저장할 때 파일에서도 지워진다. Typora 처럼 남기기 위해 편집기에 넣을 때 문단 줄 앞의
 * 공백·탭을 규칙이 건드리지 않는 문자(NBSP, FIGURE SPACE)로 바꾸고, 꺼낼 때 되돌린다.
 * 목록·인용·표·제목·HTML·각주와 코드/수식 블록 안의 줄은 들여쓰기에 뜻이 있어 손대지 않는다.
 */
const INDENT_SPACE = "\u00a0";
const INDENT_TAB = "\u2007";

function protectIndent(markdown) {
  let fence = null;
  let inList = false;
  return markdown.split("\n").map((line) => {
    const mark = line.match(/^\s*(`{3,}|~{3,}|\$\$)/)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      return line;
    }
    if (fence || line.trim() === "") return line;
    const body = line.replace(/^[ \t]+/, "");
    if (/^([-*+]|\d+[.)])([ \t]|$)/.test(body)) {
      inList = true;
      return line;
    }
    if (body === line) {
      inList = false;
      return line;
    }
    if (inList || /^(>|\||#|<|\[\^)/.test(body)) return line;
    const indent = line.slice(0, line.length - body.length);
    return indent.replace(/ /g, INDENT_SPACE).replace(/\t/g, INDENT_TAB) + body;
  }).join("\n");
}

function restoreIndent(markdown) {
  return markdown.replace(/^[\u00a0\u2007]+/gm, (s) => s.replace(/\u00a0/g, " ").replace(/\u2007/g, "\t"));
}

/** 마지막 저장 이후 실제로 바뀐 내용이 있는지 확인한다. */
function computeDirty(value = getValue()) {
  // 저장한 적 없는 새 문서가 비어 있으면 저장할 내용이 없다.
  if (!state.filePath && value.trim() === "") return false;
  // Vditor 가 끝에 붙이는 줄바꿈 차이는 변경으로 보지 않는다.
  const trimEnd = (s) => s.replace(/\s+$/, "");
  return trimEnd(value) !== trimEnd(state.savedContent);
}

/** 현재 내용과 마지막 저장 내용을 비교해 '저장 안 됨' 상태를 갱신한다. */
function refreshDirty(value) {
  const dirty = computeDirty(value);
  if (dirty !== state.dirty) {
    state.dirty = dirty;
    updateTitle();
  }
  return dirty;
}

// 문서 전체를 마크다운으로 바꾸는 getValue() 는 큰 문서에서 1초 넘게 걸린다.
// 그래서 Vditor 가 넘겨 주는 값을 그대로 쓰고, 한 번 구한 값으로 저장 여부와 글자 수를 함께 갱신한다.
let vditorInputAt = 0;
function onInput(value) {
  if (typeof value === "string") {
    vditorInputAt = Date.now();
    value = fixTableGap(restoreIndent(value));
  } else {
    value = getValue();
  }
  refreshDirty(value);
  updateCount(value);
  scheduleOutline();
}

// Vditor 의 input 콜백은 undoDelay(0.8초) 뒤에 오므로 직접 입력 이벤트도 감시한다.
// 다만 키를 누를 때마다 문서 전체를 변환하면 입력이 멈추므로, 입력이 멈춘 뒤 한 번만,
// 그사이 Vditor 콜백이 이미 왔으면 건너뛴다.
let inputTimer = 0;
function scheduleInputCheck() {
  const at = Date.now();
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    if (vditorInputAt < at) onInput();
  }, 1000);
}

function setContent(markdown) {
  state.vditor.setValue(protectIndent(markdown), true);
  // Vditor(Lute)가 정규화한 값을 기준으로 저장 여부를 판단한다.
  state.savedContent = getValue();
  state.savedRaw = markdown;
  state.dirty = false;
  updateTitle();
  updateCount();
  renderOutline();
  state.vditor.focus();
}

async function toggleMode() {
  const value = getValue();
  const wasDirty = state.dirty;
  state.mode = state.mode === "ir" ? "sv" : "ir";
  await createEditor(value);
  // 모드 전환에 따른 정규화 차이만으로 '수정됨'이 되지 않도록 한다.
  if (!wasDirty) state.savedContent = getValue();
  else state.dirty = computeDirty();
  updateTitle();
  state.menu?.setSource(state.mode === "sv");
  renderOutline();
  state.vditor.focus();
}

function applyTheme() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  state.vditor?.setTheme(dark ? "dark" : "classic", dark ? "dark" : "light", dark ? "github-dark" : "github");
  // 창 제목 표시줄과 메뉴줄 색도 맞춘다.
  const pref = themePref();
  appWindow?.setTheme(pref === "system" ? null : pref).catch(() => {});
  state.menu?.setTheme(pref);
}

/* ---------------- 상태 표시 ---------------- */

function updateTitle() {
  const title = `${state.dirty ? "● " : ""}${docName()} - ${t("app")}${appVersion ? `  v${appVersion}` : ""}`;
  document.title = title;
  appWindow?.setTitle(title).catch(() => {});
  $("status-path").textContent = state.filePath ?? t("newDocStatus");
  $("status-path").title = state.filePath ?? "";
  $("status-dirty").textContent = state.dirty ? t("unsaved") : "";
  $("status-mode").textContent = state.mode === "ir" ? t("modeIR") : t("modeSource");
  highlightActive();
}

function updateCount(text = getValue()) {
  $("status-count").textContent = t("chars", { n: text.replace(/\s/g, "").length.toLocaleString() });
}

async function showError(err) {
  const msg = typeof err === "string" ? err : (err?.message ?? String(err));
  console.error(err);
  if (isTauri()) await message(msg, { title: t("app"), kind: "error" });
  else alert(msg);
}

/* ---------------- 파일 작업 ---------------- */

/** 저장되지 않은 변경이 있으면 묻는다. 계속 진행해도 되면 true. */
async function confirmDiscard() {
  if (!refreshDirty()) return true;
  const SAVE = t("btnSave");
  const DISCARD = t("btnDiscard");
  const answer = await message(t("confirmSave", { name: docName() }), {
    title: t("app"),
    kind: "warning",
    buttons: { yes: SAVE, no: DISCARD, cancel: t("btnCancel") },
  });
  if (answer === SAVE || answer === "Yes") return await saveFile();
  if (answer === DISCARD || answer === "No") return true;
  return false;
}

/** 동시에 대화상자가 여러 개 뜨지 않도록 한 번에 하나의 작업만 실행한다. */
function exclusive(fn) {
  return async (...args) => {
    if (state.busy) return;
    state.busy = true;
    try {
      return await fn(...args);
    } catch (err) {
      await showError(err);
    } finally {
      state.busy = false;
    }
  };
}

/** 새 문서는 새 창으로 연다. 각 창은 독립된 편집기다. */
async function newDocument() {
  if (!isTauri()) {
    window.open(location.href, "_blank");
    return;
  }
  const size = await appWindow.innerSize().then((s) => s.toLogical(window.devicePixelRatio)).catch(() => null);
  const win = new WebviewWindow(`doc-${Date.now()}`, {
    url: "index.html",
    title: t("app"),
    width: size?.width ?? 825,
    height: size?.height ?? 760,
    minWidth: 480,
    minHeight: 320,
  });
  win.once("tauri://error", (e) => showError(t("newWindowError", { e: e.payload })));
}

/** PDF 는 편집하지 않고 새 창에서 WebView2 의 PDF 보기로 연다. */
async function openPdf(path) {
  const size = await appWindow.innerSize().then((s) => s.toLogical(window.devicePixelRatio)).catch(() => null);
  const win = new WebviewWindow(`pdf-${Date.now()}`, {
    url: convertFileSrc(path),
    title: `${basename(path)} - ${t("app")}`,
    width: size?.width ?? 825,
    height: size?.height ?? 760,
    minWidth: 480,
    minHeight: 320,
  });
  win.once("tauri://error", (e) => showError(t("newWindowError", { e: e.payload })));
}

async function loadFile(path) {
  const content = await invoke("read_file", { path });
  state.filePath = path;
  setContent(content);
  // Typora 처럼 연 파일이 있는 폴더를 사이드바에 보여 준다. (이미 열린 폴더 안의 파일이면 그대로)
  if (!isInside(path, state.folder)) await setFolder(dirname(path), false).catch(() => {});
}

/** path 가 folder 안에 있는지 (대소문자·구분자 무시) */
function isInside(path, folder) {
  if (!path || !folder) return false;
  const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return norm(path).startsWith(`${norm(folder)}/`);
}

async function openFile() {
  const path = await openDialog({
    multiple: false,
    directory: false,
    filters: openFilters(),
    defaultPath: state.filePath ? dirname(state.filePath) : (state.folder ?? undefined),
  });
  if (!path) return;
  if (PDF_EXT.test(path)) return await openPdf(path);
  if (!(await confirmDiscard())) return;
  await loadFile(path);
}

async function openPath(path) {
  if (path === state.filePath) return;
  if (!(await confirmDiscard())) return;
  await loadFile(path);
}

async function writeTo(path) {
  const value = getValue();
  const content = documentText();
  await invoke("write_file", { path, content });
  state.filePath = path;
  state.savedContent = value;
  state.savedRaw = content;
  state.dirty = computeDirty();
  updateTitle();
}

async function saveFile() {
  if (!state.filePath) return await saveFileAs();
  await writeTo(state.filePath);
  return true;
}

/** 저장하지 않은 문서의 기본 파일 이름: 본문 첫 문장(없으면 "제목 없음"). */
function suggestedName() {
  let fence = null;
  for (const raw of getValue().split(/\r?\n/)) {
    const mark = raw.match(/^\s*(```|~~~|\$\$)/)?.[1];
    if (mark && (!fence || fence === mark)) { fence = fence ? null : mark; continue; }
    if (fence || /^\s*(<|\|)/.test(raw)) continue;
    const text = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*(#{1,6}|>+|[-*+]|\d+[.)])\s*/, "")
      .replace(/^\[[ xX]\]\s*/, "")
      .replace(/[*_~`=]+/g, "")
      .replace(/[\\/:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || /^[-=]+$/.test(text)) continue;
    const sentence = text.split(/(?<=[.!?。])\s/)[0];
    return sentence.slice(0, 50).replace(/[. ]+$/, "") || t("untitled");
  }
  return t("untitled");
}

async function saveFileAs() {
  const base = state.filePath ? dirname(state.filePath) : state.folder;
  const name = state.filePath ? basename(state.filePath) : `${suggestedName()}.md`;
  let path = await saveDialog({
    filters: mdFilters(),
    defaultPath: base ? `${base}${base.includes("\\") ? "\\" : "/"}${name}` : name,
  });
  if (!path) return false;
  if (!/\.[^\\/.]+$/.test(path)) path += ".md";
  await writeTo(path);
  if (state.folder && path.startsWith(state.folder)) await refreshTree();
  return true;
}

/* ---------------- 인쇄 ---------------- */

/**
 * 편집 화면 대신 문서 내용만 밝은 테마로 렌더링해서 인쇄한다.
 * (코드 강조, 수식, 다이어그램 포함)
 */
async function printDocument() {
  const markdown = getValue();
  if (markdown.trim() === "") {
    await message(t("nothingToPrint"), { title: t("app"), kind: "info" });
    return;
  }
  await renderPrintArea(markdown);
  // 머리글에 찍히는 제목은 파일 이름만 쓴다.
  document.title = docName();
  document.body.classList.add("printing");
  window.print();
}

/** 문서를 인쇄·내보내기용(밝은 테마)으로 #print-area 에 그린다. */
async function renderPrintArea(markdown) {
  const area = $("print-area");
  await new Promise((resolve) => {
    Vditor.preview(area, markdown, {
      cdn: VDITOR_CDN,
      lang: "ko_KR",
      mode: "light",
      theme: { current: "light", path: `${VDITOR_CDN}/dist/css/content-theme` },
      hljs: { style: "github", lineNumber: false },
      markdown: { toc: true, mark: true, footnotes: true, autoSpace: false },
      math: { engine: "KaTeX" },
      after: resolve,
    });
  });
  // 코드 강조·수식 스크립트와 이미지가 그려질 시간을 준다.
  await Promise.all([
    document.fonts?.ready,
    ...[...area.querySelectorAll("img")].map((img) =>
      img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })),
    new Promise((r) => setTimeout(r, 500)),
  ]);
  return area;
}

/* ---------------- 내보내기 ---------------- */

const EXPORT_EXT = { pdf: "pdf", html: "html", image: "png", docx: "docx", rtf: "rtf", txt: "txt" };

/** 파일 → 내보내기. 문서와 같은 폴더·같은 이름을 기본값으로 묻는다. */
async function exportDocument(kind) {
  const spec = { ext: EXPORT_EXT[kind], label: t(`export.${kind}`) };
  const markdown = getValue();
  if (markdown.trim() === "") {
    await message(t("nothingToExport"), { title: t("app"), kind: "info" });
    return;
  }
  const name = `${state.filePath ? docName().replace(/\.[^.]+$/, "") : suggestedName()}.${spec.ext}`;
  const base = state.filePath ? dirname(state.filePath) : state.folder;
  let path = await saveDialog({
    filters: [{ name: spec.label, extensions: [spec.ext] }],
    defaultPath: base ? `${base}${base.includes("\\") ? "\\" : "/"}${name}` : name,
  });
  if (!path) return;
  if (!path.toLowerCase().endsWith(`.${spec.ext}`)) path += `.${spec.ext}`;

  $("status-dirty").textContent = t("exporting", { label: spec.label });
  try {
    if (kind === "docx" || kind === "rtf" || kind === "txt") {
      const body = await markdownToDom(Vditor, markdown, VDITOR_CDN);
      if (kind === "docx") await invoke("write_binary", { path, data: await buildDocx(body, localImagePath) });
      else if (kind === "rtf") await invoke("write_file", { path, content: await buildRtf(body, localImagePath) });
      else await invoke("write_file", { path, content: buildText(body) });
    } else {
      const area = await renderPrintArea(markdown);
      try {
        if (kind === "pdf") {
          await invoke("export_pdf", { path });
        } else if (kind === "html") {
          await invoke("write_file", { path, content: await buildHtml(area, docName(), localImagePath) });
        } else {
          area.classList.add("exporting");
          await new Promise((r) => requestAnimationFrame(r));
          await invoke("write_binary", { path, data: await buildPng(area) });
        }
      } finally {
        area.classList.remove("exporting");
        finishPrint();
      }
    }
  } finally {
    updateTitle();
  }
  await message(t("exported", { path }), { title: t("app"), kind: "info" });
}

function finishPrint() {
  document.body.classList.remove("printing");
  $("print-area").textContent = "";
  // 인쇄용 밝은 테마로 바뀐 내용·코드 테마를 화면 테마로 되돌린다.
  applyTheme();
  updateTitle();
}

/* ---------------- 개요(목차) ---------------- */

/** 편집기 화면에서 제목 요소를 찾는다. (IR 모드는 h1~h6, 원문 모드는 '#' 표시가 있는 줄) */
function findHeadings() {
  const root = state.vditor?.vditor?.element;
  if (!root) return [];
  if (state.mode === "sv") {
    return [...root.querySelectorAll('.vditor-sv [data-type="heading-marker"]')].map((marker) => {
      const line = marker.parentElement;
      const copy = line.cloneNode(true);
      copy.querySelectorAll('[class*="vditor-sv__marker"]').forEach((m) => m.remove());
      const level = (marker.textContent.match(/#/g) || []).length || 1;
      return { el: line, level, text: copy.textContent.trim() };
    });
  }
  return [...root.querySelectorAll(".vditor-ir .vditor-reset :is(h1, h2, h3, h4, h5, h6)")]
    .filter((h) => !h.closest(".vditor-ir__preview"))
    .map((h) => {
      const copy = h.cloneNode(true);
      copy.querySelectorAll(".vditor-ir__marker").forEach((m) => m.remove());
      return { el: h, level: Number(h.tagName[1]), text: copy.textContent.trim() };
    });
}

let outlineHeadings = [];
let outlineTimer = 0;

function scheduleOutline() {
  clearTimeout(outlineTimer);
  outlineTimer = setTimeout(renderOutline, 300);
}

function renderOutline() {
  if ($("panel-outline").hidden) return;
  outlineHeadings = findHeadings().filter((h) => h.text);
  const box = $("outline");
  box.textContent = "";
  if (outlineHeadings.length === 0) {
    box.innerHTML = `<div class="outline-empty">${t("outlineEmpty")}</div>`;
    return;
  }
  const top = Math.min(...outlineHeadings.map((h) => h.level));
  outlineHeadings.forEach((h, i) => {
    const item = document.createElement("div");
    item.className = "outline-item";
    item.classList.toggle("top", h.level === top);
    item.style.paddingLeft = `${12 + (h.level - top) * 16}px`;
    item.dataset.index = String(i);
    item.title = h.text;
    item.textContent = h.text;
    box.appendChild(item);
  });
}

/** 개요에서 고른 제목으로 편집기를 스크롤한다. */
function goToHeading(index) {
  const h = outlineHeadings[index];
  if (!h || !h.el.isConnected) {
    renderOutline();
    return;
  }
  h.el.scrollIntoView({ block: "start" });
}

function showSidebarPanel(panel) {
  const name = panel === "outline" ? "outline" : "files";
  for (const tab of document.querySelectorAll(".sidebar-tab")) {
    tab.classList.toggle("active", tab.dataset.panel === name);
  }
  $("panel-files").hidden = name !== "files";
  $("panel-outline").hidden = name !== "outline";
  storageSet(SIDEBAR_PANEL_KEY, name === "files" ? null : name);
  if (name === "outline") renderOutline();
}

/* ---------------- 사이드바 ---------------- */

async function openFolder() {
  const dir = await openDialog({ directory: true, multiple: false, defaultPath: state.folder ?? undefined });
  if (dir) await setFolder(dir);
}

async function setFolder(dir, reveal = true) {
  const tree = await invoke("list_md_tree", { root: dir });
  if (state.folder !== dir) state.expanded.clear();
  state.folder = dir;
  renderTree(tree);
  if (reveal) {
    setSidebarHidden(false);
    showSidebarPanel("files");
  }
}

async function refreshTree() {
  if (!state.folder) return;
  try {
    renderTree(await invoke("list_md_tree", { root: state.folder }));
  } catch {
    // 폴더가 사라졌으면 사이드바를 비운다.
    state.folder = null;
    renderTree(null);
  }
}

function renderTree(root) {
  state.treeRoot = root; // 언어를 바꿀 때 다시 그리기 위해 남겨 둔다
  const treeEl = $("tree");
  const footer = $("folder-footer");
  treeEl.innerHTML = "";
  if (!root) {
    footer.textContent = t("openFolderButton");
    footer.title = t("openFolderTip");
    treeEl.innerHTML = `<div class="tree-empty">${t("noFolder")}</div>`;
    return;
  }
  // 아래쪽 폴더 이름을 누르면 다른 폴더를 연다.
  footer.textContent = `📁 ${root.name}`;
  footer.title = t("folderTip", { path: root.path });
  if (root.children.length === 0) {
    treeEl.innerHTML = `<div class="tree-empty"><p>${t("noMarkdown")}</p></div>`;
    return;
  }
  treeEl.appendChild(buildList(root.children, 0));
  highlightActive();
}

function buildList(nodes, depth) {
  const ul = document.createElement("ul");
  for (const node of nodes) {
    const li = document.createElement("li");
    const item = document.createElement("div");
    item.className = "tree-item";
    item.style.paddingLeft = `${8 + depth * 14}px`;
    item.title = node.path;
    item.dataset.path = node.path;

    const caret = document.createElement("span");
    caret.className = "caret";
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = node.isDir ? node.name : node.name.replace(MD_EXT, "");
    item.append(caret, label);
    li.appendChild(item);

    if (node.isDir) {
      caret.textContent = "▸";
      li.className = "tree-dir";
      if (!state.expanded.has(node.path)) li.classList.add("collapsed");
      item.dataset.kind = "dir";
      li.appendChild(buildList(node.children, depth + 1));
    } else {
      caret.textContent = "";
      item.dataset.kind = "file";
    }
    ul.appendChild(li);
  }
  return ul;
}

function highlightActive() {
  for (const el of document.querySelectorAll(".tree-item.active")) el.classList.remove("active");
  if (!state.filePath) return;
  for (const el of document.querySelectorAll('.tree-item[data-kind="file"]')) {
    if (el.dataset.path === state.filePath) el.classList.add("active");
  }
}

function setSidebarHidden(hidden) {
  $("app").classList.toggle("sidebar-hidden", hidden);
  storageSet(SIDEBAR_KEY, hidden ? "1" : null);
  state.menu?.setSidebar(!hidden);
}

function setSidebarWidth(width, persist = true) {
  const w = Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)));
  document.documentElement.style.setProperty("--sidebar-width", `${w}px`);
  if (persist) storageSet(SIDEBAR_WIDTH_KEY, w === SIDEBAR_DEFAULT_WIDTH ? null : String(w));
}

function bindSidebarResizer() {
  const handle = $("sidebar-resizer");
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    $("app").classList.add("resizing");
    const left = $("sidebar").getBoundingClientRect().left;
    const onMove = (ev) => setSidebarWidth(ev.clientX - left, false);
    const onUp = (ev) => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      $("app").classList.remove("resizing");
      setSidebarWidth(ev.clientX - left);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  });
  handle.addEventListener("dblclick", () => setSidebarWidth(SIDEBAR_DEFAULT_WIDTH));
}

function toggleSidebar() {
  setSidebarHidden(!$("app").classList.contains("sidebar-hidden"));
}

/* ---------------- 본문 · 서식 ---------------- */

/** 문서 폴더 기준 상대 경로 (드라이브가 다르면 절대 경로) */
function relativePath(fromDir, toFile) {
  const a = fromDir.replace(/\\/g, "/").split("/").filter(Boolean);
  const b = toFile.replace(/\\/g, "/").split("/").filter(Boolean);
  if (!a.length || !b.length || a[0].toLowerCase() !== b[0].toLowerCase()) return toFile.replace(/\\/g, "/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i].toLowerCase() === b[i].toLowerCase()) i++;
  return [...Array(a.length - i).fill(".."), ...b.slice(i)].join("/");
}

async function insertImage() {
  const file = await openDialog({
    multiple: false,
    directory: false,
    filters: [{ name: t("images"), extensions: IMAGE_EXTS }],
    defaultPath: state.filePath ? dirname(state.filePath) : (state.folder ?? undefined),
  });
  if (!file) return;
  insertImages([file]);
}

/** 이미지 파일들을 커서 위치에 넣는다. */
function insertImages(files) {
  const md = files.map((file) => {
    // 문서 폴더 안의 이미지는 상대 경로, 그 밖은 절대 경로 (Typora 와 같게)
    const path = state.filePath && isInside(file, dirname(state.filePath))
      ? relativePath(dirname(state.filePath), file)
      : file.replace(/\\/g, "/");
    const alt = basename(file).replace(/\.[^.]+$/, "");
    return `![${alt}](${path.replace(/ /g, "%20")})`;
  });
  state.vditor.focus();
  state.vditor.insertValue(md.join("\n\n"));
  scheduleInputCheck();
}

/* ---------------- 로컬 이미지 표시 ---------------- */

/** 마크다운의 이미지 경로를 실제 파일 경로로 바꾼다. 로컬 파일이 아니면 null. */
function localImagePath(src) {
  if (!src || /^(https?|data|blob|asset):/i.test(src) || src.startsWith("//")) return null;
  let path;
  try {
    path = decodeURI(src.replace(/^file:\/\/\/?/i, ""));
  } catch {
    path = src;
  }
  path = path.replace(/\\/g, "/");
  if (/^[a-zA-Z]:\//.test(path)) return path; // C:/... 절대 경로
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("/") || !state.filePath) return null;
  const parts = dirname(state.filePath).replace(/\\/g, "/").split("/");
  for (const seg of path.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/**
 * 웹뷰는 로컬 파일을 직접 못 읽으므로 화면에 그릴 때만 img 주소를 asset 주소로 바꾼다.
 * (저장되는 마크다운은 Vditor 가 원래 경로를 쓰므로 바뀌지 않는다)
 */
function fixLocalImage(img) {
  const src = img.getAttribute("src");
  if (!src || src === img.dataset.shown) return;
  const path = localImagePath(src);
  if (!path) return;
  const url = convertFileSrc(path);
  img.dataset.src0 = src; // 내보내기(HTML)에서 원래 경로를 쓰기 위해 남겨 둔다
  img.dataset.shown = url;
  img.setAttribute("src", url);
}

function watchLocalImages() {
  if (!isTauri()) return;
  const fixAll = (root) => {
    if (root.tagName === "IMG") fixLocalImage(root);
    else root.querySelectorAll?.("img").forEach(fixLocalImage);
  };
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "attributes") fixLocalImage(r.target);
      else r.addedNodes.forEach((n) => n.nodeType === 1 && fixAll(n));
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
  fixAll(document.body);
}

/** 끌어다 놓은 위치로 커서를 옮긴다. (편집기 안일 때만) */
function placeCaretAt(position) {
  if (!position) return;
  const ratio = window.devicePixelRatio || 1;
  const range = document.caretRangeFromPoint?.(position.x / ratio, position.y / ratio);
  const editor = state.vditor?.vditor?.element;
  if (!range || !editor?.contains(range.startContainer)) return;
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/** 본문·서식 명령. 편집기에 포커스를 돌려준 뒤 적용한다. */
function format(fn) {
  return () => {
    if (!state.vditor) return;
    state.vditor.focus();
    fn(state.vditor);
    scheduleInputCheck();
  };
}

const formats = {
  heading: (level) => format((v) => applyHeading(v, level))(),
  table: format((v) => applyToolbar(v, "table")),
  codeBlock: format((v) => applyToolbar(v, "code")),
  mathBlock: format((v) => insertBlock(v, "$$\n\n$$")),
  quote: format((v) => applyToolbar(v, "quote")),
  orderedList: format((v) => applyToolbar(v, "ordered-list")),
  bulletList: format((v) => applyToolbar(v, "list")),
  taskList: format((v) => applyToolbar(v, "check")),
  hr: format((v) => applyToolbar(v, "line")),
  bold: format((v) => applyToolbar(v, "bold")),
  italic: format((v) => applyToolbar(v, "italic")),
  underline: format((v) => wrapSelection(v, "<u>", "</u>")),
  strike: format((v) => applyToolbar(v, "strike")),
  inlineCode: format((v) => applyToolbar(v, "inline-code")),
  link: format((v) => applyToolbar(v, "link")),
  image: () => exclusive(insertImage)(),
};

/* ---------------- 보기 · 도움말 ---------------- */

async function toggleFullscreen() {
  if (!appWindow) {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
    return;
  }
  await appWindow.setFullscreen(!(await appWindow.isFullscreen()));
}

async function showShortcuts() {
  await message(t("shortcuts"), { title: t("shortcutsTitle"), kind: "info" });
}

async function showAbout() {
  const version = await getVersion().catch(() => "");
  await message(t("about", { version }), { title: t("aboutTitle"), kind: "info" });
}

/* ---------------- 메뉴 · 언어 ---------------- */

/** 창 메뉴줄을 (다시) 만든다. 언어를 바꿀 때도 부른다. */
async function buildMenu() {
  if (!appWindow) return;
  try {
    state.menu = await installMenu(appWindow, {
      newDocument: () => actions.newDocument(),
      openFile: () => actions.openFile(),
      openFolder: () => actions.openFolder(),
      save: () => actions.save(),
      saveAs: () => actions.saveAs(),
      print: () => actions.print(),
      exportAs: (kind) => actions.exportAs(kind),
      close: () => appWindow.close(),
      toggleSidebar: () => actions.toggleSidebar(),
      toggleMode: () => actions.toggleMode(),
      refreshTree: () => refreshTree(),
      toggleFullscreen: () => actions.toggleFullscreen(),
      setTheme: (pref) => setTheme(pref),
      setLanguage: (lang) => actions.setLanguage(lang),
      showShortcuts: () => exclusive(showShortcuts)(),
      showAbout: () => exclusive(showAbout)(),
      ...formats,
    }, {
      sidebar: !$("app").classList.contains("sidebar-hidden"),
      source: state.mode === "sv",
      theme: themePref(),
      lang: getLang(),
    });
  } catch (err) {
    console.error("menu", err);
  }
}

/** index.html 에 고정된 글자들 (data-i18n, data-i18n-title) */
function applyStaticTexts() {
  document.documentElement.lang = getLang();
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-title]")) el.title = t(el.dataset.i18nTitle);
}

/** 보기 → 언어. 고른 언어를 저장하고 이 창에 적용한다. (다른 창은 storage 이벤트로 따라온다) */
async function setLanguage(lang) {
  if (lang === getLang()) {
    await buildMenu(); // 체크 표시만 맞춘다
    return;
  }
  setLang(lang);
  await applyLanguage();
}

/** 현재 언어로 화면 전체를 다시 쓴다. 편집기는 내용과 '저장 안 됨' 상태를 유지한 채 다시 만든다. */
async function applyLanguage() {
  applyStaticTexts();
  await buildMenu();
  applyTheme();
  tableTools?.relabel();
  if (state.vditor) {
    const value = getValue();
    const wasDirty = state.dirty;
    await createEditor(value);
    if (!wasDirty) state.savedContent = getValue();
    else state.dirty = computeDirty();
  }
  renderTree(state.treeRoot ?? null);
  renderOutline();
  updateTitle();
  updateCount();
}

/* ---------------- 이벤트 ---------------- */

const actions = {
  newDocument: exclusive(newDocument),
  openFile: exclusive(openFile),
  openFolder: exclusive(openFolder),
  openPath: exclusive(openPath),
  save: exclusive(saveFile),
  saveAs: exclusive(saveFileAs),
  toggleMode: exclusive(toggleMode),
  print: exclusive(printDocument),
  exportAs: exclusive(exportDocument),
  toggleSidebar,
  toggleFullscreen,
  setLanguage: exclusive(setLanguage),
};

function openMenu(key) {
  if (isTauri()) invoke("open_menu", { key }).catch(() => {});
}

// 왼쪽 Alt 를 눌렀다 떼기만 하면 메뉴줄을 활성화한다(Windows 기본 동작과 같게).
// 오른쪽 Alt 는 한/영 키로 쓰이므로 제외한다.
let altAlone = false;

function onKeyUp(e) {
  if (e.code === "AltLeft" && altAlone) {
    altAlone = false;
    e.preventDefault();
    openMenu("");
  }
}

/** 본문·서식 단축키 (Typora 와 같게). Ctrl 이 눌린 상태에서 부른다. */
function formatShortcut(e) {
  const digit = /^Digit([0-6])$/.exec(e.code);
  if (digit && !e.shiftKey) return () => formats.heading(Number(digit[1]));
  if (e.shiftKey) {
    switch (e.code) {
      case "KeyK": return formats.codeBlock;
      case "KeyM": return formats.mathBlock;
      case "KeyQ": return formats.quote;
      case "BracketLeft": return formats.orderedList;
      case "BracketRight": return formats.bulletList;
      case "Backquote": return formats.inlineCode;
      case "KeyI": return formats.image;
      default: return null;
    }
  }
  switch (e.code) {
    case "KeyT": return formats.table;
    case "KeyB": return formats.bold;
    case "KeyI": return formats.italic;
    case "KeyU": return formats.underline;
    case "KeyK": return formats.link;
    default: return null;
  }
}

let tableTools = null;

function onKeyDown(e) {
  if (tableTools?.handleKey(e)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  altAlone = e.code === "AltLeft" && !e.repeat && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && MENU_KEYS[e.code]) {
    e.preventDefault();
    e.stopPropagation();
    openMenu(MENU_KEYS[e.code]);
    return;
  }
  if (e.key === "F11" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    actions.toggleFullscreen();
    return;
  }
  // 취소선: Alt+Shift+5 (Typora 와 같음)
  if (e.altKey && e.shiftKey && !e.ctrlKey && e.code === "Digit5") {
    e.preventDefault();
    e.stopPropagation();
    formats.strike();
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const fmt = formatShortcut(e);
  if (fmt) {
    e.preventDefault();
    e.stopPropagation();
    fmt();
    return;
  }
  let action = null;
  switch (e.code) {
    case "KeyN":
      if (!e.shiftKey) action = actions.newDocument;
      break;
    case "KeyO":
      action = e.shiftKey ? actions.openFolder : actions.openFile;
      break;
    case "KeyS":
      action = e.shiftKey ? actions.saveAs : actions.save;
      break;
    case "KeyP":
      if (!e.shiftKey) action = actions.print;
      break;
    case "Slash":
      action = actions.toggleMode;
      break;
    case "Backslash":
    case "IntlYen":
      action = actions.toggleSidebar;
      break;
  }
  if (!action && e.key === "/") action = actions.toggleMode;
  if (!action && (e.key === "\\" || e.key === "₩")) action = actions.toggleSidebar;
  if (!action) return;
  // Vditor 의 단축키보다 먼저 처리한다(capture 단계).
  e.preventDefault();
  e.stopPropagation();
  action();
}

function bindEvents() {
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", () => { altAlone = false; });
  for (const tab of document.querySelectorAll(".sidebar-tab")) {
    tab.addEventListener("click", () => showSidebarPanel(tab.dataset.panel));
  }
  $("outline").addEventListener("click", (e) => {
    const item = e.target.closest(".outline-item");
    if (item) goToHeading(Number(item.dataset.index));
  });
  window.addEventListener("keydown", onKeyDown, true);
  darkQuery.addEventListener("change", () => themePref() === "system" && applyTheme());
  // 다른 창에서 테마를 바꾸면 이 창도 따라간다.
  window.addEventListener("storage", (e) => {
    if (e.key === THEME_KEY) applyTheme();
    // 다른 창에서 언어를 바꾸면 이 창도 따라간다.
    if (e.key === LANG_KEY && reloadLang()) applyLanguage();
  });
  window.addEventListener("focus", () => refreshTree());
  $("vditor").addEventListener("input", scheduleInputCheck);
  $("vditor").addEventListener("compositionend", scheduleInputCheck);

  $("folder-footer").addEventListener("click", () => actions.openFolder());
  window.addEventListener("afterprint", finishPrint);
  $("status-mode").addEventListener("click", () => actions.toggleMode());

  $("tree").addEventListener("click", (e) => {
    if (e.target.closest('[data-action="open-folder"]')) {
      actions.openFolder();
      return;
    }
    const item = e.target.closest(".tree-item");
    if (!item) return;
    if (item.dataset.kind === "dir") {
      const li = item.parentElement;
      li.classList.toggle("collapsed");
      if (li.classList.contains("collapsed")) state.expanded.delete(item.dataset.path);
      else state.expanded.add(item.dataset.path);
    } else {
      actions.openPath(item.dataset.path);
    }
  });

  if (!appWindow) {
    window.addEventListener("beforeunload", (e) => {
      if (refreshDirty()) e.preventDefault();
    });
    return;
  }

  // 창을 닫기 전에 저장 여부를 확인한다.
  appWindow.onCloseRequested(async (event) => {
    if (!refreshDirty()) return;
    event.preventDefault();
    if (state.busy) return;
    state.busy = true;
    try {
      if (await confirmDiscard()) {
        state.dirty = false;
        await appWindow.destroy();
      }
    } catch (err) {
      await showError(err);
    } finally {
      state.busy = false;
    }
  });

  // 끌어다 놓기: 이미지는 놓은 위치에 삽입, .md 는 열기, .pdf 는 새 창으로 보기, 폴더는 사이드바에 열기. 그 밖의 파일은 무시.
  getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type !== "drop") return;
    const paths = event.payload.paths ?? [];
    const images = paths.filter((p) => IMAGE_EXT.test(p));
    if (images.length) {
      placeCaretAt(event.payload.position);
      insertImages(images);
      return;
    }
    const md = paths.find((p) => MD_EXT.test(p));
    if (md) {
      actions.openPath(md);
      return;
    }
    const pdf = paths.find((p) => PDF_EXT.test(p));
    if (pdf) {
      openPdf(pdf).catch(showError);
      return;
    }
    const dir = paths.find((p) => !/\.[^\\/.]+$/.test(p));
    if (dir) setFolder(dir).catch(() => {});
  });
}

async function init() {
  document.documentElement.dataset.theme = isDark() ? "dark" : "light";
  if (storageGet(SIDEBAR_KEY) === "1") setSidebarHidden(true);
  const savedWidth = Number(storageGet(SIDEBAR_WIDTH_KEY));
  if (savedWidth) setSidebarWidth(savedWidth, false);
  bindSidebarResizer();
  watchLocalImages();
  // 표 안에 커서가 있으면 표 위에 편집 도구를 띄운다.
  tableTools = installTableTools({ getVditor: () => state.vditor, onChange: () => scheduleInputCheck() });
  showSidebarPanel(storageGet(SIDEBAR_PANEL_KEY));
  bindEvents();
  applyStaticTexts();
  renderTree(null);
  if (appWindow) {
    appVersion = await getVersion().catch(() => "");
    await buildMenu();
    applyTheme();
  }
  await createEditor("");
  updateTitle();

  if (!isTauri()) return;

  // 탐색기에서 더블클릭한 파일은 처음 뜨는 메인 창에서만 연다.
  const startupFile = appWindow.label === "main" ? await invoke("get_startup_file").catch(() => null) : null;
  // 사이드바에는 연 파일의 폴더만 보여 준다. (loadFile 이 설정)
  if (startupFile) {
    try {
      if (PDF_EXT.test(startupFile)) await openPdf(startupFile);
      else await loadFile(startupFile);
    } catch (err) {
      await showError(err);
    }
  }
  state.vditor.focus();
}

init();
