import { z } from "zod";

/**
 * The advent calendar (main menu → Advent Calendar): a door for each of Dec 1-24. A
 * logged-in player can open a door on its day - and on the day after (one day late is
 * fine), never later. Nothing to play for it.
 *
 * Days are Berlin days (December: UTC+1, no daylight saving).
 *
 * Rewards: `fries` (Golden Fries) and/or `items` (item types, one each - keys,
 * cosmetics). To add a cosmetic later, put its type into a day's `items` (it must be a
 * GameObjectDefs type, not default-owned; see the adventCalendar test).
 *
 * The grant ledger key per door is `advent:<year>:<day>` (pass_item_grants) - never
 * change the year of a running calendar, that pays every door out again.
 */
export interface AdventReward {
    fries?: number;
    items?: string[];
}

/** A door can still be opened this many days after its own day. */
export const ADVENT_LATE_DAYS = 1;

export const ADVENT_CALENDAR = {
    year: 2026,
    /** UTC offset of the calendar's days (Berlin in December) */
    utcOffset: "+01:00",
    /** day (1-24) → its reward */
    days: {
        1: { items: ["outfitWinter"] },
        2: { fries: 75 },
        3: { fries: 75 },
        4: { items: ["key_wooden"] },
        5: { fries: 100 },
        // Nikolaus
        6: { items: ["outfitChristmasTree"] },
        7: { fries: 100 },
        8: { items: ["outfitGingerbread"] },
        9: { fries: 125 },
        10: { items: ["key_wooden"] },
        11: { fries: 100 },
        12: { items: ["bowie_ice"] },
        13: { fries: 125 },
        14: { items: ["key_soviet"] },
        15: { fries: 125 },
        16: { items: ["outfitCrusader"] },
        17: { fries: 150 },
        18: { fries: 150 },
        // Wedding lol
        19: { items: ["outfitCamoDeer"] },
        20: { items: ["key_airdrop"] },
        21: { items: ["outfitSnowman"] },
        22: { items: ["key_soviet"] },
        23: { fries: 250 },
        // Heiligabend
        24: { items: ["outfitSnowyClaus", "karambit_ice"] },
    } as Record<number, AdventReward>,
};

export const ADVENT_DAYS = 24;

/** Start (inclusive) and end (exclusive) of a calendar day. */
export function adventDayRange(day: number): { start: Date; end: Date } {
    const iso = (d: number) => `${ADVENT_CALENDAR.year}-12-${String(d).padStart(2, "0")}T00:00:00${ADVENT_CALENDAR.utcOffset}`;
    const start = new Date(iso(day));
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    return { start, end };
}

/** The day of December it is at `now` (Berlin): 0 before Dec 1, then 1, 2, ... (also
 *  past 24). */
export function adventToday(now: Date): number {
    const start = adventDayRange(1).start.getTime();
    if (now.getTime() < start) return 0;
    return Math.floor((now.getTime() - start) / (24 * 3600 * 1000)) + 1;
}

/** Whether door `day` can be opened at `now` (its day, or up to ADVENT_LATE_DAYS later). */
export function adventDoorOpenable(day: number, now: Date): boolean {
    const today = adventToday(now);
    return day >= 1 && day <= ADVENT_DAYS && today >= day && today <= day + ADVENT_LATE_DAYS;
}

/** Whether the calendar is shown (some door can be opened) at `now`. */
export function adventActive(now: Date): boolean {
    const today = adventToday(now);
    return today >= 1 && today <= ADVENT_DAYS + ADVENT_LATE_DAYS;
}

// ── API ─────────────────────────────────────────────────────────────────────

export interface AdventDayStatus {
    day: number;
    reward: AdventReward;
    opened: boolean;
    /** can be opened right now (not opened yet, its day or the day after) */
    openable: boolean;
}

export interface AdventStatusResponse {
    /** whether the calendar runs right now */
    active: boolean;
    /** see adventToday */
    today: number;
    days: AdventDayStatus[];
}

export const zAdventOpenRequest = z.object({ day: z.number().int().min(1).max(ADVENT_DAYS) });

export type AdventOpenResponse =
    | { success: true; reward: AdventReward }
    | { success: false; error: "not_yet" | "too_late" | "already_opened" };
