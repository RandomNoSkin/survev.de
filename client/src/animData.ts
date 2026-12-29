import { GameObjectDefs } from "../../shared/defs/register.ts";
import { GameConfig } from "../../shared/gameConfig.ts";
import { math } from "../../shared/utils/math.ts";
import { assert } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { AnimCtx, Player } from "./objects/player.ts";

function frame(time: number, bones: Partial<Record<Bones, Pose>>, easing?: (t: number) => number) {
    return {
        time,
        bones,
        easing,
    };
}

type AnimKeys = {
    [K in keyof Player]: ((
        this: Player,
        ctx: AnimCtx,
        arg: Record<string, unknown>,
    ) => void) extends Player[K] ? K
        : never;
}[keyof Player];

function effect<K extends AnimKeys>(
    time: number,
    fn: K,
    args?: Parameters<Player[K]>[1],
) {
    return {
        time,
        fn,
        args,
    };
}

export class Pose {
    pivot: Vec2;
    rot: number;
    pos: Vec2;
    constructor(
        pivot = v2.create(0, 0),
        rot = 0,
        pos = v2.create(0, 0),
    ) {
        this.pivot = v2.copy(pivot);
        this.rot = rot;
        this.pos = v2.copy(pos);
    }

    copy(pose: Pose) {
        v2.set(this.pivot, pose.pivot);
        this.rot = pose.rot;
        v2.set(this.pos, pose.pos);
    }

    rotate(angle: number) {
        this.rot = angle;
        return this;
    }

    offset(pos: Vec2) {
        this.pos = v2.copy(pos);
        return this;
    }

    static identity = new Pose(v2.create(0, 0));

    static lerp(t: number, poseA: Pose, poseB: Pose) {
        const result: Pose = new Pose();
        result.pos = v2.lerp(t, poseA.pos, poseB.pos);
        result.rot = math.lerp(t, poseA.rot, poseB.rot);
        result.pivot = v2.lerp(t, poseA.pivot, poseB.pivot);
        return result;
    }
}

export enum Bones {
    HandL,
    HandR,
    FootL,
    FootR,
    MeleeL, // unused for now
    MeleeR,
    BladeL, // unused for now
    BladeR,
}
assert(Object.keys(Bones).length % 2 == 0);

export const IdlePoses: Record<string, Partial<Record<Bones, Pose>>> = {
    fists: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(14, 12.25)),
    },
    slash: {
        [Bones.HandL]: new Pose(v2.create(18, -8.25)),
        [Bones.HandR]: new Pose(v2.create(6, 20.25)),
    },
    meleeTwoHanded: {
        [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
        [Bones.HandR]: new Pose(v2.create(18, 6.25)),
    },
    meleeKatana: {
        [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
        [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
    },
    meleeNaginata: {
        [Bones.HandL]: new Pose(v2.create(19, -7.25)),
        [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
    },
    machete: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(1, 17.75)),
    },
    cutlass: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(6, 16)),
    },
    rifle: {
        [Bones.HandL]: new Pose(v2.create(28, 5.25)),
        [Bones.HandR]: new Pose(v2.create(14, 1.75)),
    },
    dualRifle: {
        [Bones.HandL]: new Pose(v2.create(5.75, -16)),
        [Bones.HandR]: new Pose(v2.create(5.75, 16)),
    },
    bullpup: {
        [Bones.HandL]: new Pose(v2.create(28, 5.25)),
        [Bones.HandR]: new Pose(v2.create(24, 1.75)),
    },
    minigun: {
        [Bones.HandL]: new Pose(v2.create(18, 7.25)),
        [Bones.HandR]: new Pose(v2.create(54, 0)),
    },
    launcher: {
        [Bones.HandL]: new Pose(v2.create(20, 10)),
        [Bones.HandR]: new Pose(v2.create(2, 22)),
    },
    pistol: {
        [Bones.HandL]: new Pose(v2.create(14, 1.75)),
        [Bones.HandR]: new Pose(v2.create(14, 1.75)),
    },
    dualPistol: {
        [Bones.HandL]: new Pose(v2.create(15.75, -8.75)),
        [Bones.HandR]: new Pose(v2.create(15.75, 8.75)),
    },
    throwable: {
        [Bones.HandL]: new Pose(v2.create(15.75, -9.625)),
        [Bones.HandR]: new Pose(v2.create(15.75, 9.625)),
    },
    downed: {
        [Bones.HandL]: new Pose(v2.create(14, -12.25)),
        [Bones.HandR]: new Pose(v2.create(14, 12.25)),
        [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
        [Bones.FootR]: new Pose(v2.create(-15.75, 9)),
    },
};

const def = (type: string) => GameObjectDefs.typeToDef(type, "melee");

interface Effect<K extends AnimKeys = AnimKeys> {
    time: number;
    fn: K;
    args?: Parameters<Player[K]>[1];
}

export const Animations: Record<
    string,
    {
        keyframes: Array<{
            time: number;
            bones: Partial<Record<Bones, Pose>>;
            easing?: (t: number) => number;
        }>;
        effects: Effect[];
    }
> = {
    none: {
        keyframes: [],
        effects: [],
    },
    fists: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def("fists").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(29.75, 1.75)),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    fistsSlow: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(6, 16)) }),
            frame(def("antlers").attack.damageTimes[0] * 0.15, {
                [Bones.HandR]: new Pose(v2.create(3, 18.5)),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.3, {
                [Bones.HandR]: new Pose(v2.create(0, 19.5)),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.45, {
                [Bones.HandR]: new Pose(v2.create(-2.5, 19.5)),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.55, {
                [Bones.HandR]: new Pose(v2.create(12, 12)),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.65, {
                [Bones.HandR]: new Pose(v2.create(20, 6)),
            }),
            frame(def("antlers").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(29.75, 1.75)),
            }),
            frame(def("antlers").attack.cooldownTime * 0.7, {
                [Bones.HandR]: new Pose(v2.create(18, 8)),
            }),
            frame(def("antlers").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(6, 16)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("antlers").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    // Karambit-specific version of "fists"
    stab: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(6, 20.25)) }),
            frame(def("fists").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(29.75, 1.75)),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    cut: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def("fists").attack.damageTimes[0] * 0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(-Math.PI * 0.35),
            }),
            frame(def("fists").attack.damageTimes[0] * 1.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.35),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    cutReverse: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def("fists").attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(Math.PI * 0.3),
            }),
            frame(def("fists").attack.damageTimes[0] * 1.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0.5),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    slashSlow: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def("antlers").attack.damageTimes[0] * 0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(-Math.PI * 0.35),
            }),
            frame(def("antlers").attack.damageTimes[0] * 1.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.35),
            }),
            frame(def("antlers").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("antlers").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    cutReverseSlow: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def("antlers").attack.damageTimes[0] * 0.15, {
                [Bones.HandR]: new Pose(v2.create(-1, 18.5)).rotate(Math.PI * 0.03),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.3, {
                [Bones.HandR]: new Pose(v2.create(-2, 19)).rotate(Math.PI * 0.05),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.45, {
                [Bones.HandR]: new Pose(v2.create(-2.5, 19.5)).rotate(Math.PI * 0.08),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.55, {
                [Bones.HandR]: new Pose(v2.create(12, 12)).rotate(-Math.PI * 0.2),
            }),
            frame(def("antlers").attack.damageTimes[0] * 0.65, {
                [Bones.HandR]: new Pose(v2.create(10, 18)).rotate(-Math.PI * 0.3),
            }),
            frame(def("antlers").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(10, 16)).rotate(-Math.PI * 0.4),
            }),
            frame(def("antlers").attack.cooldownTime * 0.7, {
                [Bones.HandR]: new Pose(v2.create(15, 12)).rotate(-Math.PI * 0.2),
            }),
            frame(def("antlers").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("antlers").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    thrust: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def("fists").attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(5, 12.25)).rotate(Math.PI * 0.1),
            }),
            frame(def("fists").attack.damageTimes[0] * 1.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(0),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    slash: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
            }),
            frame(def("fists").attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(6, -22.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(-Math.PI * 0.6),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(0),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    slashAntler1: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
            }),
            frame(0.1, {
                [Bones.HandL]: new Pose(v2.create(6, -22.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(-Math.PI * 0.6),
            }),
            frame(0.5, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(0),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(0.1, "animMeleeCollision", {}),
        ],
    },
    slashAntler2: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(18, -8.25)),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
            }),
            frame(0.15, {
                [Bones.HandL]: new Pose(v2.create(6, -22.25)).rotate(-Math.PI * 0.05),
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(-Math.PI * 0.5),
            }),
            frame(0.55, {
                [Bones.HandL]: new Pose(v2.create(10, -16.25)).rotate(-Math.PI * 0.02),
                [Bones.HandR]: new Pose(v2.create(10, 14.25)).rotate(-Math.PI * 0.1),
            }),
            frame(def("antlers").attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(0),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(0.15, "animMeleeCollision", {}),
        ],
    },
    hook: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(def("hook").attack.damageTimes[0] * 0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.1),
            }),
            frame(def("hook").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(24, 1.75)),
            }),
            frame(def("hook").attack.damageTimes[0] + 0.05, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * -0.3),
            }),
            frame(def("hook").attack.damageTimes[0] + 0.1, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("hook").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    pan: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
            frame(0.15, {
                [Bones.HandR]: new Pose(v2.create(22, -8.25)).rotate(-Math.PI * 0.2),
            }),
            frame(0.25, {
                [Bones.HandR]: new Pose(v2.create(28, -8.25)).rotate(Math.PI * 0.5),
            }),
            frame(0.55, { [Bones.HandR]: new Pose(v2.create(14, 12.25)) }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("pan").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    axeSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
            frame(def("woodaxe").attack.damageTimes[0] * 0.4, {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(Math.PI * 0.4),
            }),
            frame(def("woodaxe").attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(-Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(-Math.PI * 0.4),
            }),
            frame(def("woodaxe").attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
        ],
        effects: [
            effect(def("woodaxe").attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def("woodaxe").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    hammerSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
            frame(def("stonehammer").attack.damageTimes[0] * 0.4, {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(Math.PI * 0.4),
            }),
            frame(def("stonehammer").attack.damageTimes[0], {
                [Bones.HandL]: new Pose(v2.create(9, -14.25)).rotate(-Math.PI * 0.4),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)).rotate(-Math.PI * 0.4),
            }),
            frame(def("stonehammer").attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(10.5, -14.25)),
                [Bones.HandR]: new Pose(v2.create(18, 6.25)),
            }),
        ],
        effects: [
            effect(def("stonehammer").attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def("stonehammer").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    katanaSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
            }),
            frame(def("katana").attack.damageTimes[0] * 0.3, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)).rotate(Math.PI * 0.2),
            }),
            frame(def("katana").attack.damageTimes[0] * 0.9, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)).rotate(-Math.PI * 1.2),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)).rotate(-Math.PI * 1.2),
            }),
            frame(def("katana").attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(8.5, 13.25)),
                [Bones.HandR]: new Pose(v2.create(-3, 17.75)),
            }),
        ],
        effects: [
            effect(def("katana").attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def("katana").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    naginataSwing: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
            }),
            frame(def("naginata").attack.damageTimes[0] * 0.3, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)).rotate(Math.PI * 0.3),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(Math.PI * 0.3),
            }),
            frame(def("naginata").attack.damageTimes[0] * 0.9, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)).rotate(-Math.PI * 0.85),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(-Math.PI * 0.85),
            }),
            frame(def("naginata").attack.cooldownTime, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
            }),
        ],
        effects: [
            effect(def("naginata").attack.damageTimes[0], "animPlaySound", {
                sound: "swing",
            }),
            effect(def("naginata").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    sawSwing: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def("saw").attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(Math.PI * 0.3),
            }),
            frame(def("saw").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0.3),
            }),
            frame(def("saw").attack.damageTimes[1] - 0.1, {
                [Bones.HandR]: new Pose(v2.create(25, 17.75)).rotate(-Math.PI * 0.25),
            }),
            frame(def("saw").attack.damageTimes[1] * 0.6, {
                [Bones.HandR]: new Pose(v2.create(-36, 7.75)).rotate(-Math.PI * 0.25),
            }),
            frame(def("saw").attack.damageTimes[1] + 0.2, {
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(0.4, "animPlaySound", { sound: "swing" }),
            effect(def("saw").attack.damageTimes[0], "animMeleeCollision", {}),
            effect(def("saw").attack.damageTimes[1], "animMeleeCollision", {
                playerHit: "playerHit2",
            }),
        ],
    },
    cutReverseShort: {
        keyframes: [
            frame(0, { [Bones.HandR]: new Pose(v2.create(1, 17.75)) }),
            frame(def("saw").attack.damageTimes[0] * 0.4, {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(Math.PI * 0.3),
            }),
            frame(def("saw").attack.damageTimes[0], {
                [Bones.HandR]: new Pose(v2.create(25, 6.25)).rotate(-Math.PI * 0.3),
            }),
            frame(def("fists").attack.cooldownTime, {
                [Bones.HandR]: new Pose(v2.create(14, 17.75)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "swing" }),
            effect(def("fists").attack.damageTimes[0], "animMeleeCollision", {}),
        ],
    },
    cook: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(15.75, -9.625)),
                [Bones.HandR]: new Pose(v2.create(15.75, 9.625)),
            }),
            frame(0.1, {
                [Bones.HandL]: new Pose(v2.create(14, -1.75)),
                [Bones.HandR]: new Pose(v2.create(14, 1.75)),
            }),
            frame(0.3, {
                [Bones.HandL]: new Pose(v2.create(14, -1.75)),
                [Bones.HandR]: new Pose(v2.create(14, 1.75)),
            }),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(22.75, -1.75)),
                [Bones.HandR]: new Pose(v2.create(1.75, 14)),
            }),
            frame(99999, {
                [Bones.HandL]: new Pose(v2.create(22.75, -1.75)),
                [Bones.HandR]: new Pose(v2.create(1.75, 14)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "pullPin" }),
            effect(0.1, "animSetThrowableState", { state: "cook" }),
        ],
    },
    throw: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(22.75, -1.75)),
                [Bones.HandR]: new Pose(v2.create(1.75, 14.175)),
            }),
            frame(0.15, {
                [Bones.HandL]: new Pose(v2.create(5.25, -15.75)),
                [Bones.HandR]: new Pose(v2.create(29.75, 1.75)),
            }),
            frame(0.15 + GameConfig.player.throwTime, {
                [Bones.HandL]: new Pose(v2.create(15.75, -9.625)),
                [Bones.HandR]: new Pose(v2.create(15.75, 9.625)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "throwing" }),
            effect(0, "animSetThrowableState", { state: "throwing" }),
            effect(0, "animThrowableParticles", {}),
        ],
    },
    crawl_forward: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.33, {
                [Bones.HandL]: new Pose(v2.create(19.25, -10.5)),
                [Bones.FootL]: new Pose(v2.create(-20.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.66, {
                [Bones.HandL]: new Pose(v2.create(5.25, -15.75)),
                [Bones.FootL]: new Pose(v2.create(-11.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 1, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
        ],
        effects: [],
    },
    crawl_backward: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.33, {
                [Bones.HandL]: new Pose(v2.create(5.25, -15.75)),
                [Bones.FootL]: new Pose(v2.create(-11.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 0.66, {
                [Bones.HandL]: new Pose(v2.create(19.25, -10.5)),
                [Bones.FootL]: new Pose(v2.create(-20.25, -9)),
            }),
            frame(GameConfig.player.crawlTime * 1, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.FootL]: new Pose(v2.create(-15.75, -9)),
            }),
        ],
        effects: [],
    },
    revive: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
            }),
            frame(0.2, {
                [Bones.HandL]: new Pose(v2.create(24.5, -8.75)),
                [Bones.HandR]: new Pose(v2.create(5.25, 21)),
            }),
            frame(0.2 + GameConfig.player.reviveDuration, {
                [Bones.HandL]: new Pose(v2.create(24.5, -8.75)),
                [Bones.HandR]: new Pose(v2.create(5.25, 21)),
            }),
        ],
        effects: [],
    },

    //
    // Deploy Animations
    //

    // TODO: Bowie deploy & idle anim, 2nd deploy & idle anim for huntsman & bayonet

    karambit_spin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 7).offset(v2.create(17.5, 5)),
            }),
            frame(0.575, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(17.5, 5)),
            }, math.easeOutSine),
            frame(0.65, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "deploy" }),
            effect(0.1, "animPlaySound", { sound: "swing" }),
            effect(0.2, "animPlaySound", { sound: "swing" }),
            effect(0.3, "animPlaySound", { sound: "swing" }),
        ],
    },
    karambit_rapidSpin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 3).offset(v2.create(17.5, 5)),
            }),
            frame(0.45, {
                [Bones.HandR]: new Pose(v2.create(20, 10.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -1.3).offset(v2.create(17.5, 5)),
            }, math.easeOutSine),
            frame(0.65, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeInSine),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "deploy" }),
            effect(0.125, "animPlaySound", { sound: "swing" }),
            effect(0.25, "animPlaySound", { sound: "swing" }),
        ],
    },
    bayonet_unsheathe: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(-Math.PI * 0.25),
                [Bones.HandR]: new Pose(v2.create(1, 17.75)).rotate(-Math.PI),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }),
            frame(0.3, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.05).offset(v2.create(0, 0)),
            }, math.easeInSine),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(1, 17.75)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.35).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.65, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeInSine),
        ],
        effects: [],
    },
        
    ursus_reverse: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(-4, 19)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.85).offset(v2.create(0, 0)),
            }),
            frame(0.15, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(22, 10)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.7).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.30, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(20, 11)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 0.15).offset(v2.create(0, 0)),
            }, math.easeInSine),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0.20, "animPlaySound", { sound: "swing" }),
        ],
    },
    knuckles_slam: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.MeleeR]: new Pose(v2.create(-5, 24)).rotate(-Math.PI * 3).offset(v2.create(-20, 0)),
            }),
            frame(0.3, {
                [Bones.HandL]: new Pose(v2.create(18, -6)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(-10, 18)).rotate(-Math.PI * 0.4).offset(v2.create(-20, 0)),
            }),
            frame(0.35, {
                [Bones.HandL]: new Pose(v2.create(18, -6)),
                [Bones.HandR]: new Pose(v2.create(23, -6)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 0.4).offset(v2.create(0, 0)),
            }),
            frame(0.45, {
                [Bones.HandL]: new Pose(v2.create(18, -6)),
                [Bones.HandR]: new Pose(v2.create(27, -13)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 0.4).offset(v2.create(0, 0)),
            }, math.easeOutQuart),
            frame(0.65, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeInSine),
        ],
        effects: [],
    },
    knuckles_spin: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(20, 6.25)).rotate(-Math.PI * 0.4),
                [Bones.MeleeR]: new Pose(v2.create(0, 32)).rotate(-Math.PI * 3.5).offset(v2.create(20, 10)),
            }),
            frame(0.2, {
                [Bones.HandL]: new Pose(v2.create(20, 6.25)).rotate(-Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(-14, 16)).rotate(-Math.PI * 1.75).offset(v2.create(20, 10)),
            }),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(20, 6.25)),
                [Bones.HandR]: new Pose(v2.create(19, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 0.25).offset(v2.create(0, 0)),
            }),
            frame(0.525, {
                [Bones.HandL]: new Pose(v2.create(17, -3.25)),
                [Bones.HandR]: new Pose(v2.create(23, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 0.3).offset(v2.create(0, 0)),
            }),
            frame(0.65, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }),
        ],
        effects: [],
    },
    huntsman_catch: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.5),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 3).offset(v2.create(0, 0)),
            }, math.easeInSine),
            frame(0.25, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(Math.PI * 0.25),
                [Bones.MeleeR]: new Pose(v2.create(-20, 0)).rotate(Math.PI * 1.5).offset(v2.create(0, 0)),
            }),
            frame(0.45, {
                [Bones.HandR]: new Pose(v2.create(28, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.15).offset(v2.create(0, 0)),
            }),
            frame(0.475, {
                [Bones.HandR]: new Pose(v2.create(31, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.15).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.675, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0, "animPlaySound", { sound: "deploy" }),
            effect(0.45, "animPlaySound", { sound: "swing" }),
        ],
    },

    flip_open: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.BladeR]: new Pose().rotate(math.deg2rad(191)),
        }),
            frame(0.10, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(math.deg2rad(-20)),
                [Bones.BladeR]: new Pose().rotate(math.deg2rad(191)),
            }, math.easeOutSine),
            frame(0.35, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(math.deg2rad(16)),
                [Bones.BladeR]: new Pose().rotate(0),
            }, math.easeInSine),
            frame(0.40, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(math.deg2rad(12)),
                [Bones.BladeR]: new Pose().rotate(math.deg2rad(-7)),
            }, math.easeOutSine),
            frame(0.45, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)).rotate(math.deg2rad(5)),
                [Bones.BladeR]: new Pose().rotate(math.deg2rad(2.5)),
            }, math.easeInOutSine),
            frame(0.5, {
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.BladeR]: new Pose().rotate(0),
            }, math.easeInOutSine),
        ],
    effects: [
        effect(0.10, "animPlaySound", { sound: "swing" }),
        effect(0.35, "animPlaySound", { sound: "deploy" }),
],
},
    naginata_whirl: { // naginata animation
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(14, 14)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -2).offset(v2.create(-42.5, 0)),
            }),
            frame(0.24, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(24, 6)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.25).offset(v2.create(-42.5, 0)),
            }, math.easeOutSine),
            frame(0.33, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)).rotate(Math.PI * 0.08),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(Math.PI * 0.08),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [effect(0.05, "animPlaySound", { sound: "swing" })],
    },

    wakizashi_pull: { //wakizashi animation
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(8, -15)),
                [Bones.HandR]: new Pose(v2.create(9, -9)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.62).offset(v2.create(0, 0)),
            }),
            frame(0.10, {
                [Bones.HandL]: new Pose(v2.create(6, -16)),
                [Bones.HandR]: new Pose(v2.create(21, -3)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.55).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.25, {
                [Bones.HandL]: new Pose(v2.create(10, -14)),
                [Bones.HandR]: new Pose(v2.create(20, 17)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 0.55).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0.1, "animPlaySound", { sound: "swing" }),
        ],
    },

    // Bowie animation
    bowie_slash: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(6, -17)),
                [Bones.HandR]: new Pose(v2.create(12, -8)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.8).offset(v2.create(0, 0)),
            }),
            frame(0.09, {
                [Bones.HandL]: new Pose(v2.create(5, -17)),
                [Bones.HandR]: new Pose(v2.create(17, -6)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.72).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.27, {
                [Bones.HandL]: new Pose(v2.create(11, -14)),
                [Bones.HandR]: new Pose(v2.create(20, 18)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 0.45).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.4, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0.08, "animPlaySound", { sound: "swing" }),
        ],
    },
    //
    // Idle / Inspect Animations
    //

    karambit_frontSpin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }),
            frame(0.2, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.1),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 0.3).offset(v2.create(17.5, 5)),
            }, math.easeOutSine),
            frame(0.6, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * -0.1),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 4).offset(v2.create(17.5, 5)),
            }, math.easeInSine),
            frame(0.7, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * -0.1),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 4.5).offset(v2.create(17.5, 5)),
            }, math.easeOutSine),
            frame(0.85, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 4).offset(v2.create(0, 0)),
            }, math.easeInSine),
        ],
        effects: [
            effect(0.325, "animPlaySound", { sound: "swing" }),
            effect(0.475, "animPlaySound", { sound: "swing" }),
        ],
    },
    karambit_backSpin: {
        keyframes: [
            frame(0, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }),
            frame(0.2, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * -0.1),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(-Math.PI * 0.5).offset(v2.create(17.5, 5)),
            }, math.easeOutSine),
            frame(0.6, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.1),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 4).offset(v2.create(17.5, 5)),
            }, math.easeInSine),
            frame(0.7, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)).rotate(Math.PI * 0.1),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 4.3).offset(v2.create(17.5, 5)),
            }, math.easeOutSine),
            frame(0.85, {
                [Bones.HandR]: new Pose(v2.create(6, 20.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * 4).offset(v2.create(0, 0)),
            }, math.easeInSine),
        ],
        effects: [
            effect(0.325, "animPlaySound", { sound: "swing" }),
            effect(0.475, "animPlaySound", { sound: "swing" }),
        ],
    },
    naginata_storm: { //naginata daemon speacial animation
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }),
            frame(0.15, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(26, 4)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.25).offset(v2.create(-42.5, 0)),
            }, math.easeInSine),
            frame(0.9, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(26, 4)).rotate(Math.PI * 2),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 3.75).offset(v2.create(-42.5, 0)),
            }),
            frame(1.02, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)).rotate(Math.PI * 0.1),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(Math.PI * 2.1),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 4).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(1.14, {
                [Bones.HandL]: new Pose(v2.create(19, -7.25)),
                [Bones.HandR]: new Pose(v2.create(8.5, 24.25)).rotate(Math.PI * 2),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 4).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0.2, "animPlaySound", { sound: "swing" }),
            effect(0.55, "animPlaySound", { sound: "swing" }),
        ],
    },
    // Bayonet / Huntsman / Bowie
    knife_inspect: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.35, {
                [Bones.HandL]: new Pose(v2.create(21, 8)),
                [Bones.HandR]: new Pose(v2.create(21, 17.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.2).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.5, {
                [Bones.HandL]: new Pose(v2.create(21, -10)),
                [Bones.HandR]: new Pose(v2.create(21, 17.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.25).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.8, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(Math.PI * -0.05),
                [Bones.HandR]: new Pose(v2.create(21, 17.25)).rotate(Math.PI * -0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.925).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.85, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)).rotate(Math.PI * -0.05),
                [Bones.HandR]: new Pose(v2.create(21, 17.25)).rotate(Math.PI * -0.35),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.925).offset(v2.create(0, 0)),
            }),
            frame(1.15, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0.35, "animPlaySound", { sound: "deploy" }),
            effect(0.8, "animPlaySound", { sound: "deploy" }),
        ],
    },
    wakizashi_wipe: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }),
            // Klinge quer halten
            frame(0.30, {
                [Bones.HandL]: new Pose(v2.create(22, 7)),
                [Bones.HandR]: new Pose(v2.create(21, 18)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.25).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.85, {
                [Bones.HandL]: new Pose(v2.create(19, -16)),
                [Bones.HandR]: new Pose(v2.create(21, 18)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.25).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(0.95, {
                [Bones.HandL]: new Pose(v2.create(13, -16)),
                [Bones.HandR]: new Pose(v2.create(22, 15)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * -0.35).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
            frame(1.10, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(16, 20)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 0.6).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(1.3, {
                [Bones.HandL]: new Pose(v2.create(12, -14)),
                [Bones.HandR]: new Pose(v2.create(16, 20)),
                [Bones.MeleeR]: new Pose().rotate(Math.PI * 0.62).offset(v2.create(0, 0)),
            }),
            frame(1.55, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose().rotate(0).offset(v2.create(0, 0)),
            }, math.easeInOutSine),
        ],
        effects: [
            effect(0.30, "animPlaySound", { sound: "deploy" }),
            effect(1.00, "animPlaySound", { sound: "swing" }),
        ],
    },
    knuckles_bash: {
        keyframes: [
            frame(0, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }),
            frame(0.15, {
                [Bones.HandL]: new Pose(v2.create(16, -18)),
                [Bones.HandR]: new Pose(v2.create(16, 18)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.25).offset(v2.create(0, 0)),
            }, math.easeOutSine),
            frame(0.2, {
                [Bones.HandL]: new Pose(v2.create(16, -18)),
                [Bones.HandR]: new Pose(v2.create(16, 18)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.25).offset(v2.create(0, 0)),
            }),
            frame(0.35, {
                [Bones.HandL]: new Pose(v2.create(16, -18)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(16, 18)).rotate(Math.PI * -0.2),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.25).offset(v2.create(0, 0)),
            }, math.easeOutBounce),
            frame(0.45, {
                [Bones.HandL]: new Pose(v2.create(16, -18)).rotate(Math.PI * 0.2),
                [Bones.HandR]: new Pose(v2.create(16, 18)).rotate(Math.PI * -0.2),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(Math.PI * -0.2).offset(v2.create(0, 0)),
            }),
            frame(0.7, {
                [Bones.HandL]: new Pose(v2.create(14, -12.25)),
                [Bones.HandR]: new Pose(v2.create(14, 12.25)),
                [Bones.MeleeR]: new Pose(v2.create(0, 0)).rotate(0).offset(v2.create(0, 0)),
            }, math.easeOutQuad),
        ],
        effects: [
            effect(0.25, "animPlaySound", { sound: "idle" }),
        ],
    },
};
