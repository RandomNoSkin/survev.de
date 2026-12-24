import { type GameConfig, type MapId } from "../gameConfig.ts";
import type { DeepPartial } from "../utils/util.ts";
import type { Vec2 } from "../utils/v2.ts";
import type { RoleDef } from "./gameObjects/roleDefs.ts";
import { TwoVsTwo } from "./maps/2v2Defs.ts";
import { FourVsFour } from "./maps/4v4Defs.ts";
import type { SurfaceType } from "./mapObjectsTyping.ts";
import { Main } from "./maps/baseDefs.ts";
import { Beach } from "./maps/beachDefs.ts";
import { Birthday } from "./maps/birthdayDefs.ts";
import { Cobalt } from "./maps/cobaltDefs.ts";
import { Comp } from "./maps/compDefs.ts";
import { Scrims } from "./maps/scrimsDefs.ts";
import { CompDuo } from "./maps/compDuoDefs.ts";
import { CompSolo } from "./maps/compSoloDefs.ts";
import { Desert } from "./maps/desertDefs.ts";
import { Faction } from "./maps/factionDefs.ts";
import { FactionPotato } from "./maps/factionPotatoDefs.ts";
import { Halloween } from "./maps/halloweenDefs.ts";
import { GunGame } from "./maps/gunGameDefs.ts";
import { Domination } from "./maps/dominationDefs.ts";
import { Local } from "./maps/localDefs.ts";
import { MainSpring } from "./maps/mainSpringDefs.ts";
import { MainSummer } from "./maps/mainSummerDefs.ts";
import { Potato } from "./maps/potatoDefs.ts";
import { PotatoSpring } from "./maps/potatoSpringDefs.ts";
import { Savannah } from "./maps/savannahDefs.ts";
import { Snow } from "./maps/snowDefs.ts";
import { testFaction, testNormal } from "./maps/testDefs.ts";
import { Turkey } from "./maps/turkeyDefs.ts";
import { Woods } from "./maps/woodsDefs.ts";
import { WoodsSnow } from "./maps/woodsSnowDefs.ts";
import { WoodsSpring } from "./maps/woodsSpringDefs.ts";
import { WoodsSummer } from "./maps/woodsSummerDefs.ts";
import { type Season } from "./season.ts";

export type Atlas =
    | "loadout"
    /** Player sprites for composing outfit previews off the map (stats page). Never listed in a map's assets. */
    | "skins"
    | "shared"
    | "main"
    | "desert"
    | "faction"
    | "halloween"
    | "potato"
    | "snow"
    | "woods"
    | "cobalt"
    | "savannah"
    | "turkey"
    | "beach";

const _MapDefs = {
    main: Main,
    main_spring: MainSpring,
    main_summer: MainSummer,
    desert: Desert,
    faction: Faction,
    faction_potato: FactionPotato,
    halloween: Halloween,
    potato: Potato,
    potato_spring: PotatoSpring,
    snow: Snow,
    woods: Woods,
    woods_snow: WoodsSnow,
    woods_spring: WoodsSpring,
    woods_summer: WoodsSummer,
    savannah: Savannah,
    cobalt: Cobalt,
    turkey: Turkey,
    birthday: Birthday,
    beach: Beach,
    comp: Comp,
    local: Local,
    gungame: GunGame,
    domination: Domination,
    scrims: Scrims,
    two_vs_two: TwoVsTwo,
    four_vs_four: FourVsFour,
    comp_solo: CompSolo,
    comp_duo : CompDuo,

    /* STRIP_FROM_PROD_CLIENT:START */
    test_normal: testNormal,
    test_faction: testFaction,
    /* STRIP_FROM_PROD_CLIENT:END */
} satisfies Record<string, MapDef>;

export type MapDefKey = keyof typeof _MapDefs;

export const MapDefs = _MapDefs as Record<MapDefKey, MapDef>;

export interface MapDef {
    mapId: MapId;
    desc: {
        name: string;
        icon: string;
        buttonCss: string;
        buttonText?: string;
        backgroundImg: string;
    };
    assets: {
        audio: Array<{
            name: string;
            channel: string;
        }>;
        atlases: Atlas[];
    };
    biome: {
        colors: {
            background: number;
            water: number;
            waterRipple: number;
            beach: number;
            riverbank: number;
            lakeWater?: number;
            lakeWaterRipple?: number;
            lakeRiverbank?: number;
            grass: number;
            underground: number;
            playerSubmerge: number;
            playerGhillie: number;
        };
        valueAdjust: number;
        sound: {
            riverShore: SurfaceType;
        };
        particles: {
            camera: string;
        };
        ambience: {
            music: string;
            wind: string;
            river: string;
            waves: string;
        };
        tracerColors: DeepPartial<typeof GameConfig["tracerColors"]>;
        airdrop: {
            planeImg: string;
            planeSound: string;
            airdropImg: string;
            // optional override for supply drops (falls from a SupplyDrop plane)
            supplyImg?: string;
        };
    };
    seasonalBiomes?: Partial<Record<Season, DeepPartial<MapDef["biome"]>>>;
    gameMode: {
        maxPlayers: number;
        killLeaderEnabled: boolean;
        
        freezeTime?: number,
        joinTime?: number, // time until players can move after game start
        airdropMinDistance?: number, // minimum distance between airdrops

        unlimitedAdren?: boolean; //if true, players will not lose adrenaline and start with max adrenaline || default false
        pickup?: boolean; //true to allow players to pick up items from the ground || default true
        indicator?: boolean; //true to show all players on the map || default false
        betterStats?: boolean; //true to show every players stats || default false
        canDespawn?: boolean; //if set to true players can despawn for a short time after spawning || default: true

        betterMapGen?: boolean; //if set to true, will do MinDistances between POIs || default: false

        // spawn related settings
        //spawning can now be changed per map
        betterSpawn?: boolean; //use our better spawn algorithm (only for 2 team matches) | default: false
        edgeBuffer?: number, // distance to maps border (to prevent pakistani spawns) | default: 150
        centerNoSpawnRadius?: number, // no spawn zone in the center of the map | default: 170
        minSpawnRad?: number, // spawn radius away from alive players | default: 400 (used for default spawn system too)
        minPosSpawnRad?: number, // spawn radius away from other spawn points |default: 100
        spawnCenter?: boolean, // spawn in the center of the map

        camperPunishmentDistance?: number, // distance player has to move to reset the camping timer || default: 15
        camperDecayTime?: number, // seconds stationary under cover before boost decays faster || default: 5
        camperPunishment?: boolean, // enables the anti-camp boost decay + map ping reveal || default false
        camperRevealDelay?: number, // extra seconds after boost decay starts before being revealed via a ping || default: 10
        camperPingInterval?: number, // seconds between reveal ping refreshes while still camping || default: 5
        camperGracePeriod?: number, // seconds after spawn before camping checks start || default: 40

        announceTeams?: boolean;
        enableChat?: boolean;

        desertMode?: boolean;
        factionMode?: boolean;
        factions?: number;
        potatoMode?: boolean;
        woodsMode?: boolean;
        sniperMode?: boolean;
        perkMode?: boolean;
        perkModeRoles?: string[];

        arenaMode?: boolean;
        arenaModeRoles?: string[];
        arenaModePools?: Record<
            string,
            Array<{
                name: string;
            }>
        >;
        arenaLobbyRoles?: number;

        turkeyMode?: boolean;
        spookyKillSounds?: boolean;

        xpMultiplier?: {
            kill: number;
            damage: number;
            win: number;
            timeSurvived: number;
        };

        impactWeight?: number; // multiplier applied to the final impact score (team modes only), 0 = disabled || default: 0

    };
    gameConfig: {
        planes: {
            timings: Array<{
                circleIdx: number;
                wait: number;
                options: {
                    type: number;
                    numPlanes?: Array<{
                        count: number;
                        weight: number;
                    }>;
                    airstrikeZoneRad?: number;
                    wait?: number;
                    delay?: number;
                    airdropType?: string;
                };
            }>;
            crates: Array<{
                name: string;
                weight: number;
            }>;
        };
        roles?: {
            timings: Array<{
                role: string | (() => string);
                circleIdx: number;
                wait: number;
            }>;
            roleOverrides?: Record<string, Partial<RoleDef>>;
        };
        unlocks?: {
            timings: Array<{
                type: string; // can either be a building with the door(s) to unlock OR the door itself, no support for structures yet
                stagger: number; // only for buildings with multiple unlocks, will stagger the unlocks instead of doing them all at once
                circleIdx: number;
                wait: number;
            }>;
        };
        bagSizes: Partial<typeof GameConfig["bagSizes"]>;
        bleedDamage: number;
        bleedDamageMult: number;
        damageMult?: number;
    };

    defaultItems?: {
        weapons: [
            { type: string, ammo: number },
            { type: string, ammo: number },
            { type: string, ammo: number },
            { type: string, ammo: number },
        ];
        outfit: string;
        backpack: string;
        helmet: string;
        chest: string;
        scope: string;
        perks: (string | (() => string))[];
        inventory: {
            "9mm": number;
            "762mm": number;
            "556mm": number;
            "12gauge": number;
            "50AE": number;
            "308sub": number;
            flare: number;
            "45acp": number;
            frag: number;
            smoke: number;
            strobe: number;
            mirv: number;
            snowball: number;
            potato: number;
            coconut: number;
            bandage: number;
            healthkit: number;
            soda: number;
            painkiller: number;
            "1xscope": number;
            "2xscope": number;
            "4xscope": number;
            "8xscope": number;
            "15xscope": number;
        };
    };

    lootTable: Record<
        string,
        Array<{
            name: string;
            count: number;
            weight: number;
            preload?: boolean;
        }>
    >;
    mapGen: {
        map: {
            baseWidth: number;
            baseHeight: number;
            scale: {
                small: number;
                large: number;
            };
            extension: number;
            shoreInset: number;
            grassInset: number;
            rivers: {
                lakes: Array<{
                    odds: number;
                    innerRad: number;
                    outerRad: number;
                    centerObj?: string;
                    /**
                     * Disables bushes and rocks from spawning
                     */
                    noRiverObjs?: boolean;
                    riverMaskRad?: number;
                    riverConnection?: boolean;
                    riverConnectionWidth?: number;
                    lakeRiverbankColor?: number;
                    lakeWaterColor?: number;
                    lakeWaterRippleColor?: number;
                    spawnBound: {
                        pos: Vec2;
                        rad: number;
                    };
                }>;
                weights: Array<{
                    weight: number;
                    widths: number[];
                }>;
                smoothness: number;
                masks: Array<{
                    pos?: Vec2;
                    genOnShore?: boolean;
                    rad: number;
                }>;
                spawnCabins: boolean;
            };
        };
        places: Array<{
            name: string;
            pos: Vec2;
            dontSpawnObjects?: boolean;
        }>;
        bridgeTypes: {
            medium: string;
            large: string;
            xlarge: string;
        };
        customSpawnRules: {
            locationSpawns: Array<{
                type: string;
                pos: Vec2;
                rad: number;
                retryOnFailure: boolean;
            }>;
            placeSpawns: string[];
        };
        densitySpawns: [Record<string, number>];
        fixedSpawns: [
            Record<string, number | { odds: number } | { small: number; large: number }>,
        ];
        randomSpawns: Array<{
            spawns: string[];
            choose: number;
            // survev.de addition, have a chance to spawn any number of the random spawns between the amount defined by choose and choose + chooseMore 
            chooseMore?: number; // defaults to 0 if not defined
        }>;
        spawnReplacements: [Record<string, string | Array<{ type: string; weight: number }>>];
        seasonalReplacements?: Partial<Record<Season, MapDef["mapGen"]["spawnReplacements"][0]>>;
        importantSpawns: string[];
        spawnOnRiver?: string[];
        /**
         * Defines spawn count reductions for buildings.
         * Used for rare structures not making extremely dense maps on occasion but instead making another building not spawn when they do spawn in
         */
        spawnReductions?: Record<string, Array<{ target: string; amount: number }>>;
    };
}

export function getMapDefById(mapId: number) {
    return Object.values(MapDefs).find((def) => def.mapId === mapId);
}
