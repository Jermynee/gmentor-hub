import OBR from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm";

export { OBR };

export const PLUGIN_ID = "org.gmentor.hub";
export const ROOM_KEY = `${PLUGIN_ID}/store`;
export const ITEM_KEY = `${PLUGIN_ID}/binding`;
export const VIEWER_MODAL_ID = `${PLUGIN_ID}/viewer`;
export const VIEWER_POPOVER_ID = `${PLUGIN_ID}/viewer-dock`;
export const PICKER_MODAL_ID = `${PLUGIN_ID}/picker`;
export const LOCAL_STATE_KEY = "gmentor_hub_viewer_state_v1";
export const LOCAL_CHANNEL_NAME = "gmentor_hub_sync_v1";

export function relPath(fileWithQuery) {
  const u = new URL(fileWithQuery, window.location.href);
  return u.pathname + u.search + u.hash;
}

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultStore() {
  return {
    version: 1,
    folders: [
      { id: "fld_players", name: "Персонажи", gmOnly: false, collapsed: false },
      { id: "fld_allies", name: "Спутники и существа", gmOnly: false, collapsed: false },
      { id: "fld_npcs", name: "NPC и враги", gmOnly: true, collapsed: false },
    ],
    sheets: [],
    imageDefaults: {},
  };
}

export async function loadStore() {
  const meta = await OBR.room.getMetadata();
  const raw = meta?.[ROOM_KEY];
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.folders)) {
    return defaultStore();
  }
  return {
    version: 1,
    folders: Array.isArray(raw.folders) ? raw.folders : [],
    sheets: Array.isArray(raw.sheets) ? raw.sheets : [],
    imageDefaults: raw.imageDefaults && typeof raw.imageDefaults === "object" ? raw.imageDefaults : {},
  };
}

export async function saveStore(store) {
  await OBR.room.setMetadata({
    [ROOM_KEY]: {
      version: 1,
      folders: store.folders || [],
      sheets: store.sheets || [],
      imageDefaults: store.imageDefaults || {},
    },
  });
}

export function normalizeUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function isValidHttpUrl(raw) {
  try {
    const u = new URL(normalizeUrl(raw));
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function getFolderById(store, folderId) {
  return (store.folders || []).find((f) => f.id === folderId) || null;
}

export function getSheetById(store, sheetId) {
  return (store.sheets || []).find((s) => s.id === sheetId) || null;
}

export function canUserSeeSheet(sheet, store, isGM) {
  if (!sheet) return false;
  if (isGM) return true;
  const folder = getFolderById(store, sheet.folderId);
  return !(folder && folder.gmOnly);
}

/**
 * Two-level sheet resolution for an Owlbear token:
 * 1) Direct item.metadata binding (survives Duplicate & Copy/Paste across scenes)
 * 2) Room-level imageDefaults[item.image.url] (auto-binds fresh tokens from Dock on any scene)
 */
export function resolveSheetForItem(item, store) {
  if (!item || !store) return null;
  const directId = item.metadata?.[ITEM_KEY]?.sheetId;
  if (directId) {
    const directSheet = getSheetById(store, directId);
    if (directSheet) {
      return { sheet: directSheet, source: "token" };
    }
  }
  const imgUrl = item.image?.url;
  if (imgUrl && store.imageDefaults?.[imgUrl]) {
    const artSheet = getSheetById(store, store.imageDefaults[imgUrl]);
    if (artSheet) {
      return { sheet: artSheet, source: "art" };
    }
  }
  return null;
}

function defaultViewMode() {
  try {
    if (window.screen && window.screen.width < 820) return "fullscreen";
  } catch {
    // ignore
  }
  return "dock";
}

export function getViewerState() {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (!raw) {
      return { sheetIds: [], columns: 1, viewMode: defaultViewMode(), dockWidth: 520 };
    }
    const parsed = JSON.parse(raw);
    return {
      sheetIds: Array.isArray(parsed.sheetIds) ? parsed.sheetIds.filter(Boolean) : [],
      columns: Math.max(1, Math.min(3, Number(parsed.columns) || 1)),
      viewMode: parsed.viewMode === "fullscreen" || parsed.viewMode === "dock" ? parsed.viewMode : defaultViewMode(),
      dockWidth: Number(parsed.dockWidth) || 520,
    };
  } catch {
    return { sheetIds: [], columns: 1, viewMode: defaultViewMode(), dockWidth: 520 };
  }
}

export function setViewerState(patch) {
  const prev = getViewerState();
  const merged = { ...prev, ...patch };
  const clean = {
    sheetIds: Array.isArray(merged.sheetIds) ? [...new Set(merged.sheetIds)].slice(0, 3) : [],
    columns: Math.max(1, Math.min(3, Number(merged.columns) || 1)),
    viewMode: merged.viewMode === "fullscreen" ? "fullscreen" : "dock",
    dockWidth: Math.max(360, Math.min(960, Number(merged.dockWidth) || 520)),
  };
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  try {
    const bc = new BroadcastChannel(LOCAL_CHANNEL_NAME);
    bc.postMessage({ type: "state-updated", state: clean });
    bc.close();
  } catch {
    // BroadcastChannel optional
  }
  return clean;
}

export async function closeAllViewers() {
  await Promise.allSettled([
    OBR.modal.close(VIEWER_MODAL_ID),
    OBR.popover.close(VIEWER_POPOVER_ID),
  ]);
}

export async function openViewerSurface(mode, dockWidth = 520) {
  if (mode === "fullscreen") {
    await OBR.popover.close(VIEWER_POPOVER_ID).catch(() => {});
    await OBR.modal.open({
      id: VIEWER_MODAL_ID,
      url: relPath("viewer.html?mode=fullscreen"),
      fullScreen: true,
    });
  } else {
    await OBR.modal.close(VIEWER_MODAL_ID).catch(() => {});
    await OBR.popover.open({
      id: VIEWER_POPOVER_ID,
      url: relPath("viewer.html?mode=dock"),
      width: dockWidth,
      height: 820,
      anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
      transformOrigin: { horizontal: "RIGHT", vertical: "TOP" },
      disableClickAway: true,
      marginThreshold: 12,
    });
  }
}

export async function openSheetsInViewer(sheetIds, { addToExisting = false, mode = null } = {}) {
  const ids = (Array.isArray(sheetIds) ? sheetIds : [sheetIds]).filter(Boolean);
  if (!ids.length) return;

  const current = getViewerState();
  let nextIds = addToExisting ? [...current.sheetIds, ...ids] : ids;
  nextIds = [...new Set(nextIds)].slice(0, 3);

  // If user opens 2+ sheets at once (Split View), default to fullscreen unless dock was explicitly requested
  const targetMode = mode || (nextIds.length >= 2 ? "fullscreen" : current.viewMode);
  const nextCols = targetMode === "dock"
    ? 1
    : (nextIds.length >= 3 ? 3 : nextIds.length === 2 ? 2 : 1);

  const saved = setViewerState({
    sheetIds: nextIds,
    columns: nextCols,
    viewMode: targetMode,
  });

  await openViewerSurface(targetMode, saved.dockWidth);
}

export async function openPickerForItems(itemIds) {
  const cleanIds = (Array.isArray(itemIds) ? itemIds : [itemIds]).filter(Boolean);
  if (!cleanIds.length) return;
  const qs = encodeURIComponent(cleanIds.join(","));
  await OBR.modal.open({
    id: PICKER_MODAL_ID,
    url: relPath(`picker.html?items=${qs}`),
    width: 460,
    height: 580,
  });
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
