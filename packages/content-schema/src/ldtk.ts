import { z } from "zod";

export const LdtkFieldInstanceSchema = z.object({
  __identifier: z.string(),
  __type: z.string(),
  __value: z.unknown(),
});

export const LdtkEntityInstanceSchema = z.object({
  __identifier: z.string(),
  iid: z.string(),
  px: z.tuple([z.number(), z.number()]),
  __grid: z.tuple([z.number(), z.number()]),
  width: z.number().optional().default(16),
  height: z.number().optional().default(16),
  fieldInstances: z.array(LdtkFieldInstanceSchema).default([]),
});

export const LdtkLayerInstanceSchema = z.object({
  __identifier: z.string(),
  __type: z.enum(["IntGrid", "Entities", "Tiles", "AutoLayer"]),
  __cWid: z.number().int().positive(),
  __cHei: z.number().int().positive(),
  __gridSize: z.number().int().positive(),
  intGridCsv: z.array(z.number().int()).default([]),
  entityInstances: z.array(LdtkEntityInstanceSchema).default([]),
});

export const LdtkLevelSchema = z.object({
  identifier: z.string(),
  iid: z.string(),
  worldX: z.number().int(),
  worldY: z.number().int(),
  worldDepth: z.number().int().optional(),
  pxWid: z.number().int().positive(),
  pxHei: z.number().int().positive(),
  bgColor: z.string().optional(),
  fieldInstances: z.array(LdtkFieldInstanceSchema).default([]),
  layerInstances: z.array(LdtkLayerInstanceSchema).default([]),
});

export const LdtkProjectSchema = z.object({
  jsonVersion: z.string(),
  worldLayout: z.string().default("Free"),
  defaultGridSize: z.number().int().positive().default(16),
  levels: z.array(LdtkLevelSchema).min(1),
});

export type LdtkFieldInstance = z.infer<typeof LdtkFieldInstanceSchema>;
export type LdtkEntityInstance = z.infer<typeof LdtkEntityInstanceSchema>;
export type LdtkLayerInstance = z.infer<typeof LdtkLayerInstanceSchema>;
export type LdtkLevel = z.infer<typeof LdtkLevelSchema>;
export type LdtkProject = z.infer<typeof LdtkProjectSchema>;
