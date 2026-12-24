import type { MapDef, MapDefKey } from "../defs/mapDefs.ts";
import type { Collider } from "../utils/coldet.ts";
import type { MapRiverData } from "../utils/terrainGen.ts";
import type { Vec2 } from "../utils/v2.ts";
import { type AbstractMsg, type BitStream, Constants } from "./net.ts";
import { SEASONS } from "../defs/season.ts";
import { type Season } from "../defs/season.ts";

function serializeMapRiver(s: BitStream, data: MapRiverData) {
    s.writeUint8(data.width);
    s.writeUint8(data.looped ? 1 : 0);

    s.writeArray(data.points, 8, (pos) => {
        s.writeMapPos(pos);
    });

    s.writeBoolean(data.lakeRiverbankColor !== undefined);
    if (data.lakeRiverbankColor !== undefined) {
        s.writeUint32(data.lakeRiverbankColor);
    }
    s.writeBoolean(data.lakeWaterColor !== undefined);
    if (data.lakeWaterColor !== undefined) {
        s.writeUint32(data.lakeWaterColor);
    }
    s.writeBoolean(data.lakeWaterRippleColor !== undefined);
    if (data.lakeWaterRippleColor !== undefined) {
        s.writeUint32(data.lakeWaterRippleColor);
    }
}

function deserializeMapRiver(s: BitStream): MapRiverData {
    const river: MapRiverData = {
        width: s.readUint8(),
        looped: !!s.readUint8(),
        points: s.readArray(8, () => s.readMapPos()),
    };

    if (s.readBoolean()) {
        river.lakeRiverbankColor = s.readUint32();
    }
    if (s.readBoolean()) {
        river.lakeWaterColor = s.readUint32();
    }
    if (s.readBoolean()) {
        river.lakeWaterRippleColor = s.readUint32();
    }

    return river;
}

type Place = MapDef["mapGen"]["places"][number];

function serializeMapPlace(s: BitStream, place: Place) {
    s.writeString(place.name);
    s.writeVec(place.pos, 0, 0, 1, 1, 16);
}

function deserializeMapPlaces(s: BitStream): Place {
    return {
        name: s.readString(),
        pos: s.readVec(0, 0, 1, 1, 16),
    };
}

export interface GroundPatch {
    bound: Collider;
    color: number;
    roughness: number;
    offsetDist: number;
    order?: number;
    useAsMapShape?: boolean;
}

function serializeMapGroundPatch(s: BitStream, patch: GroundPatch) {
    s.writeCollider(patch.bound);
    s.writeUint32(patch.color);
    s.writeFloat32(patch.roughness);
    s.writeFloat32(patch.offsetDist);
    s.writeBits(patch.order!, 7);
    s.writeBoolean(patch.useAsMapShape!);
}

function deserializeMapGroundPatch(s: BitStream): GroundPatch {
    return {
        bound: s.readCollider(),
        color: s.readUint32(),
        roughness: s.readFloat32(),
        offsetDist: s.readFloat32(),
        order: s.readBits(7),
        useAsMapShape: s.readBoolean(),
    };
}

interface MapObj {
    pos: Vec2;
    scale: number;
    type: string;
    ori: number;
}

function serializeMapObj(s: BitStream, obj: MapObj) {
    s.writeMapPos(obj.pos);
    s.writeFloat(obj.scale, Constants.MapObjectMinScale, Constants.MapObjectMaxScale, 8);
    s.writeMapType(obj.type);
    s.writeBits(obj.ori, 2);

    s.writeAlignToNextByte();
}

function deserializeMapObj(s: BitStream): MapObj {
    const obj: MapObj = {
        pos: s.readMapPos(),
        scale: s.readFloat(Constants.MapObjectMinScale, Constants.MapObjectMaxScale, 8),
        type: s.readMapType(),
        ori: s.readBits(2),
    };

    s.readAlignToNextByte();
    return obj;
}

export class MapMsg implements AbstractMsg {
    mapName = "" as MapDefKey;
    /** Custom maps with the lobby's rules: the map whose gameMode/gameConfig apply ("" = mapName's own). */
    rulesMapName = "";
    /** Custom map colors over the biome's: index into CUSTOM_MAP_COLORS + 0xRRGGBB. */
    colors: Array<{ idx: number; color: number }> = [];
    season: Season | "" = "";
    seed = 0;
    width = 0;
    height = 0;
    shoreInset = 0;
    grassInset = 0;
    rivers: MapRiverData[] = [];
    places: Place[] = [];
    objects: MapObj[] = [];
    groundPatches: GroundPatch[] = [];

    serialize(s: BitStream) {
        /* STRIP_FROM_PROD_CLIENT:START */
        s.writeString(this.mapName, Constants.MapNameMaxLen);
        s.writeString(this.rulesMapName, Constants.MapNameMaxLen);
        s.writeArray(this.colors, 3, (c) => {
            s.writeBits(c.idx, 3);
            s.writeBits(c.color, 24);
        });
        s.writeUint8(this.season ? SEASONS.indexOf(this.season) + 1 : 0)
        s.writeUint32(this.seed);
        s.writeUint16(this.width);
        s.writeUint16(this.height);
        s.writeUint16(this.shoreInset);
        s.writeUint16(this.grassInset);

        s.writeArray(this.rivers, 8, (river) => {
            serializeMapRiver(s, river);
        });

        s.writeArray(this.places, 8, (place) => {
            serializeMapPlace(s, place);
        });

        s.writeArray(this.objects, 16, (obj) => {
            serializeMapObj(s, obj);
        });

        s.writeArray(this.groundPatches, 8, (obj) => {
            serializeMapGroundPatch(s, obj);
        });
        /* STRIP_FROM_PROD_CLIENT:END */
    }

    deserialize(s: BitStream) {
        this.mapName = s.readString(Constants.MapNameMaxLen) as MapDefKey;
        this.rulesMapName = s.readString(Constants.MapNameMaxLen);
        this.colors = s.readArray(3, () => ({ idx: s.readBits(3), color: s.readBits(24) }));
        this.season = SEASONS[s.readUint8() -1] ?? "";
        this.seed = s.readUint32();
        this.width = s.readUint16();
        this.height = s.readUint16();
        this.shoreInset = s.readUint16();
        this.grassInset = s.readUint16();

        this.rivers = s.readArray(8, () => {
            return deserializeMapRiver(s);
        });

        this.places = s.readArray(8, () => {
            return deserializeMapPlaces(s);
        });

        this.objects = s.readArray(16, () => {
            return deserializeMapObj(s);
        });

        this.groundPatches = s.readArray(8, () => {
            return deserializeMapGroundPatch(s);
        });
    }
}
