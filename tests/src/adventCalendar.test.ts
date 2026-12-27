import { describe, expect, test } from "vitest";
import {
    ADVENT_CALENDAR,
    ADVENT_DAYS,
    adventActive,
    adventDayRange,
    adventDoorOpenable,
    adventToday,
} from "../../shared/defs/adventCalendar.ts";
import { PassDefs } from "../../shared/defs/gameObjects/passDefs.ts";
import { UnlockDefs } from "../../shared/defs/gameObjects/unlockDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";

describe("advent calendar", () => {
    test("a reward behind every door - fries and / or real items nobody owns by default", () => {
        const defaults = new Set(UnlockDefs.unlock_default.unlocks);
        const passItems = new Set<string>();
        for (const pass of Object.values(PassDefs)) {
            for (const it of pass.items) passItems.add(it.item);
            const donator = (pass as { donatorSkin?: string }).donatorSkin;
            if (donator) passItems.add(donator);
        }
        for (let day = 1; day <= ADVENT_DAYS; day++) {
            const r = ADVENT_CALENDAR.days[day];
            expect(r, `day ${day}`).toBeDefined();
            expect((r.fries ?? 0) > 0 || (r.items?.length ?? 0) > 0, `day ${day} gives something`).toBe(true);
            for (const item of r.items ?? []) {
                expect(GameObjectDefs.typeToDefSafe(item), item).toBeDefined();
                expect(defaults.has(item), `${item} is default-owned`).toBe(false);
                expect(passItems.has(item), `${item} is a pass item`).toBe(false);
            }
        }
        expect(Object.keys(ADVENT_CALENDAR.days)).toHaveLength(ADVENT_DAYS);
    });

    test("Berlin days: a door's day starts at midnight in Berlin (23:00 UTC the day before)", () => {
        const { start, end } = adventDayRange(1);
        expect(start.toISOString()).toBe(`${ADVENT_CALENDAR.year}-11-30T23:00:00.000Z`);
        expect(end.toISOString()).toBe(`${ADVENT_CALENDAR.year}-12-01T23:00:00.000Z`);
        expect(adventDayRange(24).start.toISOString()).toBe(`${ADVENT_CALENDAR.year}-12-23T23:00:00.000Z`);
    });

    test("which day it is, and which doors can be opened: its day and the day after, never later", () => {
        const y = ADVENT_CALENDAR.year;
        const at = (iso: string) => new Date(iso);
        expect(adventToday(at(`${y}-11-30T22:59:59Z`))).toBe(0);
        expect(adventToday(at(`${y}-11-30T23:00:00Z`))).toBe(1);
        expect(adventToday(at(`${y}-12-06T12:00:00+01:00`))).toBe(6);
        expect(adventToday(at(`${y}-12-24T23:59:59+01:00`))).toBe(24);
        expect(adventToday(at(`${y}-12-26T00:00:00+01:00`))).toBe(26);

        const dec6 = at(`${y}-12-06T12:00:00+01:00`);
        expect(adventDoorOpenable(6, dec6)).toBe(true);
        expect(adventDoorOpenable(5, dec6)).toBe(true);
        expect(adventDoorOpenable(4, dec6)).toBe(false);
        expect(adventDoorOpenable(7, dec6)).toBe(false);
        // the day after Christmas Eve: door 24 still, then nothing
        expect(adventDoorOpenable(24, at(`${y}-12-25T20:00:00+01:00`))).toBe(true);
        expect(adventDoorOpenable(24, at(`${y}-12-26T00:00:00+01:00`))).toBe(false);

        expect(adventActive(at(`${y}-11-25T12:00:00Z`))).toBe(false);
        expect(adventActive(at(`${y}-12-01T00:00:00+01:00`))).toBe(true);
        expect(adventActive(at(`${y}-12-25T23:59:59+01:00`))).toBe(true);
        expect(adventActive(at(`${y}-12-26T00:00:00+01:00`))).toBe(false);
    });
});
