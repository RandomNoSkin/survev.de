import { GameObjectDefs } from "../../../../shared/defs/register.ts";
import {
    type BulletDef,
    BulletDefs,
} from "../../../../shared/defs/gameObjects/bulletDefs";
import { type ThrowableDef } from "../../../../shared/defs/gameObjects/throwableDefs";
import { PerkProperties } from "../../../../shared/defs/gameObjects/perkDefs";
import { MapObjectDefs } from "../../../../shared/defs/register.ts";
import type { ObstacleDef } from "../../../../shared/defs/mapObjectsTyping";
import { type DamageType, GameConfig } from "../../../../shared/gameConfig";
import { Constants } from "../../../../shared/net/net";
import { ObjectType } from "../../../../shared/net/objectSerializeFns";
import { coldet } from "../../../../shared/utils/coldet";
import { collider } from "../../../../shared/utils/collider";
import { math } from "../../../../shared/utils/math";
import { assert, util } from "../../../../shared/utils/util";
import { type Vec2, v2 } from "../../../../shared/utils/v2";
import type { Game } from "../game";
import type { DamageParams, GameObject } from "./gameObject";
import type { Obstacle } from "./obstacle";
import type { Player } from "./player";

// NOTE: most of this code was copied from surviv client and bit heroes arena client
// to get bullet collision the most accurate possible

interface BulletCollision {
    type: "obstacle" | "player" | "pan";
    obj?: Player | Obstacle;
    obstacleType?: string;
    collidable: boolean;
    point: Vec2;
    normal: Vec2;
    dist: number;
    player?: Player;
    layer?: number;
}

export interface BulletParams {
    bulletType: string;
    gameSourceType: string;
    mapSourceType?: string;
    pos: Vec2;
    dir: Vec2;
    layer: number;
    damageMult: number;
    damageType: DamageType;
    shotFx?: boolean;
    shotOffhand?: boolean;
    lastShot?: boolean;
    splinter?: boolean;
    apRounds?: boolean;
    highVelocity?: boolean;
    modified?: boolean;
    shotAlt?: boolean;
    trailSaturated?: boolean;
    trailSmall?: boolean;
    trailThick?: boolean;
    varianceT?: number;
    playerId: number;
    reflectCount?: number;
    reflectObjId?: number;
    onHitFx?: string;
    clipDistance?: boolean;
    distance?: number;
    piercing?: boolean;
    pierceCount?: number;
    hasModifier?: boolean;
    speedMult?: number;
    distanceMult?: number;
    // Optional: preserve an initial speed and traveled distance when spawning
    // (used for reflections to continue acceleration state)
    initialSpeed?: number;
    initialDistanceTraveled?: number;
    falloffDistance?: number;
    /** The fired shot this bullet belongs to - kept by pierce/reflect/splinter bullets
     *  spawned from it, so accuracy counts a hit at most once per shot (see damage()). */
    shotId?: number;
}

export class BulletBarn {
    bullets: Bullet[] = [];
    newBullets: Bullet[] = [];

    constructor(public game: Game) {}

    damages: Array<DamageParams & { obj: GameObject }> = [];

    update(dt: number): void {
        let activeCount = 0;
        for (let i = 0; i < this.bullets.length; i++) {
            const bullet = this.bullets[i];
            if (bullet.active) {
                bullet.update(dt);
                activeCount++;
            }
        }

        for (let i = 0; i < this.damages.length; i++) {
            const damageRecord = this.damages[i];
            damageRecord.obj.damage(damageRecord);
        }
        this.damages.length = 0;

        // free some bullets if pool is too big
        if (this.bullets.length > 512 && activeCount < this.bullets.length / 2) {
            this.bullets = this.bullets.filter((b) => b.active);
        }

        // console.log("allocated:", this.bullets.length, "active:", activeCount)
    }

    flush(): void {
        for (let i = 0; i < this.newBullets.length; i++) {
            this.newBullets[i].sentToClient = true;
        }
        this.newBullets.length = 0;
    }

    fireBullet(params: BulletParams): Bullet {
        this.game.map.clampToMapBounds(params.pos);

        // sentToClient check to make sure bullets that are created and die immediatly
        // go through a net-tick first, so their data is not overwritten by the init call
        let bullet = this.bullets.find((b) => !b.active && b.sentToClient);
        if (!bullet) {
            bullet = new Bullet(this);
            this.bullets.push(bullet);
        }
        bullet.init(params);

        this.newBullets.push(bullet);

        const bulletDef = GameObjectDefs.typeToDefSafe(params.bulletType) as BulletDef;
        if (bulletDef.addFlare) {
            this.game.planeBarn.addAirdrop(params.pos, true);
            this.game.rules?.onAirdropCalled?.(params.playerId, params.pos, false);
        }
        if(bulletDef.addSupplyFlare){
            this.game.planeBarn.addSupplyDrop(params.pos, true, "supply_crate_01");
            this.game.rules?.onAirdropCalled?.(params.playerId, params.pos, true);
        }

        return bullet;
    }
}

export class Bullet {
    alive = false;
    active = false;
    shotId = 0;

    distanceTraveled!: number;
    falloffDistance!: number;
    sentToClient!: boolean;
    collided!: boolean;
    playerId!: number;
    player?: Player;
    pos!: Vec2;
    endPos!: Vec2;
    clientEndPos!: Vec2;
    dir!: Vec2;
    bulletType!: string;
    layer!: number;
    varianceT!: number;
    speedVariance!: number;
    distAdjIdx!: number;
    clipDistance!: boolean;
    distance!: number;
    maxDistance!: number;
    shotFx!: boolean;
    baseSpeed!: number;
    accelerating!: number;
    shotSourceType!: string;
    mapSourceType!: string;
    shotOffhand!: boolean;
    lastShot!: boolean;
    reflectCount!: number;
    reflectObjId!: number;
    hasSpecialFx!: boolean;
    shotAlt!: boolean;
    splinter!: boolean;
    apRounds!: boolean;
    highVelocity!: boolean;
    modified!: boolean;
    combatStims = false;
    piercing!: boolean;
    pierceCount!: number;
    canPierce!: boolean;
    trailSaturated!: boolean;
    trailSmall!: boolean;
    trailThick!: boolean;
    startPos!: Vec2;
    speed!: number;
    damageSelf!: boolean;
    damage!: number;
    damageMult!: number;
    hasModifier!: boolean;
    speedMult!: number;
    distanceMult!: number;
    onHitFx?: string;
    hasOnHitFx!: boolean;
    damageType!: DamageType;
    isShrapnel!: boolean;
    skipCollision!: boolean;
    reflected!: boolean;
    canReflect!: boolean;

    constructor(public bulletManager: BulletBarn) {}

    init(params: BulletParams) {
        this.alive = true;
        this.active = true;
        this.collided = false;
        this.distanceTraveled = params.initialDistanceTraveled ?? 0;
        this.sentToClient = false;
        // this.serialized = false; // TODO: cache bullet serialization?

        const bulletDef = GameObjectDefs.typeToDefSafe(params.bulletType) as BulletDef;

        const variance = 1 + (params.varianceT ?? 1) * bulletDef.variance;

        const maxPierce = bulletDef.maxPierce ?? GameConfig.bullet.maxPierce;

        this.layer = params.layer;
        this.pos = v2.copy(params.pos);
        this.dir = v2.normalize(params.dir);
        this.playerId = params.playerId;
        this.startPos = v2.copy(params.pos);
        this.bulletType = params.bulletType;
        this.reflectCount = params.reflectCount ?? 0;
        this.reflectObjId = params.reflectObjId ?? 0;
        this.reflected = false;
        this.lastShot = params.lastShot ?? false;
        this.speedMult = params.speedMult ?? 1;
        this.distanceMult = params.distanceMult ?? 1;
        this.baseSpeed = bulletDef.speed;
        this.accelerating = bulletDef.accelerating ?? 0;
        this.speedVariance = variance;
        this.speed = params.initialSpeed ?? (this.baseSpeed * this.speedMult * this.speedVariance);
        this.hasModifier =
            this.speedMult !== 1 || this.distanceMult !== 1 || this.accelerating !== 0;
        this.onHitFx = bulletDef.onHit ?? params.onHitFx;
        this.canReflect = this.onHitFx !== "explosion_rounds";

        this.hasOnHitFx = !!this.onHitFx;

        const player = this.bulletManager.game.objectRegister.getById(this.playerId);
        if (player?.__type === ObjectType.Player) {
            this.player = player;
        } else {
            this.player = undefined;
        }

        // Add random jitter to the bullet distance. This makes spray patterns
        // for low spread, high rate-of-fire guns like the vector look better.
        //
        // Don't apply the jitter on shotguns as they have inherent jitter
        // due to how the player computes the shot start position.
        const distAdjIdxMax = 16;
        const distAdjIdx = !bulletDef.noDistAdj
            ? util.randomInt(0, distAdjIdxMax)
            : distAdjIdxMax / 2;
        const distAdj = math.remap(distAdjIdx, 0, distAdjIdxMax, -1.0, 1.0);

        let distance =
            bulletDef.distance /
            Math.pow(GameConfig.bullet.reflectDistDecay, this.reflectCount);
        if (params.clipDistance) {
            distance = math.min(
                bulletDef.distance * (params.distanceMult ?? 1),
                params.distance!,
            );
            // we don't want it to be multiplied twice
            params.distanceMult = 1;
        }

        this.shotSourceType = params.gameSourceType;
        this.shotId = params.shotId ?? 0;
        this.mapSourceType = params.mapSourceType ?? "";
        this.damageType = params.damageType;
        this.damageMult = params.damageMult;
        this.shotFx = params.shotFx ?? false;
        this.shotOffhand = params.shotOffhand ?? false;
        this.shotAlt = params.shotAlt ?? false;
        this.splinter = params.splinter ?? false;
        this.apRounds = params.apRounds ?? false;
        this.highVelocity = params.highVelocity ?? false;
        this.modified = params.modified ?? false;
        this.piercing = params.piercing ?? bulletDef.piercing ?? false;
        this.pierceCount = params.pierceCount ?? 0;
        this.canPierce = this.piercing && this.pierceCount < maxPierce;
        this.trailSaturated = params.trailSaturated ?? false;
        this.trailSmall = params.trailSmall ?? false;
        this.trailThick = params.trailThick ?? false;
        this.varianceT = params.varianceT ?? 1;
        this.distAdjIdx = distAdjIdx;
        this.distanceMult = params.distanceMult ?? 1;
        this.distance = this.maxDistance = math.clamp(
            distance * this.distanceMult * variance + distAdj,
            0,
            Constants.MaxPosition,
        );
        this.falloffDistance = params.falloffDistance ?? this.distance;
        this.clipDistance = !!params.clipDistance;
        this.endPos = v2.add(params.pos, v2.mul(this.dir, this.distance));
        this.clientEndPos = v2.copy(this.endPos);
        this.damage = bulletDef.damage * this.damageMult;
        this.skipCollision = !!bulletDef.skipCollision;
        this.isShrapnel = bulletDef.shrapnel;

        this.damageSelf = this.reflectCount > 0 || this.isShrapnel;
        this.hasSpecialFx =
            this.shotAlt ||
            this.splinter ||
            this.apRounds ||
            this.highVelocity ||
            this.modified ||
            this.trailSaturated ||
            this.trailSmall ||
            this.trailThick ||
            this.canPierce;

        const nearbyObjs = this.bulletManager.game.grid.intersectLineSegment(
            this.pos,
            this.endPos,
        );
        const colIds: Array<{
            obj: Obstacle;
            pos: Vec2;
            nrm: Vec2;
            dist: number;
        }> = [];

        for (let i = 0; i < nearbyObjs.length; i++) {
            const obj = nearbyObjs[i] as Obstacle;

            if (
                obj.__type !== ObjectType.Obstacle ||
                obj.dead ||
                obj.height < GameConfig.bullet.height ||
                !util.sameLayer(obj.layer, this.layer) ||
                obj.__id === this.reflectObjId
            ) {
                continue;
            }

            const res = collider.intersectSegment(obj.collider, this.pos, this.endPos);

            if (res) {
                const dist = v2.lengthSqr(v2.sub(res.point, this.pos));
                colIds.push({
                    obj,
                    pos: res.point,
                    nrm: res.normal,
                    dist,
                });
            }
        }

        colIds.sort((a, b) => a.dist - b.dist);

        // Clamp end pos to the map boundaries if the bullet
        // has an onHit effect
        if (this.hasOnHitFx) {
            const res = coldet.intersectSegmentAabb2(
                this.startPos,
                this.endPos,
                this.bulletManager.game.map.bounds.min,
                this.bulletManager.game.map.bounds.max,
            );
            if (res) {
                const dist = v2.length(v2.sub(res.point, this.startPos));
                this.endPos = res.point;
                this.clientEndPos = res.point;
                this.distance = dist;
                this.maxDistance = dist;
                this.clipDistance = true;
            }
        }

        // Store furthest possible travel distance to
        // an indestructible obstacle for the client.
        let maxDistance = this.distance;
        for (let i = 0; i < colIds.length; i++) {
            const col = colIds[i];
            const obj = col.obj;
            if (obj && !obj.destructible) {
                maxDistance = Math.sqrt(col.dist);
                break;
            }
        }
        this.clientEndPos = v2.add(this.startPos, v2.mul(this.dir, maxDistance));
    }

    update(dt: number): void {
        const posOld = v2.copy(this.pos);
        const distLeft = this.distance - v2.length(v2.sub(this.startPos, this.pos));
        if (this.accelerating !== 0) {
            this.speed =
                this.baseSpeed *
                this.speedMult *
                this.speedVariance *
                Math.exp(this.accelerating * this.distanceTraveled);
        }
        const moveDist = math.min(distLeft, dt * this.speed);
        this.distanceTraveled += moveDist;

        v2.set(this.pos, v2.add(this.pos, v2.mul(this.dir, moveDist)));

        const map = this.bulletManager.game.map;
        if (!coldet.testPointAabb(this.pos, map.bounds.min, map.bounds.max)) {
            this.alive = false;
            map.clampToMapBounds(this.pos);
        }

        this.checkForCollisions(posOld);

        // Check if bullet has reached the maximun distance - also when its own path (from
        // startPos) is used up: a bounced bullet carries the distance travelled before the
        // bounce (initialDistanceTraveled), so with a short clipped distance (a USAS shot
        // aimed at a barrel: just the bit left to the cursor) the total never matched and
        // the bullet stood still forever instead of exploding
        if (math.eqAbs(this.distanceTraveled, this.distance, 0.001) || distLeft - moveDist <= 0.001) {
            this.alive = false;
            // Explosive rounds peter out
            if (this.onHitFx === "explosion_rounds") {
                this.onHitFx = "";
            }
        }

        if (!this.alive && !this.reflected) {
            const def = GameObjectDefs.typeToDefSafe(this.bulletType) as BulletDef;

            // Spawn projectiles if defined
            if (def.projType) {
                const projDef = GameObjectDefs.typeToDefSafe(def.projType) as ThrowableDef;
                assert(
                    projDef.type === "throwable",
                    `Invalid projectile type: ${def.projType}`,
                );
                const projCount = def.projCount ?? 1;
                const projSpeed = def.projSpeed ?? projDef.throwPhysics.speed;
                const projFuseTime = def.projFuseTime ?? projDef.fuseTime;
                const projSpread = def.projSpread ?? 0.2;

                for (let i = 0; i < projCount; i++) {
                    const throwDir = v2.rotate(
                        this.dir,
                        math.deg2rad(util.random(-0.5, 0.5) * projSpread),
                    );
                    this.bulletManager.game.projectileBarn.addProjectile(
                        this.playerId,
                        def.projType,
                        v2.copy(this.pos),
                        0.5,
                        this.layer,
                        v2.mul(throwDir, projSpeed),
                        projFuseTime,
                        this.damageType,
                        throwDir,
                        this.shotSourceType,
                    );
                }
            }

            if (def.spawnBulletType) {
                const typeAmount = def.spawnBulletType.length;
                for (let i = 0; i < typeAmount; i++) {

                    
                    const spawnDef = GameObjectDefs.typeToDefSafe(def.spawnBulletType[i].bulletType) as BulletDef;
                    assert(
                        spawnDef.type === "bullet",
                        `Invalid spawned bullet type: ${def.spawnBulletType}`,
                    );
                    
                    const spawnCount = def.spawnBulletType[i].count ?? 1;
                    const spawnSpread = def.spawnBulletSpread ?? 0;
                    const spawnSpeed = def.spawnBulletSpeed ?? spawnDef.speed;
                    const spawnSpeedMult = spawnSpeed / spawnDef.speed;

                    for (let j = 0; j < spawnCount; j++) {
                        const spawnDir = v2.rotate(
                            this.dir,
                            math.deg2rad(util.random(-0.5, 0.5) * spawnSpread),
                        );
                        this.bulletManager.fireBullet({
                            playerId: this.playerId,
                            shotId: this.shotId,
                            bulletType: def.spawnBulletType[i].bulletType,
                            gameSourceType: this.shotSourceType,
                            mapSourceType: this.mapSourceType,
                            damageType: this.damageType,
                            pos: v2.copy(this.pos),
                            dir: spawnDir,
                            layer: this.layer,
                            damageMult: this.damageMult,
                            speedMult: spawnSpeedMult,
                            distanceMult: 1,
                            shotFx: false,
                            shotOffhand: this.shotOffhand,
                            modified: this.modified,
                            lastShot: false,
                            reflectCount: 0,
                            reflectObjId: 0,
                        });
                    }
                }
            }

            // Spawn explosion if defined
            if (this.onHitFx) {
                // explosion_rounds_sg has lower volume and is used for shotguns
                // since they spawn a bunch of explosions at once
                if (this.onHitFx === "explosion_rounds" && def.useExplosiveRoundsAlt) {
                    this.onHitFx = "explosion_rounds_sg";
                }

                this.bulletManager.game.explosionBarn.addExplosion(
                    this.onHitFx,
                    this.damageMult,
                    // spawn the explosion a bit behind the bullet so it won't spawn inside obstacles
                    v2.sub(this.pos, v2.mul(this.dir, 0.01)),
                    this.layer,
                    {
                        source: this.player,
                        gameSourceType: this.shotSourceType,
                        weaponSourceType: this.shotSourceType,
                        mapSourceType: this.mapSourceType,
                        damageType: this.damageType,
                    },
                );
            }
        }

        // set active at the end of the update because:
        // new bullets may be created inside this update call from the `reflect` method
        // so if we check for alive instead of active, the new bullet may be the one we are
        // currently updating
        if (!this.alive) {
            this.active = false;
        }
    }

    checkForCollisions(posOld: Vec2): void {
        if (this.skipCollision) return;

        const collisions: BulletCollision[] = [];

        const objects = this.bulletManager.game.grid.intersectLineSegment(
            posOld,
            this.pos,
        );

        for (let i = 0; i < objects.length; i++) {
            const obj = objects[i];

            if (obj.__type === ObjectType.Obstacle) {
                if (
                    obj.dead ||
                    !util.sameLayer(obj.layer, this.layer) ||
                    obj.height < GameConfig.bullet.height ||
                    obj.__id === this.reflectObjId
                ) {
                    continue;
                }

                const res = collider.intersectSegment(obj.collider, posOld, this.pos);
                if (res) {
                    collisions.push({
                        type: "obstacle",
                        obj: obj,
                        obstacleType: obj.type,
                        collidable: obj.collidable,
                        point: res.point,
                        normal: res.normal,
                        dist: v2.lengthSqr(v2.sub(res.point, this.startPos)),
                    });
                }
            } else if (obj.__type === ObjectType.Player) {
                if (
                    !(
                        !obj.dead &&
                        (util.sameLayer(obj.layer, this.layer) || 2 & obj.layer) &&
                        (obj.__id !== this.playerId || this.damageSelf) &&
                        obj.__id !== this.reflectObjId
                    )
                ) {
                    continue;
                }

                if (
                    obj.hasPerk("windwalk")
                    && obj.hasteType != GameConfig.HasteType.Windwalk // can't stack windwalk
                    && v2.distance(this.pos, obj.pos) <= PerkProperties.windwalk.maxTriggerDistance
                    && this.player?.teamId !== obj.teamId // bullet shooter or its teammates cant give the shooter winwalk
                ) {
                    obj.giveHaste(GameConfig.HasteType.Windwalk, PerkProperties.windwalk.hasteDuration);
                }

                let panCollision = null;
                if (obj.hasActivePan()) {
                    const p = obj;
                    const panSeg = p.getPanSegment()!;
                    const oldSegment = math.transformSegment(
                        panSeg.p0,
                        panSeg.p1,
                        p.posOld,
                        p.dirOld,
                    );
                    const newSegment = math.transformSegment(
                        panSeg.p0,
                        panSeg.p1,
                        p.pos,
                        p.dir,
                    );
                    const newIntersection = coldet.intersectSegmentSegment(
                        posOld,
                        this.pos,
                        oldSegment.p0,
                        oldSegment.p1,
                    );
                    const oldIntersection = coldet.intersectSegmentSegment(
                        posOld,
                        this.pos,
                        newSegment.p0,
                        newSegment.p1,
                    );
                    const finalIntersection = oldIntersection || newIntersection;
                    if (finalIntersection) {
                        const segment = newIntersection ? newSegment : oldSegment;
                        const normal = v2.normalize(
                            v2.perp(v2.sub(segment.p1, segment.p0)),
                        );
                        panCollision = {
                            point: v2.add(
                                finalIntersection.point,
                                v2.mul(v2.neg(this.dir), 0.2),
                            ),
                            normal: normal,
                        };
                    }
                }
                const collision = coldet.intersectSegmentCircle(
                    posOld,
                    this.pos,
                    obj.pos,
                    obj.rad,
                );
                if (
                    collision &&
                    (!panCollision ||
                        v2.lengthSqr(v2.sub(collision.point, this.startPos)) <
                            v2.lengthSqr(v2.sub(panCollision.point, this.startPos)))
                ) {
                    collisions.push({
                        type: "player",
                        player: obj,
                        point: collision.point,
                        normal: collision.normal,
                        layer: obj.layer,
                        collidable: true,
                        dist: v2.lengthSqr(v2.sub(collision.point, this.startPos)),
                    });
                    if (obj.hasPerk("steelskin")) {
                        const point = v2.add(
                            collision.point,
                            v2.mul(collision.normal, 0.1),
                        );
                        collisions.push({
                            type: "pan",
                            point,
                            normal: collision.normal,
                            layer: obj.layer,
                            collidable: false,
                            obj: obj,
                            dist: v2.lengthSqr(v2.sub(point, this.startPos)),
                        });
                    }
                } else if (panCollision) {
                    collisions.push({
                        type: "pan",
                        point: panCollision.point,
                        normal: panCollision.normal,
                        layer: obj.layer,
                        collidable: true,
                        dist: v2.lengthSqr(v2.sub(panCollision.point, this.startPos)),
                    });
                }
                if (collision || panCollision) {
                    break;
                }
            } else if (obj.__type === ObjectType.Projectile) {
                const projDef = GameObjectDefs.typeToDefSafe(obj.type) as ThrowableDef;
                if (
                    projDef?.proximityMine &&
                    obj.mineArmed &&
                    !obj.mineTriggered &&
                    util.sameLayer(obj.layer, this.layer)
                ) {
                    // shooting an armed proximity mine trips it; the bullet keeps going
                    // shrapnel trips the mine when flying near it; aimed shots
                    // need a more-or-less direct hit
                    const hitRad = this.isShrapnel ? 3 : math.max(obj.rad, 1);
                    const res = coldet.intersectSegmentCircle(
                        posOld,
                        this.pos,
                        obj.pos,
                        hitRad,
                    );
                    if (res) {
                        obj.triggerMine();
                    }
                }
            }
        }

        if (!collisions.length) return;

        collisions.sort((a, b) => {
            return a.dist - b.dist;
        });

        let shooterDead = false;
        const player = this.player;
        if (player && (player.dead || player.downed)) {
            shooterDead = true;
        }
        let hit = false;

        let finalDamage = this.damage;
        finalDamage *= 1 / (this.reflectCount + 1);

        if (GameConfig.bullet.falloff) {
            const def = BulletDefs[this.bulletType];
            const distT = math.clamp(this.distanceTraveled / this.falloffDistance, 0, 1);
            const falloff = math.remap(distT, 0, 1, 1, def.falloff);
            finalDamage *= falloff;
            finalDamage *= falloff; // Apply falloff twice for exponential damage dropoff to stop excessive damage from short range guns like vector

            if (def.falloffUpperMax !== undefined && finalDamage > def.falloffUpperMax) {
                finalDamage = def.falloffUpperMax;
            }

            const falloffStartDist = 55;    // Start penalty after 55 units
            const falloffIncrement = 1;     // Penalty every 1 units beyond
            const falloffRate = 0.065;        // -6.5% per increment

            if (this.distanceTraveled > falloffStartDist) {
                const incrementsPastThreshold = Math.floor(
                    (this.distanceTraveled - falloffStartDist) / falloffIncrement
                );
                // Apply penalty multiplicatively (e.g., 0.9 for 60 units, 0.8 for 65 units...)
                finalDamage *= Math.max(1 - (incrementsPastThreshold * falloffRate), 0.2); // Math.max makes sure to prevent bullets from doing 0 damage (0.2 is 20% min dmg)
            }

        }
        const bulletDef = GameObjectDefs.typeToDefSafe(this.bulletType) as BulletDef;

        for (let i = 0; i < collisions.length; i++) {
            const col = collisions[i];

            if (col.type == "obstacle") {
                const obstacle = col.obj! as Obstacle;
                const mapDef = MapObjectDefs.typeToDef(col.obstacleType!) as ObstacleDef;

                const def = GameObjectDefs.typeToDefSafe(this.bulletType) as BulletDef;
                // AP Obstacle Multiplier Buff
                let obstacleMult = def.obstacleDamage;
                if (this.apRounds) {
                    obstacleMult *= PerkProperties.ap_rounds.obstacleMult;
                }

                this.bulletManager.damages.push({
                    obj: col.obj!,
                    gameSourceType: this.shotSourceType,
                    weaponSourceType: this.shotSourceType,
                    mapSourceType: this.mapSourceType,
                    damageType: this.damageType,
                    source: this.player,
                    amount: finalDamage * obstacleMult,
                    dir: this.dir,
                });

                if (this.piercing && col.collidable && obstacle.destructible && !mapDef.reflectBullets) {
                    const def = GameObjectDefs.typeToDefSafe(this.bulletType) as BulletDef;
                    const pierceDamageMult = def.pierceDamageMult ?? 0.5;
                    const pierceDistanceMult = def.pierceDistanceMult ?? 0.5;
                    const remainingDistance = this.distance - v2.length(v2.sub(col.point, this.startPos));
                    const maxPierce = def.maxPierce ?? GameConfig.bullet.maxPierce;

                    if (
                        remainingDistance > 0 &&
                        this.pierceCount < maxPierce
                    ) {
                        this.bulletManager.fireBullet({
                            bulletType: this.bulletType,
                            shotId: this.shotId,
                            gameSourceType: this.shotSourceType,
                            mapSourceType: this.mapSourceType,
                            pos: col.point,
                            dir: this.dir,
                            layer: this.layer,
                            damageType: this.damageType,
                            playerId: this.playerId,
                            damageMult: this.damageMult * pierceDamageMult,
                            speedMult: this.speedMult,
                            distanceMult: this.distanceMult,
                            shotFx: false,
                            shotOffhand: this.shotOffhand,
                            shotAlt: false,
                            splinter: false,
                            apRounds: this.apRounds,
                            highVelocity: this.highVelocity,
                            modified: this.modified,
                            piercing: this.piercing,
                            pierceCount: this.pierceCount + 1,
                            trailSaturated: this.trailSaturated,
                            trailSmall: this.trailSmall,
                            trailThick: this.trailThick,
                            reflectCount: 0,
                            reflectObjId: col.obj!.__id,
                            onHitFx: this.onHitFx,
                            varianceT: this.varianceT,
                            clipDistance: true,
                            distance: remainingDistance * pierceDistanceMult,
                            falloffDistance: this.falloffDistance,
                            initialDistanceTraveled: this.distanceTraveled,
                            initialSpeed: this.speed
                        });
                    }
                } else if (mapDef.reflectBullets || bulletDef.alwaysReflect) {
                    this.reflect(col.point, col.normal, col.obj!.__id);
                }

                // Continue travelling if non-collidable
                hit = col.collidable;
            } else if (col.type == "player") {
                if (!shooterDead) {
                    const isHighValueTarget =
                        this.player?.hasPerk("targeting") && col.player!.perks.length;

                    let multiplier = 1;
                    if (isHighValueTarget) {
                        multiplier *= PerkProperties.targeting.damageMult;
                    }

                    const bulletDef = GameObjectDefs.typeToDefSafe(this.bulletType) as BulletDef;
                    const isSourceTeammate =
                        !!player && player.teamId === col.player!.teamId;

                    if (
                        !isSourceTeammate &&
                        bulletDef.freezeAmount !== undefined &&
                        bulletDef.freezeDuration !== undefined &&
                        bulletDef.freezeDuration > 0
                    ) {
                        const playerRot = Math.atan2(col.player!.dir.y, col.player!.dir.x);
                        const collRot = -Math.atan2(col.normal.y, col.normal.x);
                        const ori =
                            (math.radToOri(playerRot) + math.radToOri(collRot) + 2) % 4;

                        col.player!.freeze(
                            ori,
                            bulletDef.freezeDuration,
                            bulletDef.freezeAmount,
                            // onHitFx is always an explosion type when set; bullets
                            // without one (mac10 [+]) freeze without a sprite.
                            this.onHitFx ?? "",
                        );
                    }

                    this.bulletManager.damages.push({
                        obj: col.player!,
                        shotId: this.shotId,
                        gameSourceType: this.shotSourceType,
                        weaponSourceType: this.shotSourceType,
                        mapSourceType: this.mapSourceType,
                        source: this.player,
                        damageType: this.damageType,
                        amount: multiplier * finalDamage,
                        dir: this.dir,
                        isExplosion: this.isShrapnel,
                        armorPenetration: this.apRounds
                            ? PerkProperties.ap_rounds.armorPenetration
                            : undefined,
                    });
                }
                hit = col.collidable;
            } else if (col.type == "pan") {
                hit = col.collidable;
                this.reflect(col.point, col.normal, col.obj?.__id ?? 0);
            }
            if (hit) {
                this.pos = col.point;
                this.alive = false;
                break;
            }
        }
    }

    reflect(pos: Vec2, normal: Vec2, objId: number) {
        if (!this.canReflect) return;
        if (this.reflectCount >= GameConfig.bullet.maxReflect) return;
        if (this.reflected) return;
        this.reflected = true;

        const dot = v2.dot(this.dir, normal);
        const dir = v2.add(v2.mul(normal, dot * -2), this.dir);

        let distance = this.distance;
        if (this.clipDistance) {
            distance =
                math.max(1, this.distance - v2.length(v2.sub(pos, this.startPos))) /
                Math.pow(GameConfig.bullet.reflectDistDecay, this.reflectCount);
        }
        
        this.bulletManager.fireBullet({
            bulletType: this.bulletType,
            shotId: this.shotId,
            gameSourceType: this.shotSourceType,
            mapSourceType: this.mapSourceType,
            pos,
            dir,
            layer: this.layer,
            hasModifier: this.hasModifier,
            damageMult: this.damageMult,
            speedMult: this.speedMult,
            distanceMult: this.distanceMult,
            shotFx: false,
            reflectCount: this.reflectCount + 1,
            reflectObjId: objId,
            playerId: this.playerId,
            damageType: this.damageType,
            shotAlt: this.shotAlt,
            splinter: this.splinter,
            apRounds: this.apRounds,
            highVelocity: this.highVelocity,
            piercing: this.piercing,
            pierceCount: this.pierceCount,
            trailSaturated: this.trailSaturated,
            trailSmall: this.trailSmall,
            trailThick: this.trailThick,
            onHitFx: this.onHitFx,
            varianceT: this.varianceT,
            clipDistance: this.clipDistance,
            distance: distance,
            // preserve current velocity/acceleration state on reflection
            initialSpeed: this.speed,
            initialDistanceTraveled: this.distanceTraveled,
            falloffDistance: this.falloffDistance,
        });
    }
}
