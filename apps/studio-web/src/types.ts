import type {
  DyePalette,
  ItemDef,
  ItemTopCategory,
  MonsterDef,
  WorldAssetDef,
  XpTableFile,
} from "@varendal/content-schema";
import type { DirectionName, ForgeStats, SpriteArchetypeId } from "@varendal/asset-forge";

export interface SupabaseStatus {
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  storageReady: boolean;
  projectId: string;
  url: string;
  counts?: {
    xpLevels: number;
    monsters: number;
    items: number;
    worldAssets?: number;
    characters: number;
  };
  error?: string;
}

export interface SpriteLibraryEntry {
  slug: string;
  archetypeId: SpriteArchetypeId;
  prompt: string;
  width: number;
  height: number;
  frameWidth?: number;
  frameHeight?: number;
  sheetCols?: number;
  sheetRows?: number;
  directions?: DirectionName[] | null;
  storageUrl?: string | null;
  relDir: string;
  previewDataUrl: string;
  files: string[];
  createdAt: string;
}

export interface AdminBootstrapData {
  dataSource: "supabase" | "local";
  supabaseStatus: SupabaseStatus;
  migrationSql: string;
  xpTable: XpTableFile;
  monsters: MonsterDef[];
  items: ItemDef[];
  worldAssets: WorldAssetDef[];
  dyes: DyePalette[];
  palette: { name: string; outline: string; colors: string[] };
  sprites: SpriteLibraryEntry[];
  hasEnvGeminiKey: boolean;
  styleAnchorDataUrl: string;
}

export interface ForgedOutput {
  forgedPngDataUrl: string;
  framesDataUrls: string[];
  sheetCols: number;
  sheetRows: number;
  directions: DirectionName[] | null;
  dyeMaskPngDataUrl: string | null;
  emissivePngDataUrl: string | null;
  structureBaseDataUrl: string | null;
  structureOverheadDataUrl: string | null;
  slicedTiles: Array<{ col: number; row: number; isEmpty: boolean; dataUrl: string }> | null;
  atlasJson: Record<string, unknown>;
  stats: ForgeStats;
}

export const NANO_BANANA_MODELS = [
  { id: "gemini-nano-banana-3", label: "Nano Banana 3 (Latest · Native Alpha)" },
  { id: "gemini-nano-banana-2.1", label: "Nano Banana 2.1" },
  { id: "gemini-3.1-flash-image-preview", label: "Nano Banana 2 (Flash Preview)" },
  { id: "gemini-3-pro-image-preview", label: "Nano Banana Pro" },
  { id: "gemini-2.5-flash-image", label: "Nano Banana (Fast)" },
] as const;

export const ITEM_TOP_CATEGORIES: Array<{
  id: ItemTopCategory;
  label: string;
  subtitle: string;
}> = [
  { id: "starting", label: "Starting Items", subtitle: "Items you begin with" },
  { id: "consumables", label: "Consumables", subtitle: "Potions, scrolls, food" },
  { id: "equipment", label: "Equipment", subtitle: "Armor, weapons, tools" },
  { id: "event_seasonal", label: "Event & Seasonal", subtitle: "Limited & past events" },
  { id: "materials", label: "Materials", subtitle: "Ores, drops, reagents" },
];

export function resolveAdminApiBase(): string {
  if (window.location.port === "5174") {
    return `${window.location.protocol}//${window.location.hostname}:3002`;
  }
  return "";
}

export function normalizeToPngDataUrl(dataUrl: string): Promise<string> {
  if (dataUrl.startsWith("data:image/png")) return Promise.resolve(dataUrl);
  return new Promise((resolveUrl, rejectUrl) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      resolveUrl(c.toDataURL("image/png"));
    };
    img.onerror = () => rejectUrl(new Error("Could not decode image file"));
    img.src = dataUrl;
  });
}

export function slugify(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "untitled"
  );
}
