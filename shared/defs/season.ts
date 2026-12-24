import { util } from "../utils/util.ts";
import type { MapDef } from "./mapDefs.ts";

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export function getSeason(date = new Date()): Season {
    const month = date.getUTCMonth();
    if (month >= 2 && month <= 4) return "spring";
    if (month >= 5 && month <= 7) return "summer";
    if (month >= 8 && month <= 10) return "autumn";
    return "winter"
}

export function applySeason(mapDef: MapDef, season: Season | "") {
    if (!season) return

    const biome = mapDef.seasonalBiomes?.[season];
    if (biome) util.mergeDeep<MapDef["biome"]>(mapDef.biome, biome);

    const spawns = mapDef.mapGen.seasonalReplacements?.[season];
    if (spawns) {
        mapDef.mapGen.spawnReplacements = [{ ...mapDef.mapGen.spawnReplacements[0], ...spawns }];
    }
/*
    const override = season && mapDef.seasonalBiomes?.[season];
    if (override) util.mergeDeep<MapDef["biome"]>(mapDef.biome, override);*/
}