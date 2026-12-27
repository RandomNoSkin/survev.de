import $ from "jquery";
import {
    type AdventDayStatus,
    type AdventOpenResponse,
    type AdventReward,
    type AdventStatusResponse,
    adventActive,
} from "../../../shared/defs/adventCalendar";
import { GameObjectDefs } from "../../../shared/defs/register";
import type { Account } from "../account";
import { helpers } from "../helpers";

const FRIES_ICON = "img/gui/golden-fries.svg";
/** the loadout menu's rarity colors (stock .. mythic) - the reveal's glow */
const RARITY_COLORS = ["#c5c5c5", "#c5c5c5", "#12ff00", "#00deff", "#f600ff", "#d96100"];
const RARITY_NAMES = ["Stock", "Common", "Uncommon", "Rare", "Epic", "Mythic"];
const FRIES_COLOR = "#f1c40f";

/** December by the browser's clock - in dev always: the server's (fakeable) clock decides. */
const maybeActive = () => IS_DEV || adventActive(new Date());

type ItemDef = { name?: string; rarity?: number };
const defOf = (type: string) => GameObjectDefs.typeToDefSafe(type) as ItemDef | undefined;

interface RewardPart {
    icon: string;
    label: string;
    /** glow color */
    color: string;
    /** "Mythic", "Golden Fries", ... */
    sub: string;
}

/** What a reward gives, one entry per thing. */
function rewardParts(reward: AdventReward): RewardPart[] {
    const out: RewardPart[] = [];
    if (reward.fries) out.push({ icon: FRIES_ICON, label: `${reward.fries} Golden Fries`, color: FRIES_COLOR, sub: "Currency" });
    for (const type of reward.items ?? []) {
        const def = defOf(type);
        const r = def?.rarity ?? 1;
        out.push({
            icon: helpers.getSvgFromGameType(type),
            label: def?.name ?? type,
            color: RARITY_COLORS[r] ?? RARITY_COLORS[1],
            sub: RARITY_NAMES[r] ?? "",
        });
    }
    return out;
}

type DoorState = "opened" | "ready" | "missed" | "locked";

const OPEN_ERRORS: Record<string, string> = {
    not_yet: "This door's day hasn't come yet.",
    too_late: "Too late - a door can only be opened on its day or the day after.",
    already_opened: "Already opened.",
};

/** how long the present shakes, and how long the lid takes to fly off (ms - see the CSS) */
const SHAKE_MS = 650;
const UNWRAP_MS = 550;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The advent calendar (main menu): 24 doors, each can be opened on its day or the day
 * after (see shared/defs/adventCalendar.ts). Opening one: the present shakes, its lid
 * flies off, then a reveal shows what was inside.
 */
export class AdventCalendarUi {
    private backdrop = $("<div/>", { class: "advent-backdrop" });
    private panel = $("<div/>", { class: "advent-panel" });
    private status: AdventStatusResponse | null = null;
    private busy = false;
    private message = "";
    /** dev, calendar not running (server date): a made-up Dec 6 to look at (clicks stay local) */
    private preview: AdventStatusResponse | null = null;

    constructor(
        private account: Account,
        private button: JQuery<HTMLElement>,
    ) {
        this.backdrop.append(this.panel).hide();
        this.backdrop.on("click", (e) => {
            if (e.target === this.backdrop[0] && !this.busy) this.close();
        });
        $(document.body).append(this.backdrop);
        this.button.on("click", () => this.open());
        // the button only during the calendar (the server decides what really opens)
        // (dev: always - see the preview)
        this.button.toggle(IS_DEV || adventActive(new Date()));
        // a door to open: a mark on the button
        this.account.addEventListener("login", () => this.refreshBadge());
        this.refreshBadge();
    }

    private refreshBadge() {
        if (!maybeActive() || !this.account.loggedIn) {
            this.button.removeClass("advent-has-door");
            return;
        }
        this.account.ajaxRequest("/api/user/advent", {}, (err, res: AdventStatusResponse) => {
            if (err || !res) return;
            this.status = res;
            this.button.toggle(IS_DEV || res.active);
            this.button.toggleClass("advent-has-door", res.days.some((d) => d.openable));
            // (not in the middle of opening a door - that renders once it's done)
            if (this.backdrop.is(":visible") && !this.busy) this.render();
        });
    }

    open() {
        this.backdrop.show();
        this.message = "";
        if (!this.account.loggedIn) {
            this.status = null;
            this.render();
            return;
        }
        if (!this.status) this.panel.html('<div class="advent-note">Loading…</div>');
        else this.render();
        this.refreshBadge();
    }

    close() {
        this.backdrop.hide();
    }

    /** What the panel shows: the real status, or the dev preview. */
    private get view(): AdventStatusResponse | null {
        const s = this.status;
        if (!s || s.active || !IS_DEV) return s;
        if (!this.preview) {
            const today = 6;
            this.preview = {
                active: true,
                today,
                days: s.days.map((d) => ({
                    ...d,
                    opened: d.day <= 2,
                    openable: d.day > 2 && d.day >= today - 1 && d.day <= today,
                })),
            };
        }
        return this.preview;
    }

    private get previewing(): boolean {
        return !!this.preview && this.view === this.preview;
    }

    private stateOf(d: AdventDayStatus, s: AdventStatusResponse): DoorState {
        if (d.opened) return "opened";
        if (d.openable) return "ready";
        return d.day > s.today ? "locked" : "missed";
    }

    private render() {
        this.panel.empty();
        // decoration: a string of lights, falling snow
        const lights = $("<div/>", { class: "advent-lights" });
        for (let i = 0; i < 22; i++) lights.append($("<span/>"));
        const snow = $("<div/>", { class: "advent-snow" });
        for (let i = 0; i < 28; i++) {
            snow.append(
                $("<span/>", { text: "❄" }).css({
                    left: `${Math.random() * 100}%`,
                    "font-size": `${8 + Math.random() * 12}px`,
                    "animation-duration": `${7 + Math.random() * 8}s`,
                    "animation-delay": `${-Math.random() * 15}s`,
                    opacity: 0.3 + Math.random() * 0.5,
                }),
            );
        }
        this.panel.append(lights, snow);

        const head = $("<div/>", { class: "advent-head" }).append(
            $("<div/>", { class: "advent-title" }).append(
                $("<h2/>", { text: "Advent Calendar" }),
                $("<div/>", { class: "advent-subtitle", text: "A present every day until Christmas Eve" }),
            ),
            $("<span/>", { class: "advent-close", html: "&times;" }).on("click", () => {
                if (!this.busy) this.close();
            }),
        );
        this.panel.append(head);
        if (!this.account.loggedIn) {
            this.panel.append($("<div/>", { class: "advent-note", text: "Log in to open the advent calendar." }));
            return;
        }
        const s = this.view;
        if (!s) return;
        if (this.status && !this.status.active) {
            if (!IS_DEV) {
                this.panel.append($("<div/>", { class: "advent-note", text: "The advent calendar isn't running right now." }));
                return;
            }
            this.panel.append(
                $("<div/>", {
                    class: "advent-message",
                    text: "DEV PREVIEW (not running by the server's date): a made-up Dec 6 - clicks don't reach the " +
                        "server. For the real thing start the server with ADVENT_NOW=2026-12-06T12:00:00+01:00.",
                }),
            );
        }
        if (this.message) this.panel.append($("<div/>", { class: "advent-message", text: this.message }));
        const grid = $("<div/>", { class: "advent-grid" });
        for (const d of s.days) grid.append(this.door(d, s));
        this.panel.append(
            grid,
            $("<div/>", {
                class: "advent-note",
                text: "Forgot a door? You can still open it the day after - but not later.",
            }),
        );
    }

    private rewardIcons(reward: AdventReward): JQuery<HTMLElement> {
        const icons = $("<div/>", { class: "advent-icons" });
        for (const p of rewardParts(reward)) icons.append($("<img/>", { src: p.icon, alt: p.label, title: p.label }));
        return icons;
    }

    private door(d: AdventDayStatus, s: AdventStatusResponse): JQuery<HTMLElement> {
        const state = this.stateOf(d, s);
        const el = $("<div/>", { class: `advent-door advent-${state}`, "data-day": d.day });
        if (state === "opened" || state === "missed") {
            const parts = rewardParts(d.reward);
            el.append(
                $("<div/>", { class: "advent-day", text: String(d.day) }),
                this.rewardIcons(d.reward),
                $("<div/>", { class: "advent-label", text: state === "missed" ? "Missed" : parts.map((p) => p.label).join(" + ") }),
            );
            if (state === "opened") el.css("--advent-glow", parts[0]?.color ?? FRIES_COLOR);
            return el;
        }
        // a wrapped present: the box, its lid with a bow, the day's number on a tag
        const color = ["red", "green", "blue", "gold", "purple"][(d.day * 7) % 5];
        el.addClass(`advent-color-${color}`);
        el.append(
            $("<div/>", { class: "advent-box" }).append($("<div/>", { class: "advent-ribbon-v" })),
            $("<div/>", { class: "advent-lid" }).append(
                $("<div/>", { class: "advent-ribbon-v" }),
                $("<div/>", { class: "advent-bow" }).append($("<span/>"), $("<span/>")),
            ),
            $("<div/>", { class: "advent-number", text: String(d.day) }),
        );
        if (state === "ready") {
            // yesterday's: the last chance
            const late = d.day < s.today;
            el.append($("<div/>", { class: "advent-open-label", text: late ? "Open! (last day)" : "Open!" }));
            el.on("click", () => void this.openDoor(d.day, el));
        }
        return el;
    }

    /** Opens a door: shake + server request together, lid off with sparkles, then the reveal. */
    private async openDoor(day: number, el: JQuery<HTMLElement>) {
        if (this.busy) return;
        this.busy = true;
        this.message = "";
        el.addClass("advent-shaking");
        const request = this.previewing
            ? Promise.resolve<AdventOpenResponse | null>({ success: true, reward: this.view!.days[day - 1].reward })
            : new Promise<AdventOpenResponse | null>((resolve) => {
                this.account.ajaxRequest("/api/user/advent/open", { day }, (err, res: AdventOpenResponse) => {
                    resolve(err || !res ? null : res);
                });
            });
        const [res] = await Promise.all([request, wait(SHAKE_MS)]);
        el.removeClass("advent-shaking");

        if (!res || !res.success) {
            this.busy = false;
            this.message = res ? (OPEN_ERRORS[res.error] ?? "Can't open this door.") : "Something went wrong - try again.";
            this.render();
            return;
        }

        // the lid flies off, sparkles burst out
        el.addClass("advent-unwrapping");
        const parts = rewardParts(res.reward);
        this.sparkles(el, parts[0]?.color ?? FRIES_COLOR);
        await wait(UNWRAP_MS);

        const d = this.view?.days.find((x) => x.day === day);
        if (d) {
            d.opened = true;
            d.openable = false;
        }
        await this.reveal(day, parts);
        this.busy = false;
        this.render();
        // the new balance / items (the fries animation plays on the balance change)
        if (!this.previewing) this.account.loadProfile();
    }

    /** A burst of little stars from the present. */
    private sparkles(el: JQuery<HTMLElement>, color: string) {
        for (let i = 0; i < 18; i++) {
            const angle = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
            const dist = 50 + Math.random() * 60;
            el.append(
                $("<span/>", { class: "advent-sparkle", text: Math.random() < 0.5 ? "✦" : "✧" }).css({
                    "--dx": `${Math.cos(angle) * dist}px`,
                    "--dy": `${Math.sin(angle) * dist}px`,
                    color: Math.random() < 0.5 ? color : "#fff6c8",
                    "animation-delay": `${Math.random() * 120}ms`,
                }),
            );
        }
    }

    /** What was inside, big: light rays, a pop, the rarity's glow. Resolves when closed. */
    private reveal(day: number, parts: RewardPart[]): Promise<void> {
        return new Promise((resolve) => {
            const main = parts[0];
            const overlay = $("<div/>", { class: "advent-reveal" }).css("--advent-glow", main?.color ?? FRIES_COLOR);
            const items = $("<div/>", { class: "advent-reveal-items" });
            parts.forEach((p, i) => {
                items.append(
                    $("<div/>", { class: "advent-reveal-item" }).css({ "--advent-glow": p.color, "animation-delay": `${150 + i * 180}ms` }).append(
                        $("<div/>", { class: "advent-rays" }),
                        $("<img/>", { src: p.icon, alt: p.label }),
                        $("<div/>", { class: "advent-reveal-name", text: p.label }),
                        $("<div/>", { class: "advent-reveal-sub", text: p.sub }).css("color", p.color),
                    ),
                );
            });
            const done = () => {
                overlay.addClass("advent-reveal-out");
                setTimeout(() => {
                    overlay.remove();
                    resolve();
                }, 250);
            };
            overlay.append(
                $("<div/>", { class: "advent-reveal-card" }).append(
                    $("<div/>", { class: "advent-reveal-title", text: `Door ${day}` }),
                    items,
                    $("<a/>", { class: "btn-green btn-darken advent-reveal-btn", text: "Claim" }).on("click", done),
                ),
            );
            overlay.on("click", (e) => {
                if (e.target === overlay[0]) done();
            });
            this.backdrop.append(overlay);
        });
    }
}
