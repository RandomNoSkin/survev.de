import type { LootDef } from "./defs/gameObjectDefs.ts";

export enum Action {
    None,
    Reload,
    ReloadAlt,
    UseItem,
    Revive,
    Count,
    InstantRevive,
    Modify,
}

export enum Anim {
    None,
    Melee,
    Cook,
    Throw,
    CrawlForward,
    CrawlBackward,
    Revive,
    DeployMelee,
    IdleMelee,
    Count,
}

export enum DamageType {
    Player,
    Bleeding,
    Gas,
    Airdrop,
    Airstrike,
    filip,
    deathalls,
    tenno,
    Spectator, // used when a player joins as a spectator
    Disconnect,
    KillSteal,
    FriendlyKillSteal,
    SupplyDrop,
}

export enum EmoteSlot {
    Top,
    Right,
    Bottom,
    Left,
    Win,
    Death,
    Count,
}

export enum GasMode {
    Inactive,
    Waiting,
    Moving,
}

export enum HasteType {
    None,
    Windwalk,
    Takedown,
    Inspire,
    Count,
}

export enum BuildingGroups {
    //Bank, Police, Mansion
    POIs = 1,
    //Club, Docs
    SVSpawns = 2,
    // Teahouses
    SniperSpawns = 3,
    // Hydra bunker, Greenhouse, Storm Bunker
    BunkerSpawns = 4,
    // Workshop
    WorkshopSpawns = 5,
    // Blackstone, Sledgehammer
    BlackstoneHammer = 6,
}

export enum MinDistance {
    POIs = 275,
    BunkerSpawns = 200,
    SVSpawns = 600,
    SniperSpawns = 225,
    WorkshopSpawns = 250,
    BlackstoneHammer = 150
}

export enum NoSpawnRadius {
    POIs = 100,
    BunkerSpawns = 0,
    SVSpawns = 200,
    SniperSpawns = 100,
    WorkshopSpawns = 0,
}

export enum ExperienceConverter {
    kill = 1,
    win = 1,
    timeSurvived = 0.016, // 1 xp per minute survived
}

export enum Input {
    MoveLeft,
    MoveRight,
    MoveUp,
    MoveDown,
    Fire,
    Reload,
    Cancel,
    Interact,
    Revive,
    Use,
    Loot,
    EquipPrimary,
    EquipSecondary,
    EquipMelee,
    EquipThrowable,
    EquipFragGrenade,
    EquipSmokeGrenade,
    EquipNextWeap,
    EquipPrevWeap,
    EquipLastWeap,
    EquipOtherGun,
    EquipPrevScope,
    EquipNextScope,
    UseBandage,
    UseHealthKit,
    UseSoda,
    UsePainkiller,
    StowWeapons,
    SwapWeapSlots,
    ToggleMap,
    CycleUIMode,
    EmoteMenu,
    TeamPingMenu,
    Fullscreen,
    HideUI,
    TeamPingSingle,
    JoinChat,
    SwitchAmmo,
    AdvSpecToggle,
    ToggleSpectateUi,
    AdvSpecCollapse,
    AdvSpecFreecam,
    AdvSpecZoomToggle,
    AdvSpecZoomIn,
    AdvSpecZoomOut,
    AdvSpecLayer,
    AdvSpecTransparent,
    AdvSpecEnemiesOnMap,
    AdvSpecEsp,
    AdvSpecLabels,
    AdvSpecNades,
    ReplayTogglePause,
    ReplaySkipBack,
    ReplaySkipForward,
    ReplaySpeedUp,
    ReplaySpeedDown,
    ReplayFrameBack,
    ReplayFrameForward,
    // Appended at the end (not inserted alphabetically among the other AdvSpec*
    // entries above) so every existing member keeps its numeric value - this is a
    // plain auto-incrementing enum, and its values get serialized (see
    // inputBinds.ts's BitStream-based keybind code), so inserting in the middle would
    // silently renumber everything after it.
    AdvSpecZoneTransparent,
    AdvSpecFoliageTransparent,
    AdvSpecVisionRadius,
    HudClickOverride,
    /** the arena's kill streak (Domination) */
    UseKillstreak,
    Count,
}

// Values are persisted as raw integers in match_data/ip_logs (see server/src/api/db/schema.ts)
// and in old replays/stats. NEVER renumber or reorder existing entries - only append new
// ones at the end, right before Custom stays last. Renumbering silently reclassifies every
// historical row stored under the old numeric value (this happened once already: the
// upstream merge in 6780659a re-typed this enum in a different order and swapped years of
// Comp/2v2 stats with each other).
export enum MapId {
    Main = 0,
    Desert = 1,
    Woods = 2,
    Faction = 3,
    Potato = 4,
    Savannah = 5,
    Halloween = 6,
    Cobalt = 7,
    Birthday = 8,
    Beach = 9,
    TwoVsTwo = 10,
    FourVsFour = 11,
    Comp = 12,
    Scrims = 13,
    CompDuo = 14,
    CompSolo = 15,
    Local = 16,
    Custom = 17,
    GunGame = 18,
    Domination = 19,
    FactionPotato = 20,
}

export enum Plane {
    Airdrop,
    Airstrike,
    SupplyDrop,
}

export enum WeaponSlot {
    Primary,
    Secondary,
    Melee,
    Throwable,
    Count,
}

export enum Rarity {
    Stock,
    Common,
    Uncommon,
    Rare,
    Epic,
    Mythic,
}

export enum TeamMode {
    Solo = 1,
    Duo = 2,
    Squad = 4,
}

/**
 * The rules a match is played by, independent of the team size (`TeamMode`): Standard
 * is the normal battle royale; the others are run by a ModeRules module on the server
 * (see server/src/game/modes/). Sent as a uint8.
 */
export enum GameMode {
    Standard = 0,
    GunGame = 1,
    /** Arena: two teams hold the zones A / B / C */
    Domination = 2,
}

export enum FactionTeam {
    Red = 1,
    Blue = 2,
}

export interface TracerColors {
    regular: number;
    saturated: number;
    chambered?: number;
    apSaturated?: number;
    alphaRate?: number;
    alphaMin?: number;
    pierceCore?: number;
}

export const GameConfig = {
    // started with 1000 to distinguish us from the original surviv protocol
    // the protocol we originated from was 78
    // remember to bump this every time a serialization function is changed
    // or a definition item added, removed or moved
    protocolVersion: 1049,
    Action,
    Anim,
    DamageType,
    EmoteSlot,
    GasMode,
    HasteType,
    Input,
    MapId,
    Plane,
    Rarity,
    TeamMode,
    TeamModeToString: {
        [TeamMode.Solo]: "solo",
        [TeamMode.Duo]: "duo",
        [TeamMode.Squad]: "squad",
    },
    GameMode,
    GameModeToString: {
        [GameMode.Standard]: "standard",
        [GameMode.GunGame]: "gungame",
        [GameMode.Domination]: "domination",
    },
    FactionTeam,
    WeaponSlot,
    WeaponType: ["gun", "gun", "melee", "throwable"] as const,
    gas: {
        damageTickRate: 2,
        damageRampDuration: 90,
        damageRampStartMultiplier: 0.5,
        damageRampEndMultiplier: 2,
        selfMoveEnabled: true,
        selfMoveStartCircle: 3,
        selfMoveBaseFraction: 0.6,
        selfMoveIncreasePerCircle: 1.4,
    },
    map: {
        gridSize: 16,
        shoreVariation: 3,
        grassVariation: 2,
    },
    serverSettings: {
        passes: {
            pass_survivr1: {
                passMaxLevel: 99,
                seasonStart: "2026-03-01T22:00:00Z",
                seasonEnd: "2026-05-31T23:59:30Z",
            },
            pass_survivr2: {
                passMaxLevel: 99,
                seasonStart: "2026-05-31T22:00:00Z",
                seasonEnd: "2026-07-07T23:59:59",
            },
            pass_survivr3: {
                passMaxLevel: 99,
                seasonStart: "2026-07-08T00:00:00",
                seasonEnd: "2026-08-31T23:59:59",
            },
            pass_survivr4: {
                passMaxLevel: 99,
                seasonStart: "2026-09-01T00:00:00",
                seasonEnd: "2027-01-31T23:59:30",
            },
        } as Record<
            string,
            { passMaxLevel: number; seasonStart: string; seasonEnd: string }
        >,
        get currentPass(): string {
            const now = Date.now();
            for (const [id, cfg] of Object.entries(this.passes)) {
                const start = new Date(cfg.seasonStart).getTime();
                const end = new Date(cfg.seasonEnd).getTime();
                if (now >= start && now <= end) return id;
            }
            return Object.keys(this.passes).at(-1)!;
        },
        get seasonStart(): string {
            return this.passes[this.currentPass].seasonStart;
        },
        get seasonEnd(): string {
            return this.passes[this.currentPass].seasonEnd;
        },
        get passMaxLevel(): number {
            return this.passes[this.currentPass].passMaxLevel;
        },

        xpBoostEvents: {
            pass_survivr2: {
                "Happy New Pass!": {
                    maps: ["local", "two_vs_two", "comp"],
                    start: "2026-06-02T00:00:00Z",
                    end: "2026-06-02T23:59:59Z",
                    boost: 2,
                },
                "Weekend 1": {
                    maps: ["local"],
                    start: "2026-06-05T00:00:00Z",
                    end: "2026-06-07T23:59:59Z",
                    boost: 2,
                },
                "Weekend 2": {
                    maps: ["comp"],
                    start: "2026-06-12T00:00:00Z",
                    end: "2026-06-13T23:59:59Z",
                    boost: 2,
                },
                "Philipp Birthday": {
                    maps: ["local", "two_vs_two"],
                    start: "2026-06-14T00:00:00Z",
                    end: "2026-06-14T23:59:59Z",
                    boost: 2.5,
                },
                "Weekend 3": {
                    maps: ["local", "comp"],
                    start: "2026-06-19T00:00:00",
                    end: "2026-06-21T23:59:59",
                    boost: 2,
                },
                "Weekend 4": {
                    maps: ["scrims"],
                    start: "2026-06-26T00:00:00",
                    end: "2026-06-28T23:59:59",
                    boost: 3,
                },
                "ALL THE XP": {
                    maps: ["local", "two_vs_two", "comp"],
                    start: "2026-06-29T00:00:00",
                    end: "2026-07-05T23:59:59",
                    boost: 5,
                },
                "ALL THE XP #2": {
                    maps: ["local", "two_vs_two", "comp"],
                    start: "2026-06-06T19:00:00Z",
                    end: "2026-07-07T23:59:59",
                    boost: 2.5,
                },
            },
            pass_survivr3: {
                "Happy New Pass!": {
                    maps: ["local", "two_vs_two", "comp"],
                    start: "2026-07-08T00:00:00",
                    end: "2026-07-08T23:59:59",
                    boost: 2,
                },
                "Weekend 1": {
                    maps: ["comp"],
                    start: "2026-07-10T00:00:00",
                    end: "2026-07-12T23:59:59",
                    boost: 2,
                },
                "Weekend 2": {
                    maps: ["local", "comp"],
                    start: "2026-07-17T00:00:00",
                    end: "2026-07-19T23:59:59",
                    boost: 2,
                },
                "Weekend 3": {
                    maps: ["scrims"],
                    start: "2026-07-24T00:00:00",
                    end: "2026-07-26T23:59:59",
                    boost: 3,
                },
                "Fiance said it's double time": {
                    maps: ["local", "comp"],
                    start: "2026-08-08T23:30:00",
                    end: "2026-08-09T23:59:59",
                    boost: 2,
                },
                "The Last Dance": {
                    maps: ["local", "comp"],
                    start: "2026-08-27T23:59:00",
                    end: "2026-08-31T23:59:59",
                    boost: 4,
                },
            },
            pass_survivr4: {
                "Weekend 1": {
                    maps: ["local", "comp", "comp_duo", "comp_solo"],
                    start: "2026-11-06T00:00:00",
                    end: "2026-11-08T23:59:59",
                    boost: 2,
                },
                "Weekend 2": {
                    maps: ["local", "comp", "comp_duo", "comp_solo", "two_vs_two"],
                    start: "2026-11-13T00:00:00",
                    end: "2026-11-15T23:59:59",
                    boost: 2,
                },
                "Weekend 3": {
                    maps: ["local", "comp", "comp_duo", "comp_solo"],
                    start: "2026-11-20T00:00:00",
                    end: "2026-11-22T23:59:59",
                    boost: 2,
                },
                "Scrims Weekend 3": {
                    maps: ["scrims"],
                    start: "2026-11-20T00:00:00",
                    end: "2026-11-22T23:59:59",
                    boost: 3,
                },
                "Weekend 4": {
                    maps: ["local", "comp", "comp_duo", "comp_solo", "two_vs_two"],
                    start: "2026-11-27T00:00:00",
                    end: "2026-11-29T23:59:59",
                    boost: 2,
                },
            },
        } as Record<
            string,
            Record<string, { maps: string[]; start: string; end: string; boost: number }>
        >,
    },
    player: {
        radius: 1,
        maxVisualRadius: 3.75,
        maxInteractionRad: 3.5,
        health: 100,
        reviveHealth: 24,
        minActiveTime: 30,
        boostDecay: 0.375,
        boostMoveSpeed: 1.85,
        boostHealAmounts: [0.5, 1.25, 1.5, 1.75],
        boostBreakpoints: [1, 1, 1.5, 0.5],
        scopeDelay: 0.25,
        baseSwitchDelay: 0.25,
        freeSwitchCooldown: 1,
        headshotChance: 0.0,
        moveSpeed: 12,
        waterSpeedPenalty: 3,
        cookSpeedPenalty: 3,
        frozenSpeedPenalty: 3,
        hasteSpeedBonus: 4.8,
        bleedTickRate: 1,
        downedMoveSpeed: 4,
        downedRezMoveSpeed: 2,
        downedDamageBuffer: 0.1, // time buffer after being downed where a player can't take damage
        keepZoomWhileDowned: false,
        reviveDuration: 8,
        reviveRange: 5,
        crawlTime: 0.75,
        teammateSpawnRadius: 5, // radius of circle that teammates spawn inside of, relative to the first player on the team to join
        emoteSoftCooldown: 0,
        emoteHardCooldown: 0,
        emoteThreshold: 6,
        throwableMaxMouseDist: 18,
        cookTime: 0.1,
        throwTime: 0.3,
        meleeHeight: 0.25,
        touchLootRadMult: 1.4,
        medicHealRange: 8,
        medicReviveRange: 6,
        spectateDeadTimeout: 2,
        killLeaderMinKills: 1,
        perkModeRoleSelectDuration: 20,

        //default settings for maps to use if they don't specify their own, can be overridden per map
        edgeBuffer: 150, // distance to maps border (to prevent pakistani spawns)
        centerNoSpawnRadius: 230, // no spawn zone in the center of the map
        minSpawnRad: 400, // spawn radius away from alive players
        minPosSpawnRad: 100, // spawn radius from other spawn locations

        // anti-camp: staying in one spot under cover triggers, in order,
        // (1) faster boost decay, then (2) a periodic map ping revealing the
        // camper's position instead of a live tracker
        camperPunishmentDistance: 15, // distance player has to move to reset the camping timer
        camperDecayTime: 5, // time in *seconds* stationary under cover before boost decays faster
        camperBoostDecayMult: 3.5, // boost decay rate multiplier while camping
        camperPunishment: false, // if true, enables the anti-camp boost decay + map ping reveal
        camperRevealDelay: 10, // extra time in *seconds* after boost starts decaying faster before being revealed via a ping
        camperPingInterval: 5, // how often (in *seconds*) the reveal ping refreshes while the player keeps camping
        camperGracePeriod: 40, // time in *seconds* after spawn before camping checks start

        /* STRIP_FROM_PROD_CLIENT:START */
        defaultItems: {
            weapons: [
                { type: "", ammo: 0 },
                { type: "", ammo: 0 },
                { type: "fists", ammo: 0 },
                { type: "", ammo: 0 },
            ],
            outfit: "outfitBase",
            backpack: "backpack03",
            helmet: "helmet02",
            chest: "chest02",
            scope: "1xscope",
            perks: [] as Array<{ type: string; droppable?: boolean }>,
            inventory: {
                "9mm": 0,
                "762mm": 0,
                "556mm": 0,
                "12gauge": 0,
                "50AE": 0,
                "308sub": 0,
                flare: 0,
                "45acp": 0,
                construction_item: 0,
                frag: 0,
                smoke: 0,
                strobe: 0,
                mirv: 0,
                snowball: 0,
                potato: 0,
                tomato: 0,
                coconut: 0,
                dynamite: 0,
                mine: 0,
                bandage: 0,
                healthkit: 0,
                soda: 0,
                painkiller: 0,
                "1xscope": 1,
                "2xscope": 0,
                "4xscope": 1,
                "8xscope": 0,
                "15xscope": 0,
            },
        },
        /* STRIP_FROM_PROD_CLIENT:END */
    },
    defaultEmoteLoadout: [
        "emote_happyface",
        "emote_thumbsup",
        "emote_surviv",
        "emote_sadface",
        "",
        "",
    ],
    airdrop: {
        actionOffset: 0,
        fallTime: 15,
        crushDamage: 100,
        planeVel: 48,
        planeRad: 150,
        soundRangeMult: 2.5,
        soundRangeDelta: 0.25,
        soundRangeMax: 92,
        fallOff: 0,
    },
    airstrike: {
        actionOffset: 0,
        bombJitter: 4,
        bombOffset: 2,
        bombVel: 3,
        bombCount: 20,
        planeVel: 350,
        planeRad: 120,
        soundRangeMult: 18,
        soundRangeDelta: 18,
        soundRangeMax: 48,
        fallOff: 1.25,
    },
    supplydrop: {
        actionOffset: 0,
        fallTime: 15,
        crushDamage: 100,
        planeDelay: 40,
        planeVel: 200,
        planeRad: 150,
        soundRangeMult: 2.5,
        soundRangeDelta: 0.25,
        soundRangeMax: 92,
        fallOff: 0,
    },
    // the last two only for the arena's teams of 6 (Domination)
    groupColors: [0xffff00, 0xff00ff, 0xffff, 0xff5400, 0x4cff4c, 0x4a7dff],
    teamColors: [0xcc0000, 0x7eff],
    bullet: {
        maxReflect: 3,
        maxPierce: 1,
        reflectDistDecay: 1.5,
        height: 0.25,
        falloff: true,
    },
    projectile: {
        maxHeight: 5,
    },
    structureLayerCount: 2,
    tracerColors: {
        "9mm": {
            regular: 0xfee2c6,
            saturated: 0xffd9b3,
            chambered: 0xff7f00,
            apSaturated: 0xa54b0b,
            pierceCore: 0xfeb66d,
            alphaRate: 0.92,
            alphaMin: 0.14,
        } as TracerColors,
        "9mm_suppressed_bonus": {
            regular: 0xfee2c6,
            saturated: 0xffd9b3,
            chambered: 0xff7f00,
            apSaturated: 0xa54b0b,
            pierceCore: 0xfeb66d,
            alphaRate: 0.96,
            alphaMin: 0.28,
        } as TracerColors,
        "9mm_cursed": {
            regular: 0x130900,
            saturated: 0x130900,
            chambered: 0x130900,
            apSaturated: 0x130900,
            pierceCore: 0x130900,
            alphaRate: 0.92,
            alphaMin: 0.14,
        } as TracerColors,
        "762mm": {
            regular: 0xc5d6fe,
            saturated: 0xabc4ff,
            chambered: 0x4cff,
            apSaturated: 0x0000c8,
            pierceCore: 0x6c98fe,
            alphaRate: 0.94,
            alphaMin: 0.2,
        } as TracerColors,
        "12gauge": {
            regular: 0xfedcdc,
            saturated: 0xfedcdc,
            chambered: 0xff0000,
            apSaturated: 0x9f0000,
            pierceCore: 0xfe8383,
        } as TracerColors,
        "556mm": {
            regular: 0xa9ff92,
            saturated: 0xa9ff92,
            chambered: 0x36ff00,
            apSaturated: 0x308000,
            pierceCore: 0x63ff39,
            alphaRate: 0.92,
            alphaMin: 0.14,
        } as TracerColors,
        "50AE": {
            regular: 0xfff088,
            saturated: 0xfff088,
            chambered: 0xffdf00,
            apSaturated: 0xff8000,
            pierceCore: 0xffe52f,
        } as TracerColors,
        "308sub": {
            regular: 0x252b00,
            saturated: 0x465000,
            chambered: 0x131600,
            apSaturated: 0x000a02,
            pierceCore: 0x000a02,
            alphaRate: 0.92,
            alphaMin: 0.07,
        } as TracerColors,
        flare: {
            regular: 0xe2e2e2,
            saturated: 0xe2e2e2,
            chambered: 0xc4c4c4,
            apSaturated: 0xc4c4c4,
            pierceCore: 0xc4c4c4,
        } as TracerColors,
        "45acp": {
            regular: 0xecbeff,
            saturated: 0xe7acff,
            chambered: 0xb500ff,
            apSaturated: 0x470349,
            pierceCore: 0xd265ff,
        },
        construction_item: {
            regular: 0x333333,
            saturated: 0x333333,
            chambered: 0x333333,
            apSaturated: 0x333333,
            pierceCore: 0x333333,
        } as TracerColors,
        shrapnel: {
            regular: 0x333333,
            saturated: 0x333333,
            chambered: 0x660900,
            pierceCore: 0x660900,
        } as TracerColors,
        frag: { regular: 0xcb0000, saturated: 0xcb0000, apSaturated: 0xcb0000 } as TracerColors,
        invis: { regular: 0, saturated: 0, chambered: 0, apSaturated: 0 } as TracerColors,
    },
    scopeZoomRadius: {
        desktop: {
            "1xscope": 28,
            "2xscope": 36,
            "4xscope": 48,
            "8xscope": 68,
            "15xscope": 104,
        } as Record<string, number>,
        mobile: {
            "1xscope": 32,
            "2xscope": 40,
            "4xscope": 48,
            "8xscope": 64,
            "15xscope": 88,
        } as Record<string, number>,
    },
    bagSizes: {
        "9mm": [120, 240, 330, 420, 510],
        "762mm": [90, 180, 240, 300, 360],
        "556mm": [90, 180, 240, 300, 360],
        "12gauge": [15, 30, 60, 90, 120],
        "50AE": [50, 100, 150, 200, 250],
        "308sub": [20, 40, 55, 70, 85],
        flare: [2, 4, 6, 8, 10],
        "45acp": [150, 300, 420, 540, 660],
        construction_item: [5, 10, 15, 25, 35],
        frag: [3, 6, 9, 12, 15],
        smoke: [3, 6, 9, 12, 15],
        strobe: [2, 3, 4, 5, 6],
        mirv: [2, 4, 6, 8, 10],
        snowball: [10, 20, 30, 40, 50],
        potato: [10, 20, 30, 40, 50],
        tomato: [10, 20, 30, 40, 50],
        coconut: [3, 6, 9, 12, 15],
        dynamite: [6, 9, 12, 15, 18],
        mine: [2, 3, 4, 5, 6],
        bandage: [5, 10, 15, 30, 45],
        healthkit: [1, 2, 3, 4, 5],
        soda: [2, 5, 10, 15, 20],
        painkiller: [1, 2, 3, 4, 5],
        "1xscope": [1, 1, 1, 1, 1],
        "2xscope": [1, 1, 1, 1, 1],
        "4xscope": [1, 1, 1, 1, 1],
        "8xscope": [1, 1, 1, 1, 1],
        "15xscope": [1, 1, 1, 1, 1],
    } satisfies Record<string, [number, number, number, number, number]>,
    lootRadius: {
        outfit: 1,
        melee: 1.25,
        gun: 1.25,
        throwable: 1,
        ammo: 1.2,
        heal: 1,
        boost: 1,
        backpack: 1,
        helmet: 1,
        chest: 1,
        scope: 1,
        perk: 1.25,
        xp: 1,
    } as Record<LootDef["type"], number>,
};

export type InventoryItem = keyof (typeof GameConfig)["bagSizes"];

export const TeamModeToString = GameConfig.TeamModeToString;
