import { and, eq, like, sql } from "drizzle-orm";
import {
    ADVENT_CALENDAR,
    ADVENT_DAYS,
    type AdventOpenResponse,
    type AdventStatusResponse,
    adventActive,
    adventDoorOpenable,
    adventToday,
} from "../../../../shared/defs/adventCalendar";
import { db } from "./index";
import { goldenFriesLedgerTable, itemsTable, passItemGrantsTable, usersTable } from "./schema";

/** The grant ledger key of a door (pass_item_grants) - also the fries ledger reason. */
const doorKey = (day: number) => `advent:${ADVENT_CALENDAR.year}:${day}`;

/**
 * "Now" for the calendar. Outside production `ADVENT_NOW` (an ISO date) fakes it, to try
 * the calendar before December: e.g. ADVENT_NOW=2026-12-03T12:00:00+01:00.
 */
export function adventNow(): Date {
    const fake = process.env.NODE_ENV !== "production" ? process.env.ADVENT_NOW : undefined;
    const d = fake ? new Date(fake) : new Date();
    return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** The doors already opened (by day). */
async function openedDays(userId: string): Promise<Set<number>> {
    const rows = await db
        .select({ key: passItemGrantsTable.grantKey })
        .from(passItemGrantsTable)
        .where(and(eq(passItemGrantsTable.userId, userId), like(passItemGrantsTable.grantKey, `advent:${ADVENT_CALENDAR.year}:%`)));
    return new Set(rows.map((r) => Number(r.key.split(":")[2])));
}

export async function getAdventStatus(userId: string, now = adventNow()): Promise<AdventStatusResponse> {
    const opened = await openedDays(userId);
    const days = [];
    for (let day = 1; day <= ADVENT_DAYS; day++) {
        days.push({
            day,
            reward: ADVENT_CALENDAR.days[day] ?? {},
            opened: opened.has(day),
            openable: !opened.has(day) && adventDoorOpenable(day, now),
        });
    }
    return { active: adventActive(now), today: adventToday(now), days };
}

/**
 * Opens a door: on its day or the day after (ADVENT_LATE_DAYS), once. Pays the reward in
 * one transaction; the grant marker (user, door) is the lock, so a double click / two tabs
 * can never pay twice.
 */
export async function openAdventDay(userId: string, day: number, now = adventNow()): Promise<AdventOpenResponse> {
    if (!adventDoorOpenable(day, now)) {
        return { success: false, error: day > adventToday(now) ? "not_yet" : "too_late" };
    }

    const reward = ADVENT_CALENDAR.days[day] ?? {};
    const key = doorKey(day);
    const paid = await db.transaction(async (tx) => {
        const inserted = await tx
            .insert(passItemGrantsTable)
            .values({ userId, grantKey: key })
            .onConflictDoNothing()
            .returning({ grantKey: passItemGrantsTable.grantKey });
        if (!inserted.length) return false;
        const items = reward.items ?? [];
        if (items.length) {
            const t = Date.now();
            await tx.insert(itemsTable).values(items.map((type) => ({ userId, type, source: "advent", timeAcquired: t })));
        }
        if (reward.fries && reward.fries > 0) {
            const [row] = await tx
                .update(usersTable)
                .set({ goldenFries: sql`${usersTable.goldenFries} + ${reward.fries}` })
                .where(eq(usersTable.id, userId))
                .returning({ balance: usersTable.goldenFries });
            await tx.insert(goldenFriesLedgerTable).values({
                userId,
                amount: reward.fries,
                reason: key,
                balanceAfter: row?.balance ?? 0,
            });
        }
        return true;
    });
    return paid ? { success: true, reward } : { success: false, error: "already_opened" };
}
