import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { type GunDef, GunDefs } from "../../../shared/defs/gameObjects/gunDefs";
import type { MeleeDef } from "../../../shared/defs/gameObjects/meleeDefs";
import { PerkProperties } from "../../../shared/defs/gameObjects/perkDefs";
import {
    type ThrowableDef,
    ThrowableDefs,
} from "../../../shared/defs/gameObjects/throwableDefs";
import { GameConfig, type InventoryItem, WeaponSlot } from "../../../shared/gameConfig";
import * as net from "../../../shared/net/net";
import { ObjectType } from "../../../shared/net/objectSerializeFns";
import { coldet } from "../../../shared/utils/coldet";
import { collider } from "../../../shared/utils/collider";
import { collisionHelpers } from "../../../shared/utils/collisionHelpers";
import { math } from "../../../shared/utils/math";
import { assert, util } from "../../../shared/utils/util";
import { type Vec2, v2 } from "../../../shared/utils/v2";
import type { BulletParams } from "../game/objects/bullet";
import type { GameObject } from "../game/objects/gameObject";
import type { Player } from "../game/objects/player";
import type { Projectile } from "./objects/projectile";

/**
 * List of throwables to cycle based on the definition `inventoryOrder`
 */
export const throwableList = Object.keys(ThrowableDefs).filter((a) => {
    const def = ThrowableDefs[a];
    // Trying to pickup a throwable that has no `handImg` will crash the client
    // so filter them out
    return "handImg" in def && "equip" in def.handImg!;
});

throwableList.sort((a, b) => {
    const aDef = ThrowableDefs[a];
    const bDef = ThrowableDefs[b];
    return aDef.inventoryOrder - bDef.inventoryOrder;
});

export class WeaponManager {
    player: Player;

    private _curWeapIdx = 2;

    lastWeaponIdx = 0;

    get curWeapIdx(): number {
        return this._curWeapIdx;
    }

    weapons: Array<{
        type: string;
        ammo: number;
        cooldown: number;
        recoilTime: number;
        shotCount: number;
        backpackFed?: boolean;
        // Granaten-Launcher (modified_hk416_grenade): in der Kammer geladener
        // Wurfwaffen-Typ und das gestashte Magazin des inaktiven Modus.
        loadedThrowable?: string;
        secondaryClip?: number;
    }> = [];

    scheduledReload = false;

    bursts: number[] = [];
    offHand = false;

    meleeAttacks: number[] = [];

    meleeAnimCooldown = 0;

    cookingThrowable = false;
    cookTicker = 0;

    get activeWeapon(): string {
        return this.weapons[this.curWeapIdx].type;
    }

    constructor(player: Player) {
        this.player = player;

        for (let i = 0; i < WeaponSlot.Count; i++) {
            this.weapons.push({
                type: GameConfig.WeaponType[i] === "melee" ? "fists" : "",
                ammo: 0,
                cooldown: 0,
                recoilTime: Infinity,
                shotCount: 0,
                backpackFed: false,
                loadedThrowable: undefined,
                secondaryClip: undefined,
            });
        }
    }

    /**
     *
     * @param idx index being swapped to
     * @param cancelAction cancels current action if true
     * @param shouldReload will attempt automatic reload at 0 ammo if true
     * @param changeCooldown Weather to change the weapons cooldown, used by SwapWeapSlots to keep them the same
     * @returns
     */
    setCurWeapIndex(
        idx: number,
        cancelAction = true,
        cancelSlowdown = true,
        forceSwitch = false,
        changeCooldown = true,
    ): void {
        // if current slot is invalid and next too, switch to melee
        if (!this.activeWeapon && !this.weapons[idx].type) {
            idx = WeaponSlot.Melee;

            if (!this.weapons[idx].type) {
                this.weapons[idx].type = "fists";
                this.weapons[idx].cooldown = 0;
            }
            forceSwitch = true;
        }

        if (idx === this._curWeapIdx) return;
        if (this.weapons[idx].type === "") return;

        const curWeaponDef = this.player.game.weaponStats.def(this.activeWeapon) as
            | GunDef
            | MeleeDef
            | ThrowableDef;
        /*  Code that prevents switching guns mid burst, commented out to allow the player more control over burst guns
        if (
            curWeaponDef?.type === "gun" &&
            curWeaponDef.fireMode === "burst" &&
            this.bursts.length &&
            !forceSwitch
        )
            return;
*/
        // Release a cooked throwable BEFORE the slot changes (same as upstream). Doing it
        // afterwards — which is what the `curWeapIdx != Throwable` branch in update() ends
        // up doing a tick later — makes the server play the Throw anim while a melee/gun
        // is already equipped. The client then runs the throw anim's effects against the
        // new weapon def and dies on `typeToDef(activeWeapon, "throwable")`, taking down
        // the client of everyone who could see the throw.
        if (this.cookingThrowable && idx !== WeaponSlot.Throwable) {
            this.throwThrowable(true);
        }

        this.player.cancelAnim();

        if (cancelSlowdown) {
            this.player.shotSlowdownTimer = 0;
        }
        this.bursts.length = 0;
        this.meleeAttacks.length = 0;
        this.player.meleeSlowdownTimer = 0;
        this.scheduledReload = false;

        this.player.recoilTicker = 0;

        const curWeapon = this.weapons[this.curWeapIdx];
        const nextWeapon = this.weapons[idx];
        let effectiveSwitchDelay = 0;

        if (curWeapon.type && nextWeapon.type && changeCooldown) {
            // ensure that player is still holding both weapons (didnt drop one)
            const nextWeaponDef = this.player.game.weaponStats.def(this.weapons[idx].type) as
                | GunDef
                | MeleeDef
                | ThrowableDef;

            const swappingToGun = nextWeaponDef.type == "gun";

            effectiveSwitchDelay = swappingToGun ? nextWeaponDef.switchDelay : 0;

            if (this.player.freeSwitchTimer < 0) {
                effectiveSwitchDelay = GameConfig.player.baseSwitchDelay;
                this.player.freeSwitchTimer = GameConfig.player.freeSwitchCooldown;
            }

            if (
                swappingToGun
                && nextWeaponDef.deployGroup !== undefined
                && (curWeaponDef as GunDef).deployGroup !== undefined
                && nextWeaponDef.deployGroup === (curWeaponDef as GunDef).deployGroup
                && curWeapon.cooldown > 0
            ) {
                effectiveSwitchDelay = nextWeaponDef.switchDelay;
            } else if (nextWeaponDef.type === "melee") {
                effectiveSwitchDelay = math.max(
                    nextWeapon.cooldown,
                    nextWeaponDef.switchDelay,
                );
            }

            nextWeapon.cooldown = effectiveSwitchDelay;
        }

        this.lastWeaponIdx = this._curWeapIdx;
        this._curWeapIdx = idx;
        // Reset preserve counter on weapon switch so the preserve pattern restarts
        if (this.weapons[idx]) this.weapons[idx].shotCount = 0;
        if (cancelAction) {
            this.player.cancelAction();
        }

        this.player.wearingPan = false;
        if (
            this.weapons[WeaponSlot.Melee].type === "pan" &&
            this.activeWeapon !== "pan"
        ) {
            this.player.wearingPan = true;
        }

        if (
            GameConfig.WeaponType[idx] === "gun" &&
            this.weapons[idx].ammo <= 0 &&
            this.player.actionType !== GameConfig.Action.UseItem
        ) {
            this.scheduledReload = true;
        }

        if (idx === this.curWeapIdx && WeaponSlot[idx] == "gun") {
            this.offHand = false;
        }

        const deployedWeaponType = this.weapons[idx].type;
        if (
            deployedWeaponType
            && (this.player.game.weaponStats.def(deployedWeaponType) as MeleeDef | undefined)?.type === "melee"
        ) {
            this.playMeleeDeployAnim();
        }

        this.player.setDirty();
        this.player.weapsDirty = true;
    }

    swapWeaponSlots() {
        const primary = {
            ...this.weapons[WeaponSlot.Primary],
        };
        const secondary = {
            ...this.weapons[WeaponSlot.Secondary],
        };

        this.weapons[WeaponSlot.Primary] = secondary;
        this.weapons[WeaponSlot.Secondary] = primary;

        if (
            this.curWeapIdx == WeaponSlot.Primary ||
            this.curWeapIdx == WeaponSlot.Secondary
        ) {
            const newIdx = this.curWeapIdx ^ 1;

            this.lastWeaponIdx = this._curWeapIdx;
            assert(this.weapons[newIdx].type);
            this._curWeapIdx = newIdx;
        }

        this.player.weapsDirty = true;
    }

    setWeapon(idx: number, type: string, ammo: number) {
        const weaponDef = this.player.game.weaponStats.def(type);
        const isMelee = idx === WeaponSlot.Melee;

        // non melee weapons can be set to empty strings to clear the slot
        if (!isMelee && type !== "") {
            assert(
                weaponDef?.type === "gun" ||
                    weaponDef?.type === "melee" ||
                    weaponDef?.type === "throwable",
            );
        }
        if (
            isMelee
            && (this.player.animType === GameConfig.Anim.DeployMelee
                || this.player.animType === GameConfig.Anim.IdleMelee)
        ) {
            this.player.cancelAnim();
        }

        // can't wear pan if you're replacing it with another melee
        if (this.weapons[idx].type == "pan") {
            this.player.wearingPan = false;
            this.player.setDirty();
        }

        const newPerk = weaponDef && "perk" in weaponDef ? weaponDef.perk : "";
        const oldDef = this.player.game.weaponStats.def(this.weapons[idx].type);
        const oldPerk = oldDef && "perk" in oldDef ? oldDef.perk : "";

        if (oldPerk && oldPerk !== newPerk) {
            this.player.removePerk(oldPerk);
            this.player.setDirty();
        }
        if (newPerk && newPerk !== oldPerk) {
            this.player.addPerk(newPerk);
            this.player.setDirty();
        }

        // pan is always "worn" if player has it and any other slot is selected
        if (type == "pan" && this.curWeapIdx != WeaponSlot.Melee) {
            this.player.wearingPan = true;
            this.player.setDirty();
        }

        this.weapons[idx].type = type;
        this.weapons[idx].cooldown = 0;
        this.weapons[idx].ammo = ammo;
        this.weapons[idx].shotCount = 0;
        if (weaponDef?.type === "gun") {
            this.weapons[idx].recoilTime = weaponDef.recoilTime;
            this.weapons[idx].backpackFed = !!weaponDef.backpackFed;
        }
        if (weaponDef && "switchDelay" in weaponDef) {
            this.weapons[idx].cooldown = weaponDef.switchDelay;
        }

        if (idx === this.curWeapIdx) {
            this.bursts.length = 0;
            this.player.setDirty();
        }

        if (!this.activeWeapon) {
            this.setCurWeapIndex(WeaponSlot.Melee, undefined, undefined, true);
        }

        this.player.weapsDirty = true;
    }

    bufferInput = false;

    /**
     * Last-resort fix up for an active slot that doesn't hold a valid weapon: fall back
     * to the melee slot (restoring fists if that one is empty too). Only reachable if
     * some weapon state bug slipped through — it exists so such a bug can't crash the
     * game tick, which would kill the whole match.
     */
    recoverFromInvalidWeapon(): void {
        if (!this.player.game.weaponStats.def(this.weapons[WeaponSlot.Melee].type)) {
            this.weapons[WeaponSlot.Melee].type = "fists";
            this.weapons[WeaponSlot.Melee].cooldown = 0;
        }
        this._curWeapIdx = WeaponSlot.Melee;
        this.cookingThrowable = false;
        this.bursts.length = 0;
        this.meleeAttacks.length = 0;
        this.player.setDirty();
        this.player.weapsDirty = true;
    }

    update(dt: number) {
        const player = this.player;

        if (player.downed) {
            return;
        }
        this.bufferInput = false;

        player.freeSwitchTimer -= dt;

        player.recoilTicker += dt;

        this.meleeAnimCooldown -= dt;

        for (let i = 0; i < this.weapons.length; i++) {
            this.weapons[i].cooldown -= dt;
            this.weapons[i].recoilTime -= dt;
        }

        if (/*this.weapons[this.curWeapIdx].cooldown <= 0 &&*/ this.scheduledReload) {
            this.scheduledReload = false;
            this.tryReload();
        }

        // The active slot must always hold a known weapon. If any code path left it
        // empty/bogus, dereferencing the def here throws INSIDE the game tick, which
        // kills the entire game (gameProcess -> stopCrashedGame -> every player kicked).
        // Recover to melee and log it instead, so a weapon state bug stays a bug report
        // instead of taking the match down with it.
        let itemDef = this.player.game.weaponStats.def(this.activeWeapon);
        if (!itemDef) {
            this.player.game.logger.warn(
                `Player ${this.player.name} had an invalid active weapon ` +
                    `("${this.activeWeapon}" in slot ${this.curWeapIdx}), recovering to melee`,
            );
            this.recoverFromInvalidWeapon();
            itemDef = this.player.game.weaponStats.def(this.activeWeapon);
            if (!itemDef) return;
        }

        switch (itemDef.type) {
            case "gun": {
                this.gunUpdate(dt);
                break;
            }
            case "melee": {
                this.meleeUpdate(dt);
                break;
            }
            case "throwable": {
                if (player.shootStart && !this.cookingThrowable) {
                    this.cookThrowable();
                }
                break;
            }
        }

        if (this.cookingThrowable) {
            this.cookTicker += dt;
            if (this.curWeapIdx != WeaponSlot.Throwable) {
                this.throwThrowable();
                return;
            }

            if (
                (itemDef.type === "throwable" &&
                    itemDef.cookable &&
                    this.cookTicker > itemDef.fuseTime) || // safety check
                (!player.shootHold && this.cookTicker > GameConfig.player.cookTime)
            ) {
                this.throwThrowable();
            }
        }

        if (!this.bufferInput) {
            player.shootStart = false;
        }
    }

    gunUpdate(dt: number) {
        const itemDef = this.player.game.weaponStats.def(this.activeWeapon) as GunDef;
        const player = this.player;
        const weapon = this.weapons[this.curWeapIdx];
        const fireMode = itemDef.fireMode;

        switch (fireMode) {
            case "auto":
                if (player.shootHold && weapon.cooldown <= 0) {
                    this.fireWeapon(this.offHand);
                    this.offHand = !this.offHand;
                }
                break;
            case "single":
                if (player.shootStart) {
                    if (weapon.cooldown < 0) {
                        this.fireWeapon(this.offHand);
                        this.offHand = !this.offHand;
                    } else if (weapon.cooldown < 0.1) {
                        this.bufferInput = true;
                    }
                }
                break;
            case "burst":
                if (player.shootHold && weapon.cooldown < 0) {
                    weapon.cooldown = 0;
                    for (let i = 0; i < itemDef.burstCount!; i++) {
                        this.bursts.push(weapon.cooldown);
                        weapon.cooldown += itemDef.burstDelay!;
                    }
                    this.offHand = !this.offHand;
                    weapon.cooldown += this.getFireDelay(itemDef, weapon.ammo - 1);
                }
                for (let i = 0; i < this.bursts.length; i++) {
                    this.bursts[i] -= dt;
                    if (this.bursts[i] <= 0) {
                        this.fireWeapon(this.offHand);
                        this.bursts.splice(i, 1);
                        i--;
                    }
                }
                break;
            case "dual":
                if (player.shootStart) {
                    if (weapon.cooldown < 0) {
                        this.fireWeapon(this.offHand);
                        this.fireWeapon(this.offHand);
                        this.offHand = !this.offHand;
                    } else if (weapon.cooldown < 0.1) {
                        this.bufferInput = true;
                    }
                }
                break;
        }
    }

    meleeUpdate(dt: number) {
        const itemDef = this.player.game.weaponStats.def(this.activeWeapon) as MeleeDef;
        const player = this.player;
        const attack = itemDef.attack;
        const weapon = this.weapons[this.curWeapIdx];

        if (
            player.animType !== GameConfig.Anim.Melee &&
            (player.shootStart || (player.shootHold && itemDef.autoAttack)) &&
            weapon.cooldown < 0
        ) {
            this.player.cancelAction();

            this.player.meleeSlowdownTimer = attack.cooldownTime + attack.cooldownTime * 0.3; // attack.cooldownTime * 0.2 is to make it more smooth.
            this.player.playAnim(GameConfig.Anim.Melee, attack.cooldownTime);
            weapon.cooldown = attack.cooldownTime;
            this.meleeAttacks = [...attack.damageTimes];
        }

        for (let i = 0; i < this.meleeAttacks.length; i++) {
            this.meleeAttacks[i] -= dt;
            if (this.meleeAttacks[i] <= 0) {
                this.meleeDamage();
                this.meleeAttacks.splice(i, 1);
                i--;
            }
        }
    }

    playMeleeDeployAnim() {
        if (this.player.animType !== GameConfig.Anim.None) return;
        if (this.player.curWeapIdx !== GameConfig.WeaponSlot.Melee) return;
        const def = GameObjectDefs.typeToDef(this.activeWeapon, "melee");
        if (!def.anim.deployAnims?.length) return;
        if (this.player.downed) return;

        this.player.playAnim(GameConfig.Anim.DeployMelee, def.anim.deployAnimTime + 0.1);
    }

    playMeleeIdleAnim() {
        if (this.player.animType !== GameConfig.Anim.None) return;
        if (this.player.curWeapIdx !== GameConfig.WeaponSlot.Melee) return;
        if (this.meleeAnimCooldown > 0) return;
        const def = GameObjectDefs.typeToDef(this.activeWeapon, "melee");
        if (!def.anim.idleAnims?.length) return;
        if (this.player.downed) return;

        this.player.playAnim(GameConfig.Anim.IdleMelee, def.anim.idleAnimTime + 0.1);
        this.meleeAnimCooldown = def.anim.idleAnimTime + 1;
    }

    getAmmoStats(weaponDef: GunDef): {
        maxClip: number;
        maxReload: number;
        maxReloadAlt: number | undefined;
        backpackFed: boolean | false;
    } {
        if (this.player.hasPerk("firepower")) {
            return {
                maxClip: weaponDef.extendedClip,
                maxReload: weaponDef.extendedReload,
                maxReloadAlt: weaponDef.extendedReloadAlt,
                backpackFed: weaponDef.backpackFed || false,
            };
        }

        return {
            maxClip: weaponDef.maxClip,
            maxReload: weaponDef.maxReload,
            maxReloadAlt: weaponDef.maxReloadAlt,
            backpackFed: weaponDef.backpackFed || false,
        };
    }

    getFireDelay(weaponDef: GunDef, ammoLeft: number): number {
        if (!weaponDef.magFireDelay) {
            return weaponDef.fireDelay;
        }

        const missing = Math.max(this.getAmmoStats(weaponDef).maxClip - ammoLeft, 0);
        return weaponDef.fireDelay / (1 + weaponDef.magFireDelay * missing);

    }

    isInfinite(weaponDef: GunDef): boolean {
        return (
            !weaponDef.ignoreEndlessAmmo &&
            (weaponDef.ammoInfinite ||
                this.player.hasPerk("endless_ammo") ||
                this.player.hasPerk("arena"))
        );
    }

    isBackpackFed(weaponDef: GunDef): boolean {
        return !!weaponDef.backpackFed;
    }

    /**
     * Try to schedule a reload action if all conditions are met
     */
    tryReload() {
        if (
            this.player.actionType === GameConfig.Action.Reload ||
            this.player.actionType === GameConfig.Action.ReloadAlt
        ) {
            return;
        }

        // Granaten-Launcher (modified_hk416_grenade): lädt die aktuell gewählte
        // Wurfwaffe aus dem Inventar in die Kammer. Muss vor der normalen
        // secondAmmo-Logik stehen, da `ammo` (556mm) hier nicht zutrifft.
        const launcherDef = this.player.game.weaponStats.def(this.activeWeapon) as GunDef;
        if (launcherDef.type === "gun" && launcherDef.launchThrowable) {
            if (
                this.curWeapIdx === WeaponSlot.Melee ||
                this.curWeapIdx === WeaponSlot.Throwable
            ) {
                return;
            }
            const weapon = this.weapons[this.curWeapIdx];
            const stats = this.getAmmoStats(launcherDef);
            const throwableType = this.weapons[WeaponSlot.Throwable].type;
            const isFull = weapon.ammo >= stats.maxClip;
            // Typwechsel: Kammer voll, aber die ausgerüstete Wurfwaffe ist eine
            // andere als die geladene -> alte ent-, neue laden (dauert länger).
            const needsSwap =
                isFull &&
                !!weapon.loadedThrowable &&
                !!throwableType &&
                throwableType !== weapon.loadedThrowable;
            if (isFull && !needsSwap) return;
            if (
                !throwableType ||
                this.player.invManager.get(throwableType as InventoryItem) <= 0
            ) {
                return;
            }
            // Wechsel-Reload (entladen + laden) braucht etwas länger (tunebar)
            const duration = needsSwap
                ? launcherDef.reloadTime * 1.5
                : launcherDef.reloadTime;
            this.player.doAction(
                this.activeWeapon,
                GameConfig.Action.Reload,
                duration,
            );
            return;
        }

        let weaponDef = this.player.game.weaponStats.def(this.activeWeapon) as GunDef;
        //checking if we have ammo if not check if we have secondary ammo then switch gunDef (only backend)
        if (
            this.player.invManager.isValid(weaponDef.ammo) &&
            this.player.invManager.get(weaponDef.ammo) <= 0 &&
            weaponDef.secondAmmo &&
            !this.isInfinite(weaponDef)
        ) {
            const secondWeapon = weaponDef.secondAmmo;
            weaponDef = this.player.game.weaponStats.def(weaponDef.secondAmmo) as GunDef;
            if (
                this.player.invManager.isValid(weaponDef.ammo) &&
                this.player.invManager.get(weaponDef.ammo) > 0 &&
                this.weapons[this.curWeapIdx].ammo == 0
            ) {
                this.setWeapon(this.curWeapIdx, secondWeapon, 0);
            } else {
                return;
            }
        }

        if (
            this.player.actionType == GameConfig.Action.Revive ||
            this.player.actionType == GameConfig.Action.UseItem ||
            this.curWeapIdx == WeaponSlot.Melee ||
            this.curWeapIdx == WeaponSlot.Throwable ||
            this.player.actionType == GameConfig.Action.Modify
        ) {
            return;
        }

        const isInfinite = this.isInfinite(weaponDef);

        let invAmmo = Infinity;

        if (!isInfinite) {
            if (this.player.invManager.isValid(weaponDef.ammo)) {
                invAmmo = this.player.invManager.get(weaponDef.ammo);
                if (invAmmo <= 0) return;
            } else {
                // not a valid ammo type and not an infinite ammo gun (e.g bugle)
                // so dont try to reload it
                // since bugle reloads are managed in a timer elsewhere
                return;
            }
        }

        const curWeapon = this.weapons[this.curWeapIdx];
        const stats = this.getAmmoStats(weaponDef);

        // gun is full
        if (curWeapon.ammo >= stats.maxClip || stats.backpackFed) {
            return;
        }

        let duration = weaponDef.reloadTime;
        let action: number = GameConfig.Action.Reload;

        // schedule an alt reload if ammo is 0 and we have more inventory ammo
        // than a single reload
        // so if you have a mosin with 0 ammo and 1 ammo in the inventory it will
        // schedule the single bullet reload instead of longer 5 bullets reload
        if (
            weaponDef.reloadTimeAlt &&
            this.weapons[this.curWeapIdx].ammo === 0 &&
            invAmmo > stats.maxReload
        ) {
            duration = weaponDef.reloadTimeAlt!;
            action = GameConfig.Action.ReloadAlt;
        }

        this.player.doAction(this.activeWeapon, action, duration);
    }

    /**
     * called when reload action completed, actually updates all state variables
     */
    reload(curWeapIdx = this.curWeapIdx, fullReload = false): void {
        if (!this.weapons[curWeapIdx].type) return; // prevent rare bug
        const weapon = this.weapons[curWeapIdx];
        const weaponDef = this.player.game.weaponStats.def(this.activeWeapon) as GunDef;
        const ammoStats = this.getAmmoStats(weaponDef);
        const activeWeaponAmmo = weapon.ammo;

        // Granaten-Launcher: lädt die aktuell gewählte Wurfwaffe in die Kammer
        // und merkt sich den geladenen Typ (`loadedThrowable`).
        if (weaponDef.launchThrowable) {
            const throwableType = this.weapons[WeaponSlot.Throwable].type;
            const isFull = weapon.ammo >= ammoStats.maxClip;
            const needsSwap =
                isFull &&
                !!weapon.loadedThrowable &&
                !!throwableType &&
                throwableType !== weapon.loadedThrowable;
            if (isFull && !needsSwap) return;
            if (
                !throwableType ||
                !this.player.invManager.has(throwableType as InventoryItem)
            ) {
                return;
            }
            // Typwechsel: alte geladene Granate zurück ins Inventar (bzw. als Loot)
            if (needsSwap && weapon.loadedThrowable && weapon.ammo > 0) {
                const res = this.player.invManager.give(
                    weapon.loadedThrowable as InventoryItem,
                    weapon.ammo,
                );
                if (res.remaining > 0) {
                    this.player.dropLoot(weapon.loadedThrowable, res.remaining, true);
                }
                weapon.ammo = 0;
                weapon.loadedThrowable = undefined;
            }
            const taken = this.player.invManager.take(
                throwableType as InventoryItem,
                ammoStats.maxClip - weapon.ammo,
            );
            if (taken <= 0) return;
            weapon.ammo += taken;
            weapon.shotCount = 0;
            weapon.loadedThrowable = throwableType;
            this.player.weapsDirty = true;
            this.bursts.length = 0;
            return;
        }

        let maxReload: number;
        if (fullReload) {
            maxReload = ammoStats.maxClip;
        } else if (
            this.player.actionType === GameConfig.Action.ReloadAlt &&
            ammoStats.maxReloadAlt
        ) {
            maxReload = ammoStats.maxReloadAlt;
        } else {
            maxReload = ammoStats.maxReload;
        }

        const spaceLeft = ammoStats.maxClip - activeWeaponAmmo;
        if (spaceLeft <= 0) return;

        let amountToReload = math.min(maxReload, spaceLeft);

        if (amountToReload <= 0) return;

        const isInfinite = this.isInfinite(weaponDef);
        // isValid check because some ammo types are not "valid" as in "they are in the player backpack"
        // eg potato and bugle ammo
        if (
            !isInfinite &&
            this.player.invManager.isValid(weaponDef.ammo) &&
            this.player.invManager.has(weaponDef.ammo as InventoryItem)
        ) {
            amountToReload = this.player.invManager.take(weaponDef.ammo, amountToReload);
            if (amountToReload <= 0) return;
        }

        weapon.ammo += amountToReload;
        weapon.shotCount = 0;

        // reload again if we still have ammo in the inventory but didnt fill the weapon
        // for single reload shotguns
        if (
            weapon.ammo < ammoStats.maxClip &&
            (isInfinite || this.player.invManager.has(weaponDef.ammo as InventoryItem))
        ) {
            this.player.reloadAgain = true;
        }

        this.player.weapsDirty = true;
        this.bursts.length = 0;
    }

    instantReload(): void {
        for (let i = 0; i < this.weapons.length; i++) {
            const weapon = this.weapons[i];
            if (!weapon?.type) continue;

            const weaponDef = this.player.game.weaponStats.def(weapon.type) as GunDef;
            const ammoStats = this.getAmmoStats(weaponDef);

            const maxClip = ammoStats.maxClip;
            const curAmmo = weapon.ammo ?? 0;

            const need = maxClip - curAmmo;
            if (need <= 0) continue;

            // Granaten-Launcher: aus dem aktuellen Throwable-Inventar nachladen
            if (weaponDef.launchThrowable) {
                const throwableType = this.weapons[WeaponSlot.Throwable].type;
                if (
                    !throwableType ||
                    !this.player.invManager.has(throwableType as InventoryItem)
                ) {
                    continue;
                }
                const taken = this.player.invManager.take(
                    throwableType as InventoryItem,
                    need,
                );
                if (taken <= 0) continue;
                weapon.ammo = math.min(maxClip, curAmmo + taken);
                weapon.shotCount = 0;
                weapon.loadedThrowable = throwableType;
                continue;
            }

            const isInfinite = this.isInfinite(weaponDef);

            let add = need;

            //checken ob ammo im inv
            if (!isInfinite && this.player.invManager.isValid(weaponDef.ammo)) {
                add = this.player.invManager.take(weaponDef.ammo, add);
                if (add <= 0) continue;
            }

            weapon.ammo = curAmmo + add;
            if (weapon.ammo > maxClip) weapon.ammo = maxClip;
            weapon.shotCount = 0;
        }

        this.player.reloadAgain = false;
        this.player.weapsDirty = true;
        this.bursts.length = 0;
    }

    private _dropGun(weapIdx: number): void {
        const weap = this.weapons[weapIdx];
        if (!weap || !weap.type) return;
        const weaponDef = this.player.game.weaponStats.def(weap.type) as GunDef;
        if (!weaponDef) return;
        if (weaponDef.noDrop) return;

        // Granaten-Launcher-Paar (M416 [+]): geladene Granate (loadedThrowable)
        // und gestashtes 556mm-Magazin getrennt ins Inventar zurückgeben statt
        // das geerbte `ammo` (556mm) für den Granaten-Zähler zu verwenden.
        const secondDef = weaponDef.secondAmmo
            ? (this.player.game.weaponStats.def(weaponDef.secondAmmo) as GunDef)
            : undefined;
        if (weaponDef.launchThrowable || secondDef?.launchThrowable) {
            const inGrenadeMode = !!weaponDef.launchThrowable;
            const grenadeCount = inGrenadeMode ? weap.ammo : (weap.secondaryClip ?? 0);
            const bulletCount = inGrenadeMode ? (weap.secondaryClip ?? 0) : weap.ammo;
            const bulletType = inGrenadeMode ? secondDef!.ammo : weaponDef.ammo;
            // immer als Kugel-Variante ablegen, damit der Aufheber den normalen
            // umschaltbaren Modus bekommt
            const dropType = inGrenadeMode ? weaponDef.secondAmmo! : weap.type;

            if (weap.loadedThrowable && grenadeCount > 0) {
                const gRes = this.player.invManager.give(
                    weap.loadedThrowable as InventoryItem,
                    grenadeCount,
                );
                if (gRes.remaining > 0) {
                    this.player.dropLoot(weap.loadedThrowable, gRes.remaining, true);
                }
            }
            const res = this.player.invManager.give(
                bulletType as InventoryItem,
                bulletCount,
            );
            this.player.dropLoot(dropType, res.remaining, true);
            this.player.weapsDirty = true;
            return;
        }

        const weaponAmmoType = weaponDef.ammo;
        const weaponAmmoCount = weap.ammo;

        let item = weap.type;

        // (the arena: the rounds stay in the dropped gun, not in the backpack)
        if (this.player.game.rules?.lootKeepsClip) {
            const rounds = this.isInfinite(weaponDef) ? 0 : weaponAmmoCount;
            if (weaponDef.isDual) {
                item = item.replace("_dual", "");
                const first = this.player.dropLoot(item, 0, true);
                if (first) first.clip = Math.ceil(rounds / 2);
                const second = this.player.dropLoot(item, 0, true);
                if (second) second.clip = Math.floor(rounds / 2);
            } else {
                const loot = this.player.dropLoot(item, 0, true);
                if (loot) loot.clip = rounds;
            }
            this.player.weapsDirty = true;
            return;
        }

        let amountToDrop = 0;
        if (!this.isInfinite(weaponDef)) {
            const res = this.player.invManager.give(
                weaponAmmoType as InventoryItem,
                weaponAmmoCount,
            );
            amountToDrop = res.remaining;
        }

        if (weaponDef.isDual) {
            item = item.replace("_dual", "");
            this.player.dropLoot(item, 0, true);
        }
        this.player.dropLoot(item, amountToDrop, true);
        this.player.weapsDirty = true;
    }

    dropGun(weapIdx: number): void {
        const def = this.player.game.weaponStats.def(this.weapons[weapIdx].type) as GunDef | undefined;
        if (def?.noDrop) return;

        this._dropGun(weapIdx);
        this.setWeapon(weapIdx, "", 0);
    }

    replaceGun(idx: number, type: string): void {
        const oldDef = this.player.game.weaponStats.def(this.weapons[idx].type) as GunDef | undefined;
        let ammo = 0;

        if (oldDef) {
            ammo = oldDef.dualWieldType === type ? this.weapons[idx].ammo : 0;
            if (oldDef.dualWieldType !== type) {
                this._dropGun(idx);
            }
        }

        this.setWeapon(idx, type, ammo);
    }

    dropMelee(): void {
        const slot = WeaponSlot.Melee;
        if (this.weapons[slot].type != "fists") {
            this.player.dropLoot(this.weapons[slot].type);
            this.setWeapon(slot, "fists", 0);
            if (slot === this.curWeapIdx) this.player.setDirty();
        }
    }

    /**
     * Checks if player can drop flare gun, if holding one.
     * @param weapIdx The slot index.
     */
    canDropFlare(weapIdx: number): boolean {
        const def = this.player.game.weaponStats.def(this.weapons[weapIdx].type) as GunDef;
        if (!def) return false;

        if (this.player.role !== "leader") return true;

        return def.ammo !== "flare" || this.player.hasFiredFlare;
    }

    /**
     * Used when firepower perk is removed
     */
    clampGunsAmmo() {
        for (let i = 0; i < this.weapons.length; i++) {
            const weap = this.weapons[i];
            const def = this.player.game.weaponStats.def(weap.type);
            if (def?.type !== "gun") continue;

            const ammo = this.getAmmoStats(def);
            const ammoType = def.ammo;
            const diff = weap.ammo - ammo.maxClip;
            if (diff <= 0) continue;

            weap.ammo -= diff;
            this.player.weapsDirty = true;
            if (this.player.invManager.isValid(ammoType)) {
                this.player.invManager.giveAndDrop(ammoType, diff);
            }
        }
    }

    isBulletSaturated(ammo: string): boolean {
        if (this.player.lastBreathActive) {
            return true;
        }
        // avoid other checks if player has no perks
        if (!this.player.perks.length) return false;

        const perks = ["bonus_assault", "treat_super"];
        if (perks.some((p) => this.player.hasPerk(p))) {
            return true;
        }

        if (PerkProperties.ammoBonuses[ammo]) {
            for (const perk of this.player.perks) {
                if (PerkProperties.ammoBonuses[ammo].includes(perk.type)) {
                    return true;
                }
            }
        }

        return false;
    }

    fireWeapon(offHand: boolean, forceFire?: boolean) {
        const itemDef = this.player.game.weaponStats.def(this.activeWeapon) as GunDef;

        if (itemDef.launchThrowable) {
            this.fireThrowableLauncher(offHand);
            return;
        }

        const weapon = this.weapons[this.curWeapIdx];
        this.scheduledReload = weapon.ammo <= 1;

        const isInfinite = this.isInfinite(itemDef);

        // backpackFed guns (e.g. M249 / "M249 [+]") feed from backpack ammo, so
        // without the endless_ammo/arena perk they still need inventory ammo to
        // fire; with infinite ammo they fire freely even on an empty clip/backpack.
        // (a backpack-fed gun's clip doesn't count: it never goes down, so ammo that
        // got into it - an upgrade used to fill it - meant endless shots)
        const outOfAmmo = itemDef.backpackFed
            ? !isInfinite && !this.player.invManager.has(itemDef.ammo as InventoryItem)
            : weapon.ammo <= 0;
        if (outOfAmmo) {
            return;
        }

        const firstShotAccuracy = weapon.recoilTime <= 0;
        const fireDelay = this.getFireDelay(itemDef, weapon.ammo - 1);

        weapon.cooldown = fireDelay;
        weapon.recoilTime = itemDef.recoilTime;

        // Check firing location
        if (itemDef.outsideOnly && this.player.indoors && !forceFire) {
            const msg = new net.PickupMsg();
            msg.type = net.PickupMsgType.GunCannotFire;
            this.player.msgsToSend.push({ type: net.MsgType.Pickup, msg });
            return;
        }

        const direction = this.player.dir;
        const toMouseLen = this.player.toMouseLen;

        this.player.shotSlowdownTimer = fireDelay;
        this.player.lastShotAt = Date.now();

        this.player.cancelAction();

        weapon.shotCount = weapon.shotCount + 1;

        if (itemDef.backpackFed) {
            // with infinite ammo, don't drain backpack ammo (and allow firing
            // even when there is none)
            if (
                !isInfinite &&
                this.player.invManager.isValid(itemDef.ammo) &&
                this.player.invManager.has(itemDef.ammo as InventoryItem)
            ) {
                this.player.invManager.take(itemDef.ammo, 1);
            }
        } else if (itemDef.ammoPreserve) {
            // Count shots per-weapon and consume ammo only on the configured
            // shot number (e.g. ammoPreserve=2 => consume every 2nd shot).
            if (weapon.shotCount % itemDef.ammoPreserve === 0) {
                weapon.ammo--;
            }
        } else {
            weapon.ammo--;
        }
        this.player.weapsDirty = true;

        const collisionLayer = util.toGroundLayer(this.player.layer);
        const bulletLayer = this.player.aimLayer;

        const gunOff = itemDef.isDual
            ? itemDef.dualOffset! * (offHand ? 1.0 : -1.0)
            : itemDef.barrelOffset;
        const gunPos = v2.add(this.player.pos, v2.mul(v2.perp(direction), gunOff));
        const gunLen = itemDef.barrelLength;

        // Compute gun pos clipping if there is an obstacle in the way
        // @NOTE: Add an extra 1.5 to account for shotgun shots being
        //        offset to spawn infront of the gun
        let clipLen = gunLen + 1.5;
        let clipPt = v2.add(gunPos, v2.mul(direction, clipLen));
        let clipNrm = v2.mul(direction, -1.0);
        const aabb = collider.createAabbExtents(
            this.player.pos,
            v2.create(this.player.rad + gunLen + 1.5),
        );

        const nearbyObjs = this.player.game.grid.intersectCollider(aabb);

        for (let i = 0; i < nearbyObjs.length; i++) {
            const obj = nearbyObjs[i];
            if (obj.__type !== ObjectType.Obstacle) continue;

            if (
                obj.dead ||
                !obj.collidable ||
                !util.sameLayer(obj.layer, bulletLayer) ||
                obj.height < GameConfig.bullet.height
            ) {
                continue;
            }
            // @NOTE: The player can sometimes be inside a collider.
            // This can happen when the bulletLayer is different from
            // the player's layer, ie when the player is firing down a
            // stairwell. In this case we'll just ignore that particular
            // collider.
            // Create fake circle for detecting collision between guns and map objects.
            if (
                !util.sameLayer(collisionLayer, bulletLayer) &&
                collider.intersectCircle(obj.collider, gunPos, GameConfig.player.radius)
            ) {
                continue;
            }

            const res = collider.intersectSegment(obj.collider, gunPos, clipPt);
            if (res) {
                const colPos = v2.add(res.point, v2.mul(res.normal, 0.01));
                const newLen = v2.length(v2.sub(colPos, gunPos));
                if (newLen < clipLen) {
                    clipLen = newLen;
                    clipPt = colPos;
                    clipNrm = res.normal;
                }
            }
        }

        //
        // Perks
        //
        const hasExplosive = this.player.hasPerk("explosive");
        const hasSplinter = this.player.hasPerk("splinter");
        const hasApRounds = this.player.hasPerk("ap_rounds");
        const hasHighVelocity = this.player.hasPerk("high_velocity");
        const shouldApplyChambered =
            this.player.hasPerk("chambered") &&
            itemDef.ammo !== "12gauge" &&
            (weapon.ammo === 0 || // ammo count already decremented
                weapon.ammo === this.getAmmoStats(itemDef).maxClip - 1);

        // lobby weapon stats: damage per bullet
        let damageMult = this.player.game.weaponStats.damageMult(this.activeWeapon);
        if (hasSplinter) {
            damageMult *= PerkProperties.splinter.mainDamageMult;
        }

        const saturated = this.isBulletSaturated(itemDef.ammo);
        if (saturated) {
            damageMult *= PerkProperties.ammoBonusDamageMult;
        }

        if (shouldApplyChambered) {
            damageMult *= PerkProperties.chambered.damageMult;
        }

        //
        // Movement spread
        //
        let spread = itemDef.shotSpread ?? 0;
        const travel = v2.sub(this.player.pos, this.player.posOld);
        if (v2.length(travel) > 0.01) {
            spread += itemDef.moveSpread ?? 0;
        }

        // Recoil currently just cancels spread if you shoot slow enough.
        if (this.player.recoilTicker >= itemDef.recoilTime) {
            spread = 0.0;
        }
        this.player.recoilTicker = 0.0;

        let bulletCount = itemDef.bulletCount;
        if (itemDef.extraBulletCount && itemDef.extraBulletTrigger) {
            if (weapon.shotCount % itemDef.extraBulletTrigger === 0) {
                bulletCount = itemDef.extraBulletCount;
            }
        }

        let bulletType = itemDef.bulletType;
        if (
            !itemDef.bulletTypeMix?.length &&
            itemDef.bulletTypeExtra &&
            itemDef.extraBulletTrigger &&
            itemDef.extraBulletTrigger > 0
        ) {
            const weapon = this.weapons[this.curWeapIdx];
            if (weapon.shotCount % itemDef.extraBulletTrigger === 0) {
                bulletType = itemDef.bulletTypeExtra;
            }
        }

        const bulletTypeMix = itemDef.bulletTypeMix;
        const shotBulletTypeByIndex = bulletTypeMix?.length
            ? Array.from({ length: bulletCount }, (_, index) => {
                  let remaining = index;
                  for (const entry of bulletTypeMix) {
                      if (remaining < entry.count) {
                          return entry.bulletType;
                      }
                      remaining -= entry.count;
                  }
                  return itemDef.bulletType;
              })
            : undefined;

        let speedMult = 1;
        let distanceMult = 1;
        if (itemDef.ammo == "9mm" && this.player.hasPerk("bonus_9mm")) {
            spread *= PerkProperties.bonus_9mm.spreadMul;
            speedMult = PerkProperties.bonus_9mm.speedMult;
            distanceMult = PerkProperties.bonus_9mm.distanceMult;
        }

        if (this.player.hasPerk("high_velocity")) {
            speedMult *= PerkProperties.high_velocity.speedMult;
            distanceMult *= PerkProperties.high_velocity.distanceMult;
        }

        if (this.player.hasPerk("bonus_assault")) {
            speedMult *= PerkProperties.bonus_assault.speedMult;
        }

        const jitter = itemDef.jitter ?? 0.25;

        const bonus45 = itemDef.ammo === "45acp" && this.player.hasPerk("bonus_45");

        for (let i = 0; i < bulletCount; i++) {
            const empowered45 = bonus45 && Math.random() < PerkProperties.bonus_45.empoweredChance;
            if (empowered45) {
                damageMult *= PerkProperties.bonus_45.empoweredDamageMult;
                speedMult *= PerkProperties.bonus_45.empoweredSpeedMult;
            }

            const deviation = (empowered45 || firstShotAccuracy)
                ? 0
                : util.random(-0.5, 0.5) * (spread || 0);
            const shotDir = v2.rotate(direction, math.deg2rad(deviation));

            // Compute shot start position
            let bltStart = v2.add(gunPos, v2.mul(direction, gunLen));
            if (i > 0) {
                // Add shotgun jitter
                const offset = v2.mul(
                    v2.create(util.random(-jitter, jitter), util.random(-jitter, jitter)),
                    1.11,
                );
                bltStart = v2.add(bltStart, offset);
            }

            let toBlt = v2.sub(bltStart, gunPos);
            let toBltLen = v2.length(toBlt);
            toBlt = toBltLen > 0.00001 ? v2.div(toBlt, toBltLen) : v2.create(1.0, 0.0);
            // Clip with nearly obstacle plane
            // @TODO: This doesn't handle interior corners properly;
            //        bullets may still escape if one spawns closer
            //        to a different clipping plane than the gun end.
            const dn = v2.dot(toBlt, clipNrm);
            if (dn < -0.00001) {
                const t = v2.dot(v2.sub(clipPt, gunPos), clipNrm) / dn;
                if (t < toBltLen) {
                    toBltLen = t - 0.1;
                }
            }

            const shotPos = v2.add(gunPos, v2.mul(toBlt, toBltLen));
            let distance = Number.MAX_VALUE;
            if (itemDef.toMouseHit) {
                distance = math.max(toMouseLen - gunLen, 0.0);
            }

            const params: BulletParams = {
                playerId: this.player.__id,
                bulletType: shotBulletTypeByIndex?.[i] ?? bulletType,
                gameSourceType: this.activeWeapon,
                damageType: GameConfig.DamageType.Player,
                pos: shotPos,
                dir: shotDir,
                layer: bulletLayer,
                distance,
                clipDistance: itemDef.toMouseHit,
                damageMult,
                speedMult,
                distanceMult,
                shotFx: i === 0,
                shotOffhand: offHand,
                trailSaturated: shouldApplyChambered || saturated,
                trailSmall: false,
                trailThick: shouldApplyChambered || empowered45,
                reflectCount: 0,
                splinter: hasSplinter,
                apRounds: hasApRounds,
                highVelocity: hasHighVelocity,
                modified: itemDef.modifiedSound != undefined,
                lastShot: weapon.ammo <= 0,
                reflectObjId: this.player.obstacleOutfit?.__id,
                onHitFx: hasExplosive ? "explosion_rounds" : undefined,
                shotId: ++this.player.shotSeq,
            };

            this.player.game.bulletBarn.fireBullet(params);
            this.player.shotsFired++; // accuracy tracking (each pellet counts)
            this.player.weaponShots.set(
                this.activeWeapon,
                (this.player.weaponShots.get(this.activeWeapon) ?? 0) + 1,
            );

            // Shoot a projectile if defined
            let projectile: Projectile | undefined;
            if (itemDef.projType) {
                const projDef = this.player.game.weaponStats.def(itemDef.projType)!;
                assert(
                    projDef.type === "throwable",
                    `Invalid projectile type: ${itemDef.projType}`,
                );

                let projectileSpeed = projDef.throwPhysics.speed;
                let projectileDirection = shotDir;
                let projectileVelocityZ: number | undefined;
                if (projDef.exactAimDistance) {
                    const gravity = 10.5;
                    const launchHeight = 0.5;
                    const launchVelocityZ = projDef.throwPhysics.velZ;
                    const computedFlightTime =
                        (launchVelocityZ
                            + Math.sqrt(
                                launchVelocityZ * launchVelocityZ
                                    + 2 * gravity * launchHeight,
                            )) / gravity;
                    const baseFlightTime =
                        projDef.exactAimFlightTime ?? computedFlightTime;
                    const targetPos = v2.add(
                        this.player.pos,
                        v2.mul(direction, this.player.toMouseLen),
                    );
                    const targetDistance = math.max(
                        v2.dot(v2.sub(targetPos, shotPos), direction),
                        0,
                    );
                    const distanceRatio = math.clamp(
                        targetDistance
                            / (GameConfig.player.throwableMaxMouseDist * 1.8),
                        0,
                        1,
                    );
                    const flightTime =
                        baseFlightTime
                        * (1
                            - (projDef.exactAimFlightTimeVariation ?? 0)
                                * (1 - distanceRatio));
                    projectileSpeed = targetDistance / flightTime;
                    projectileVelocityZ =
                        (0.5 * gravity * flightTime * flightTime - launchHeight)
                        / flightTime;
                } else if (itemDef.projectileUsesAimDistance) {
                    const maxAimDistance =
                        itemDef.projectileMaxAimDistance
                        ?? GameConfig.player.throwableMaxMouseDist * 1.8;
                    const aimDistanceMultiplier =
                        math.clamp(
                            this.player.toMouseLen,
                            0,
                            maxAimDistance,
                        ) / 15;
                    projectileSpeed *= aimDistanceMultiplier;
                }
                const vel = v2.mul(
                    projectileDirection,
                    projectileSpeed,
                );
                projectile = this.player.game.projectileBarn.addProjectile(
                    this.player.__id,
                    itemDef.projType,
                    shotPos,
                    0.5,
                    bulletLayer,
                    vel,
                    projDef.fuseTime,
                    GameConfig.DamageType.Player,
                    projectileDirection,
                    this.activeWeapon,
                    undefined,
                    projectileVelocityZ,
                );
            }

            // Splinter creates additional bullets that deviate on either side of
            // the main bullet
            const splinterSpread = math.max(spread, 1.0);
            if (hasSplinter && !itemDef.noSplinter) {
                for (let j = 0; j < 2; j++) {
                    const sParams = { ...params };

                    const deviation =
                        util.random(0.2, 0.25) *
                        splinterSpread *
                        (j % 2 === 0 ? -1.0 : 1.0);
                    sParams.dir = v2.rotate(sParams.dir, math.deg2rad(deviation));
                    sParams.lastShot = false;
                    sParams.shotFx = false;
                    sParams.trailSmall = true;
                    sParams.damageMult *= PerkProperties.splinter.splitsDamageMult;

                    this.player.game.bulletBarn.fireBullet(sParams);
                    //
                    if (projectile) {
                        this.player.game.projectileBarn.addProjectile(
                            this.player.__id,
                            projectile.type,
                            shotPos,
                            0.5,
                            bulletLayer,
                            v2.rotate(projectile.vel, math.deg2rad(deviation)),
                            projectile.fuseTime,
                            GameConfig.DamageType.Player,
                            sParams.dir,
                        );
                    }
                }
            }
        }

        if (this.activeWeapon == "bugle" && this.player.hasPerk("inspiration")) {
            this.player.playBugle();
        }

        if (bulletType === "bullet_flare" && this.player.role === "leader") {
            this.player.hasFiredFlare = true;
        }

        if (
            this.player.game.map.factionMode &&
            !this.player.game.playerBarn.players.every(
                (p) =>
                    p.teamId === this.player.teamId ||
                    p.dead ||
                    p.disconnected ||
                    v2.distance(p.pos, this.player.pos) > p.zoom,
            )
        ) {
            this.player.timeUntilHidden = 1;
        }
    }

    /**
     * Simuliert die volle Wurf-Flugbahn (inkl. Rollen am Boden) bis die Granate
     * zur Ruhe kommt bzw. detoniert und liefert die Detonationsposition. Nutzt
     * dieselbe Physik wie `predictThrowLanding`/`Projectile.update`.
     */
    private predictLauncherImpact(def: ThrowableDef, spawnPos: Vec2, vel: Vec2): Vec2 {
        const dt = 1 / 60;
        const gravity = 10.5;
        let pos = v2.copy(spawnPos);
        let v = v2.copy(vel);
        let posZ = 0.5;
        let velZ = def.throwPhysics.velZ;
        // 2,5 s reichen: die Granate kommt durch den Boden-Drag deutlich früher
        // zur Ruhe – das deckt den Detonationsort robust ab.
        const steps = Math.min(Math.ceil(def.fuseTime / dt), 150);
        for (let i = 0; i < steps; i++) {
            if (!def.forceMaxThrowDistance) {
                v = v2.mul(v, 1 / (1 + dt * (posZ !== 0 ? 1.2 : 2)));
            }
            pos = v2.add(pos, v2.mul(v, dt));
            velZ -= gravity * dt;
            posZ += velZ * dt;
            if (posZ < 0) {
                posZ = 0;
                velZ = 0;
            }
        }
        return pos;
    }

    /**
     * Abschuss-Geschwindigkeit für den Granaten-Launcher: per Binärsuche über die
     * Flugbahn-Simulation wird die (immer schnelle) Geschwindigkeit gewählt, mit
     * der die Granate genau am Crosshair des Spielers detoniert.
     */
    computeLauncherVel(
        throwableDef: ThrowableDef,
        spawnPos: Vec2,
        dir: Vec2,
        maxAimDistance?: number,
    ): Vec2 {
        // Zielpunkt = Mausposition des Spielers
        const targetDistance = math.min(
            this.player.toMouseLen,
            maxAimDistance ?? Infinity,
        );
        const target = v2.add(this.player.pos, v2.mul(dir, targetDistance));
        const targetDist = v2.length(v2.sub(target, spawnPos));

        // Allow close cursor targets to produce genuinely short throws.
        const minSpeed = 0;
        const maxSpeed = 130;
        let lo = minSpeed;
        let hi = maxSpeed;
        // Reichweite ist monoton in der Geschwindigkeit -> Binärsuche
        for (let i = 0; i < 18; i++) {
            const mid = (lo + hi) / 2;
            const impact = this.predictLauncherImpact(
                throwableDef,
                spawnPos,
                v2.mul(dir, mid),
            );
            if (v2.length(v2.sub(impact, spawnPos)) < targetDist) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return v2.mul(dir, math.clamp((lo + hi) / 2, minSpeed, maxSpeed));
    }

    /**
     * Richtet das Strobe-Airstrike-Verhalten auf einem frisch erzeugten Projektil
     * ein (gemeinsam genutzt von `throwThrowable()` und dem Granaten-Launcher).
     */
    setupStrobe(projectile: Projectile, throwableDef: ThrowableDef): void {
        if (!throwableDef.strikeDelay) return;
        const duration = 3;
        const airstrikeOffset = 5;
        let airstrikesLeft = 3;
        const strikeDelay = throwableDef.strikeDelay;

        // Randomize the direction to make strobes less predictable, was not in surviv
        let rotAngle = -Math.PI / 2;
        if (Math.random() < 0.5) {
            rotAngle *= -1;
        }

        if (this.player.hasPerk("broken_arrow")) {
            airstrikesLeft += PerkProperties.broken_arrow.bonusAirstrikes;
        }

        projectile.strobe = {
            timeToPing: strikeDelay,
            airstrikesTotal: airstrikesLeft,
            airstrikesLeft: airstrikesLeft,
            airstrikeTicker: 0,
            airstrikeDelay: duration / airstrikesLeft,
            airstrikeOffset: airstrikeOffset,
            rotAngle: rotAngle,
        };
    }

    /**
     * Feuermodus des Granaten-Launchers (modified_hk416_grenade): verschießt die
     * in der Kammer geladene Wurfwaffe (`weapon.loadedThrowable`) cursor-gezielt.
     * Munition kommt aus dem Magazin (Reload zieht aus dem Inventar nach).
     */
    fireThrowableLauncher(_offHand: boolean): void {
        const itemDef = this.player.game.weaponStats.def(this.activeWeapon) as GunDef;
        const weapon = this.weapons[this.curWeapIdx];

        // Kammer leer -> nachladen versuchen, nicht feuern
        if (weapon.ammo <= 0 || !weapon.loadedThrowable) {
            weapon.ammo = 0;
            weapon.loadedThrowable = undefined;
            this.tryReload();
            return;
        }

        const throwableType = weapon.loadedThrowable;
        const throwableDef = this.player.game.weaponStats.def(throwableType);
        if (!throwableDef || throwableDef.type !== "throwable") {
            weapon.ammo = 0;
            weapon.loadedThrowable = undefined;
            return;
        }

        weapon.cooldown = this.getFireDelay(itemDef, weapon.ammo - 1);
        weapon.recoilTime = itemDef.recoilTime;
        this.player.shotSlowdownTimer = this.getFireDelay(itemDef, weapon.ammo - 1);
        this.player.lastShotAt = Date.now();
        this.player.cancelAction();

        const direction = this.player.dir;
        const bulletLayer = this.player.aimLayer;

        // Schussposition am Lauf, an Hindernisse geclippt (wie throwThrowable)
        const gunPos = v2.add(
            this.player.pos,
            v2.mul(v2.perp(direction), itemDef.barrelOffset),
        );
        let spawnPos = v2.add(gunPos, v2.mul(direction, itemDef.barrelLength));
        let closestDist = Number.MAX_VALUE;
        const objs = this.player.game.grid.intersectLineSegment(gunPos, spawnPos);
        for (let i = 0; i < objs.length; i++) {
            const obj = objs[i];
            if (obj.__type !== ObjectType.Obstacle) continue;
            if (
                obj.dead ||
                !obj.collidable ||
                !util.sameLayer(obj.layer, this.player.layer) ||
                obj.height < 0.5
            ) {
                continue;
            }
            const res = collider.intersectSegment(obj.collider, gunPos, spawnPos);
            if (res) {
                const colPos = v2.add(res.point, v2.mul(res.normal, 0.01));
                const dist = v2.length(v2.sub(colPos, gunPos));
                if (dist < closestDist) {
                    closestDist = dist;
                    spawnPos = colPos;
                }
            }
        }

        const vel = this.computeLauncherVel(
            throwableDef,
            spawnPos,
            direction,
            itemDef.projectileMaxAimDistance,
        );

        let fuseTime = 1;
        let multiplier = 1;
        switch (throwableType){
            case "mine": fuseTime = throwableDef.fuseTime; break;
            case "strobe": fuseTime = throwableDef.fuseTime / 2; break;
            case "frag": multiplier = 0.65; break;
            case "dynamite": multiplier = 0.5; break;
            case "mirv": multiplier = 0.3; break;
        }

        const projectile = this.player.game.projectileBarn.addProjectile(
            this.player.__id,
            throwableType,
            spawnPos,
            0.5,
            bulletLayer,
            vel,
            //throwableDef.fuseTime / 2,
            fuseTime,
            GameConfig.DamageType.Player,
            direction,
            throwableType,
            multiplier,
        );

        // Strobe-Granaten brauchen das Airstrike-Setup, sonst lösen sie nicht aus
        this.setupStrobe(projectile, throwableDef);

        // Unsichtbares 0-Schaden-Geschoss nur für Mündungsfeuer + Schuss-Sound
        this.player.game.bulletBarn.fireBullet({
            playerId: this.player.__id,
            bulletType: "bullet_potato",
            gameSourceType: this.activeWeapon,
            damageType: GameConfig.DamageType.Player,
            pos: spawnPos,
            dir: direction,
            layer: bulletLayer,
            damageMult: 1,
            shotFx: true,
            shotOffhand: _offHand,
            lastShot: true,
            modified: itemDef.modifiedSound != undefined,
        });

        // Kammer leeren, Auto-Reload für die nächste Granate
        weapon.ammo = 0;
        weapon.loadedThrowable = undefined;
        this.scheduledReload = true;
        this.player.weapsDirty = true;
    }

    getMeleeCollider() {
        const meleeDef = this.player.game.weaponStats.def(this.player.activeWeapon) as MeleeDef;
        const rot = Math.atan2(this.player.dir.y, this.player.dir.x);

        const pos = v2.add(
            meleeDef.attack.offset,
            v2.mul(v2.create(1, 0), this.player.scale - 1),
        );
        const rotated = v2.add(this.player.pos, v2.rotate(pos, rot));
        const rad = meleeDef.attack.rad;
        return collider.createCircle(rotated, rad);
    }

    meleeDamage(): void {
        const meleeDef = this.player.game.weaponStats.def(this.activeWeapon) as MeleeDef;

        const coll = this.getMeleeCollider();
        const lineEnd = coll.rad + v2.length(v2.sub(this.player.pos, coll.pos));

        const hits: Array<{
            obj: GameObject;
            prio: number;
            pos: Vec2;
            pen: number;
            dir: Vec2;
        }> = [];

        const objs = this.player.game.grid.intersectCollider(coll);

        const obstacles = objs.filter((obj) => obj.__type === ObjectType.Obstacle);

        for (const obj of objs) {
            if (obj.__type === ObjectType.Obstacle) {
                const obstacle = obj;
                if (
                    !obstacle.dead &&
                    !obstacle.isSkin &&
                    obstacle.height >= GameConfig.player.meleeHeight &&
                    util.sameLayer(obstacle.layer, this.player.layer & 1)
                ) {
                    let collision = collider.intersectCircle(
                        obstacle.collider,
                        coll.pos,
                        coll.rad,
                    );

                    if (meleeDef.cleave) {
                        const normalized = v2.normalizeSafe(
                            v2.sub(obstacle.pos, this.player.pos),
                            v2.create(1, 0),
                        );
                        const wallCheck = collisionHelpers.intersectSegment(
                            obstacles,
                            this.player.pos,
                            normalized,
                            lineEnd,
                            GameConfig.player.meleeHeight,
                            this.player.layer,
                            false,
                        );
                        if (wallCheck && wallCheck.id !== obstacle.__id) {
                            collision = null;
                        }
                    }
                    if (collision) {
                        const pos = v2.add(
                            coll.pos,
                            v2.mul(v2.neg(collision.dir), coll.rad - collision.pen),
                        );
                        hits.push({
                            obj: obstacle,
                            pen: collision.pen,
                            prio: 1,
                            pos,
                            dir: collision.dir,
                        });
                    }
                }
            } else if (obj.__type === ObjectType.Player) {
                const player = obj;
                if (
                    player.__id !== this.player.__id &&
                    !player.dead &&
                    util.sameLayer(player.layer, this.player.layer)
                ) {
                    const normalized = v2.normalizeSafe(
                        v2.sub(player.pos, this.player.pos),
                        v2.create(1, 0),
                    );
                    const collision = coldet.intersectCircleCircle(
                        coll.pos,
                        coll.rad,
                        player.pos,
                        player.rad,
                    );
                    if (
                        collision &&
                        math.eqAbs(
                            lineEnd,
                            collisionHelpers.intersectSegmentDist(
                                obstacles,
                                this.player.pos,
                                normalized,
                                lineEnd,
                                GameConfig.player.meleeHeight,
                                this.player.layer,
                                false,
                            ),
                        )
                    ) {
                        hits.push({
                            obj: player,
                            pen: collision.pen,
                            prio: player.teamId === this.player.teamId ? 2 : 0,
                            pos: v2.copy(player.pos),
                            dir: collision.dir,
                        });
                    }
                }
            }
        }

        hits.sort((a, b) => {
            return a.prio === b.prio ? b.pen - a.pen : a.prio - b.prio;
        });

        let maxHits = hits.length;
        if (!meleeDef.cleave) maxHits = math.min(maxHits, 1);

        for (let i = 0; i < maxHits; i++) {
            const hit = hits[i];
            const obj = hit.obj;

            if (obj.__type === ObjectType.Obstacle) {
                obj.damage({
                    amount: meleeDef.damage * meleeDef.obstacleDamage,
                    gameSourceType: this.activeWeapon,
                    damageType: GameConfig.DamageType.Player,
                    source: this.player,
                    dir: v2.neg(hit.dir),
                    weaponSourceType: this.activeWeapon,
                });
                if (obj.interactable) obj.interact(this.player);
            } else if (obj.__type === ObjectType.Player) {
                obj.damage({
                    amount: meleeDef.damage,
                    gameSourceType: this.activeWeapon,
                    damageType: GameConfig.DamageType.Player,
                    source: this.player,
                    dir: hit.dir,
                });
            }
        }
    }

    cookThrowable(): void {
        if (
            this.player.animType === GameConfig.Anim.Cook ||
            this.player.animType === GameConfig.Anim.Throw
        ) {
            return;
        }
        // Runs from the game tick, so a bad state must never throw here (that kills the
        // whole match). Just don't start cooking if the slot isn't a throwable we
        // actually own — cooking one the player has 0 of leaves the throw path with
        // nothing to consume.
        const throwableType = this.activeWeapon;
        const itemDef = this.player.game.weaponStats.def(throwableType);
        if (itemDef?.type !== "throwable") return;
        if (
            !this.player.invManager.isValid(throwableType) ||
            !this.player.invManager.has(throwableType)
        ) {
            return;
        }

        this.player.cancelAction();

        this.cookingThrowable = true;
        this.cookTicker = 0;

        this.player.playAnim(
            GameConfig.Anim.Cook,
            itemDef.cookable ? itemDef.fuseTime : Infinity,
        );
    }

    /**
     * Rough ground-landing prediction for a thrown projectile, mirroring the
     * physics in server/src/game/objects/projectile.ts (used to validate mine
     * placement before the throw is committed).
     */
    predictThrowLanding(def: ThrowableDef, spawnPos: Vec2, vel: Vec2): Vec2 {
        const dt = 1 / 60;
        const gravity = 10.5;
        let pos = v2.copy(spawnPos);
        let v = v2.copy(vel);
        let posZ = 0.5; // matches spawnHeight in throwThrowable
        let velZ = def.throwPhysics.velZ;
        for (let i = 0; i < 600; i++) {
            if (!def.forceMaxThrowDistance) {
                v = v2.mul(v, 1 / (1 + dt * (posZ !== 0 ? 1.2 : 2)));
            }
            pos = v2.add(pos, v2.mul(v, dt));
            velZ -= gravity * dt;
            posZ += velZ * dt;
            if (posZ <= 0) break;
        }
        return pos;
    }

    /** True if a live proximity mine sits within `radius` of `pos`. */
    mineWithin(pos: Vec2, radius: number): boolean {
        const objs = this.player.game.grid.intersectCollider(
            collider.createCircle(pos, radius),
        );
        for (const obj of objs) {
            if (obj.__type !== ObjectType.Projectile || obj.dead) continue;
            const def = this.player.game.weaponStats.def(obj.type) as ThrowableDef;
            if (!def.proximityMine) continue;
            if (v2.distance(pos, obj.pos) <= radius) return true;
        }
        return false;
    }

    /** Ends a cook anim left over from a throw that never happened. */
    cancelCookAnim(): void {
        if (this.player.animType === GameConfig.Anim.Cook) {
            this.player.cancelAnim();
        }
    }

    throwThrowable(noSpeed?: boolean): void {
        if (!this.cookingThrowable) return;
        this.cookingThrowable = false;

        if (this.cookTicker < GameConfig.player.cookTime) {
            // Throw aborted before the minimum cook time (switching or cycling slots
            // right after pulling the pin). The cook anim would otherwise keep running —
            // for non cookable throwables it's started with an Infinity duration — and
            // `cookThrowable()` refuses to start while it plays, leaving the player
            // unable to throw anything until they switch weapons again.
            this.cancelCookAnim();
            return;
        }

        const oldThrowableType = this.weapons[GameConfig.WeaponSlot.Throwable].type;

        // NOTE: invManager.get() returns undefined for an empty/unknown type and
        // `undefined <= 0` is false, so an empty throwable slot used to slip past the
        // old count check and blow up on the def lookup below — inside the game tick.
        // Validate the type itself instead of trusting the count.
        if (
            !this.player.invManager.isValid(oldThrowableType) ||
            this.player.invManager.get(oldThrowableType) <= 0
        ) {
            this.cancelCookAnim();
            return;
        }

        // need to store this incase throwableType gets replaced with its "heavy" variant like snowball => snowball_heavy
        // used to manage inventory since snowball_heavy isnt stored in inventory, when it's thrown you decrement "snowball" from inv

        let throwableType: string = oldThrowableType;
        let throwableDef = this.player.game.weaponStats.def(throwableType);

        if (throwableDef?.type !== "throwable") {
            this.player.game.logger.warn(
                `Player ${this.player.name} tried to throw a non throwable ` +
                    `("${throwableType}"), ignoring`,
            );
            this.cancelCookAnim();
            return;
        }

        if (throwableDef.heavyType && throwableDef.changeTime) {
            if (this.cookTicker >= throwableDef.changeTime) {
                const heavyDef = this.player.game.weaponStats.def(throwableDef.heavyType);
                // fall back to the light variant if the heavy one isn't a real def
                if (heavyDef?.type === "throwable") {
                    throwableType = throwableDef.heavyType;
                    throwableDef = heavyDef;
                }
            }
        }

        let multiplier: number;
        if (throwableDef.forceMaxThrowDistance) {
            multiplier = 1;
        } else if (this.curWeapIdx != GameConfig.WeaponSlot.Throwable || noSpeed) {
            // if selected weapon slot is not throwable, that means player switched slots early and velocity needs to be 0
            multiplier = 0;
        } else {
            // default throw strength algorithm, just based on mouse distance from player
            multiplier =
                math.clamp(
                    this.player.toMouseLen,
                    0,
                    GameConfig.player.throwableMaxMouseDist * 1.8,
                ) / 15;
        }

        const throwStr = multiplier * throwableDef.throwPhysics.speed;

        // position of throwing hand
        let pos = v2.add(
            this.player.pos,
            v2.rotate(
                v2.create(0.5, -1.0),
                Math.atan2(this.player.dir.y, this.player.dir.x),
            ),
        );
        let closestDist = Number.MAX_VALUE;
        let spawnPos = v2.copy(pos);
        const spawnHeight = 0.5;

        // clip it to obstacles, similar to bullets
        // so it doesn't spawn inside walls
        const objs = this.player.game.grid.intersectLineSegment(this.player.pos, pos);

        for (let i = 0; i < objs.length; i++) {
            const obj = objs[i];
            if (obj.__type !== ObjectType.Obstacle) continue;

            if (
                obj.dead ||
                !obj.collidable ||
                !util.sameLayer(obj.layer, this.player.layer) ||
                obj.height < spawnHeight
            ) {
                continue;
            }

            const res = collider.intersectSegment(obj.collider, this.player.pos, pos);
            if (res) {
                const colPos = v2.add(res.point, v2.mul(res.normal, 0.01));

                const dist = v2.length(v2.sub(colPos, pos));
                if (dist < closestDist) {
                    closestDist = dist;
                    spawnPos = colPos;
                }
            }
        }

        let dir = v2.copy(this.player.dir);
        // Aim toward a point some distance infront of the player
        if (throwableDef.aimDistance > 0.0) {
            const aimTarget = v2.add(
                this.player.pos,
                v2.mul(this.player.dir, throwableDef.aimDistance),
            );
            dir = v2.normalizeSafe(v2.sub(aimTarget, spawnPos), v2.create(1.0, 0.0));
        }

        // Incorporate some of the player motion into projectile velocity
        const vel = v2.add(
            v2.mul(this.player.moveVel, throwableDef.throwPhysics.playerVelMult),
            // player mouse position is irrelevant for max throwing distance
            v2.mul(dir, throwStr),
        );

        // mines can't be placed inside another mine's detection radius: if this
        // one would land in one, abort the throw silently (no throw animation,
        // mine not consumed) and tell the player the spot is already mined
        if (throwableDef.proximityMine) {
            const landing = this.predictThrowLanding(throwableDef, spawnPos, vel);
            if (this.mineWithin(landing, throwableDef.proximityMine.triggerRad)) {
                // reset the cook animation so the player doesn't stay stuck holding it
                this.player.cancelAnim();
                const msg = new net.PickupMsg();
                msg.type = net.PickupMsgType.AlreadyMined;
                msg.item = oldThrowableType;
                this.player.msgsToSend.push({ type: net.MsgType.Pickup, msg });
                return;
            }
        }

        const fuseTime = math.max(
            0.0,
            throwableDef.fuseTime - (throwableDef.cookable ? this.cookTicker : 0),
        );
        const projectile = this.player.game.projectileBarn.addProjectile(
            this.player.__id,
            throwableType,
            spawnPos,
            spawnHeight,
            this.player.layer,
            vel,
            fuseTime,
            GameConfig.DamageType.Player,
            dir,
            oldThrowableType,
        );

        if (oldThrowableType == "strobe" && throwableDef.strikeDelay) {
            this.setupStrobe(projectile, throwableDef);
        }

        // Only animate the throw while the throwable is still the equipped weapon. The
        // throw anim's client side effects resolve the *active weapon* as a throwable, so
        // sending it with a gun/melee equipped (throws triggered by a slot switch, going
        // down, dying) crashes every client that sees this player.
        if (this.curWeapIdx === GameConfig.WeaponSlot.Throwable) {
            const animationDuration = GameConfig.player.throwTime;
            this.player.playAnim(GameConfig.Anim.Throw, animationDuration);
        } else {
            this.cancelCookAnim();
        }

        /**
         * Remove the throwable from the inventory
         * This will handle showing next throwables or switching weapons if theres none left
         */
        this.player.invManager.take(oldThrowableType, 1);
    }

    /**
     * switch weapons slot throwable to the next one in the throwables array
     * only call this method after the inventory state has been updated accordingly, this function only changes the weaponManager.weapons' state
     */
    showNextThrowable(): void {
        const slot = WeaponSlot.Throwable;
        const startingIndex = throwableList.indexOf(this.weapons[slot].type) + 1;
        for (let i = startingIndex; i < startingIndex + throwableList.length; i++) {
            const arrayIndex = i % throwableList.length;
            const type = throwableList[arrayIndex];

            if (!throwableList.includes(type)) {
                continue;
            }

            if (this.player.invManager.has(type as InventoryItem)) {
                this.setWeapon(slot, type, 0);
                return;
            }
        }

        if (this.curWeapIdx === slot) {
            const newSlot = this.weapons[this.lastWeaponIdx].type
                ? this.lastWeaponIdx
                : WeaponSlot.Melee;
            this.setCurWeapIndex(newSlot);
        }
        this.setWeapon(slot, "", 0);
    }

    switchAmmoType(): void {
        const curWeap = this.weapons[this.curWeapIdx];
        if (!curWeap.type) return;
        const def = this.player.game.weaponStats.def(curWeap.type)!;
        if (def.type !== "gun") return;
        const gunDef = def as GunDef;
        if (!gunDef.secondAmmo) return;

        //switching to other gun def
        const newWeaponType = gunDef.secondAmmo;
        const weaponAmmoType = gunDef.ammo;
        const weaponAmmoCount = curWeap.ammo;

        // Check if the new weapon should preserve ammo from the previous form
        const newWeaponDef = this.player.game.weaponStats.def(newWeaponType) as GunDef;

        // --- Granaten-Launcher (modified_hk416 <-> modified_hk416_grenade) ---
        // Kugel- und Granaten-Modus haben unabhängige Magazine (556mm bzw.
        // geladene Granate). `secondaryClip` stasht das jeweils inaktive Magazin,
        // `loadedThrowable` (gechamberte Granate) bleibt am Slot erhalten – so
        // bleibt sowohl das 556mm-Mag als auch die geladene Granate beim
        // Umschalten erhalten.
        if (gunDef.launchThrowable || newWeaponDef.launchThrowable) {
            // Eintritts-Guard: in den Granaten-Modus nur wechseln, wenn bereits
            // eine Granate gestasht/geladen ist oder eine Wurfwaffe im Inv liegt.
            if (newWeaponDef.launchThrowable) {
                const alreadyChambered = (curWeap.secondaryClip ?? 0) > 0;
                const throwableType = this.weapons[WeaponSlot.Throwable].type;
                const hasThrowable =
                    !!throwableType &&
                    this.player.invManager.get(throwableType as InventoryItem) > 0;
                if (!alreadyChambered && !hasThrowable) return;
            }

            if (
                this.player.actionType === GameConfig.Action.Reload ||
                this.player.actionType === GameConfig.Action.ReloadAlt
            ) {
                this.player.cancelAction();
            }

            const stashed = curWeap.secondaryClip ?? 0;
            const currentClip = curWeap.ammo;
            this.setWeapon(this.curWeapIdx, newWeaponType, stashed);
            this.weapons[this.curWeapIdx].secondaryClip = currentClip;
            if (this.weapons[this.curWeapIdx].ammo <= 0) {
                this.tryReload();
            }
            return;
        }

        //return if we dont have ammo for new gun
        if (!this.isInfinite(newWeaponDef) && !this.player.invManager.has(newWeaponDef.ammo as InventoryItem) && (weaponAmmoCount > 0 || this.player.invManager.has(weaponAmmoType as InventoryItem))) {
            return;
        }

        if (
            this.player.actionType === GameConfig.Action.Reload ||
            this.player.actionType === GameConfig.Action.ReloadAlt
        ) {
            this.player.cancelAction();
        }


        const shouldPreserveAmmo = newWeaponDef && newWeaponDef.preserveSecondAmmo;

        let ammoToSet = 0;

        if (shouldPreserveAmmo) {
            const ammoTypesMatch = weaponAmmoType === newWeaponDef.ammo;

            if (ammoTypesMatch) {
                // Same ammo type: keep the ammo in the gun
                ammoToSet = weaponAmmoCount;
            } else {
                // Different ammo types: return old ammo to inventory, take from new ammo type
                if (!this.isInfinite(gunDef)) {
                    const res = this.player.invManager.give(
                        weaponAmmoType as InventoryItem,
                        weaponAmmoCount,
                    );
                    let amountToDrop = res.remaining;
                    if (amountToDrop > 0) {
                        this.player.dropLoot(
                            weaponAmmoType as InventoryItem,
                            amountToDrop,
                            true,
                        );
                    }
                }

                // Take from new ammo type inventory and load it
                if (!this.isInfinite(newWeaponDef)) {
                    const ammoAvailable = this.player.invManager.get(
                        newWeaponDef.ammo as InventoryItem,
                    );
                    ammoToSet = Math.min(weaponAmmoCount, ammoAvailable);
                    if (ammoToSet > 0) {
                        this.player.invManager.take(
                            newWeaponDef.ammo as InventoryItem,
                            ammoToSet,
                        );
                    }
                }else {
                    ammoToSet = weaponAmmoCount;
                }
            }
        } else {
            // Original behavior: return ammo to inventory and reload
            let amountToDrop = 0;
            if (!this.isInfinite(gunDef)) {
                const res = this.player.invManager.give(
                    weaponAmmoType as InventoryItem,
                    weaponAmmoCount,
                );
                amountToDrop = res.remaining;
                if (amountToDrop > 0)
                    this.player.dropLoot(
                        weaponAmmoType as InventoryItem,
                        amountToDrop,
                        true,
                    );
            }
        }

        this.setWeapon(this.curWeapIdx, newWeaponType, ammoToSet);
        if (ammoToSet <= 0) {
            this.tryReload();
        }
    }

    upgradeCurrentWeapon(): void {
        const pickupMsg = new net.PickupMsg();

        const activeWeaponType = this.player.activeWeapon;
        const playerCurWeapIdx = this.player.weaponManager.curWeapIdx;
        if (!activeWeaponType) {
            pickupMsg.type = net.PickupMsgType.NoWeaponUpgrade;
            this.player.msgsToSend.push({
                type: net.MsgType.Pickup,
                msg: pickupMsg,
            });
            return;
        }

        const weapon = GunDefs[activeWeaponType];
        if (!weapon) {
            pickupMsg.type = net.PickupMsgType.NoWeaponUpgrade;
            this.player.msgsToSend.push({
                type: net.MsgType.Pickup,
                msg: pickupMsg,
            });
            return;
        }

        if (!weapon.upgraded) {
            pickupMsg.type = net.PickupMsgType.NoWeaponUpgrade;
            this.player.msgsToSend.push({
                type: net.MsgType.Pickup,
                msg: pickupMsg,
            });
            return;
        }

        const upgradedWeaponDef = GunDefs[weapon.upgraded.gun];
        if (!upgradedWeaponDef) {
            pickupMsg.type = net.PickupMsgType.NoWeaponUpgrade;
            this.player.msgsToSend.push({
                type: net.MsgType.Pickup,
                msg: pickupMsg,
            });
            return;
        }
        const cost = weapon.upgraded.cost;
        if (this.player.invManager.get("construction_item") < cost) {
            pickupMsg.type = net.PickupMsgType.NotEnoughResources;
            pickupMsg.count = cost;
            this.player.msgsToSend.push({
                type: net.MsgType.Pickup,
                msg: pickupMsg,
            });
            return;
        }

        this.player.invManager.take("construction_item", cost);
        if (upgradedWeaponDef.backpackFed) {
            // feeds from the backpack (M249 [+]): no free full clip - what was loaded
            // goes back into the backpack
            const loaded = this.weapons[playerCurWeapIdx].ammo;
            if (loaded > 0 && this.player.invManager.isValid(upgradedWeaponDef.ammo)) {
                this.player.invManager.giveAndDrop(upgradedWeaponDef.ammo, loaded);
            }
            this.player.weaponManager.setWeapon(playerCurWeapIdx, weapon.upgraded.gun, 0);
        } else {
            this.player.weaponManager.setWeapon(
                playerCurWeapIdx,
                weapon.upgraded.gun,
                upgradedWeaponDef.maxClip,
            );
        }

        pickupMsg.type = net.PickupMsgType.WeaponUpgraded;
        this.player.msgsToSend.push({
            type: net.MsgType.Pickup,
            msg: pickupMsg,
        });
        
        const pickupExtraMsg = new net.PickupExtraMsg();

        const modifiedWeapon = weapon.upgraded.gun
        // const modifiedWeapon = (this.player.game.weaponStats.def(weapon.upgraded.gun) as GunDef).name; //sends the name immediately for header
        pickupExtraMsg.modifiedWeapon = modifiedWeapon;
        this.player.msgsToSend.push({
            type: net.MsgType.PickupExtra,
            msg: pickupExtraMsg,
        });
    }
}
