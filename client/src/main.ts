import { AdventCalendarUi } from "./ui/adventCalendar";
import { ArenaMenu, ArenaProgressPanel } from "./ui/arenaMenu";
import { ArenaTutorial, tutorialContext, tutorialPages } from "./ui/arenaTutorial";
import $ from "jquery";
import * as PIXI from "pixi.js-legacy";
import { GameConfig } from "../../shared/gameConfig";
import * as net from "../../shared/net/net";
import type {
    FindGameBody,
    FindGameError,
    FindGameMatchData,
    FindGameResponse,
} from "../../shared/types/api";
import { math } from "../../shared/utils/math";
import { util } from "../../shared/utils/util";
import { Account } from "./account";
import { Ambiance } from "./ambiance";
import { api } from "./api";
import { AudioManager } from "./audioManager";
import { ConfigManager, type ConfigType } from "./config";
import { startCosmeticStats } from "./cosmeticStatsClient";
import { device } from "./device";
import { errorLogManager } from "./errorLogs";
import { Game } from "./game";
import { GameInfo } from "./gameInfo";
import { helpers } from "./helpers";
import { InputHandler } from "./input";
import { InputBinds, InputBindUi } from "./inputBinds";
import { PingTest } from "./pingTest";
import { proxy } from "./proxy";
import { ReplayPlayer } from "./replay/replayPlayer";
import { ResourceManager } from "./resources";
import { SDK } from "./sdk/sdk";
import { SiteInfo } from "./siteInfo";
import { AuctionUi } from "./ui/auctionUi";
import { ChatUi } from "./ui/chat";
import { LoadoutMenu } from "./ui/loadoutMenu";
import { Localization } from "./ui/localization";
import { MarketUi } from "./ui/marketUi";
import Menu from "./ui/menu";
import { HudLayoutManager } from "./ui/hudLayoutManager";
import { MenuModal } from "./ui/menuModal";
import { LoadoutDisplay } from "./ui/opponentDisplay";
import { OwnersUi } from "./ui/ownersUi";
import { Pass } from "./ui/pass";
import { PremiumUi } from "./ui/premiumUi";
import { TradeUi } from "./ui/tradeUi";
import { PrivateLobbyMenu } from "./ui/privateLobby";
import { ProfileUi } from "./ui/profileUi";
import { ShopUi } from "./ui/shopUi";
import { SocialUi } from "./ui/socialUi";
import { type MatchData, SpectatorMenu } from "./ui/spectatorMenu";
import { TeamMenu } from "./ui/teamMenu";
import { loadStaticDomImages } from "./ui/ui2";

// Private lobby codes are 6 chars (vs. 4 for team codes) so codes/links
// pasted or loaded from the URL hash can be told apart — keep in sync with
// generateLobbyCode() in server/src/privateLobby.ts
const PRIVATE_LOBBY_CODE_LENGTH = 6;

// Matches lobby codes, optionally suffixed with "-<teamId>" for team-specific
// invite links/codes (e.g. "ABC123-2"), "-s" for spectator links, or "-g" for an
// admin watching invisibly (from the dashboard). Group 2 captures the suffix.
// See Room.addPlayer in server/src/privateLobby.ts.
const PRIVATE_LOBBY_CODE_REGEX = new RegExp(
    `^([0-9a-zA-Z]{${PRIVATE_LOBBY_CODE_LENGTH}})(?:-(\\d+|s|g))?$`,
);

/** How long after start the game assets begin loading (see loadMenuAssets). */
const MENU_ASSETS_DELAY_MS = 1500;

export class Application {
    nameInput = $("#player-name-input-solo");
    serverSelect = $("#server-select-main");
    playMode0Btn = $("#btn-start-mode-0");
    playMode1Btn = $("#btn-start-mode-1");
    playMode2Btn = $("#btn-start-mode-2");
    playMode3Btn = $("#btn-start-mode-3");
    spectatorModeBtn = $("#btn-spectator-menu");
    muteBtns = $(".btn-sound-toggle");
    aimLineBtn = $("#btn-game-aim-line");
    masterSliders = $<HTMLInputElement>(".sl-master-volume");
    soundSliders = $<HTMLInputElement>(".sl-sound-volume");
    musicSliders = $<HTMLInputElement>(".sl-music-volume");
    gameMusicSliders = $<HTMLInputElement>(".sl-game-music-volume");
    serverWarning = $("#server-warning");
    languageSelect = $<HTMLSelectElement>(".language-select");
    startMenuWrapper = $("#start-menu-wrapper");
    gameAreaWrapper = $("#game-area-wrapper");
    playButtons = $(".play-button-container");
    playLoading = $(".play-loading-outer");
    playLoadingSpinners = $(".play-loading-spinner");
    errorModal = new MenuModal($("#modal-notification"));
    refreshModal = new MenuModal($("#modal-refresh"));
    notVerifiedModal = new MenuModal($("#modal-not-verified"));
    ipBanModal = new MenuModal($("#modal-ip-banned"));
    rulesModal = new MenuModal($("#modal-rules"));
    config = new ConfigManager();
    localization = new Localization();
    hudLayoutManager = new HudLayoutManager(this.config);

    account!: Account;
    /** main menu → Arena Loadouts (created on first open) */
    arenaMenu?: ArenaMenu;
    adventCalendar?: AdventCalendarUi;
    arenaTutorial?: ArenaTutorial;

    /** The arena modes playable in the selected region now (mapNames). */
    private arenaModesOn(): string[] {
        return this.siteInfo.getModesForSelectedRegion().filter((m) => m.arena && m.enabled).map((m) => m.mapName);
    }

    /**
     * The multiplayer client's tour, for the modes playable now (its last page opens
     * the arena loadouts). `onlyUnseen`: the pages not seen yet only, then marked seen.
     */
    openArenaTutorial(onlyUnseen: boolean) {
        if (!this.siteInfo.loaded) return;
        const ctx = tutorialContext(this.arenaModesOn());
        let pages = tutorialPages(ctx);
        if (onlyUnseen) {
            const seen = this.config.get("arenaTutorialPages") ?? [];
            pages = pages.filter((id) => !seen.includes(id));
            if (!pages.length) return;
            this.config.set("arenaTutorialPages", [...new Set([...seen, ...pages])]);
        }
        this.arenaTutorial ??= new ArenaTutorial(() => {
            this.arenaMenu ??= new ArenaMenu(this.account);
            this.arenaMenu.open();
        });
        this.arenaTutorial.open(ctx, pages);
    }
    loadoutMenu!: LoadoutMenu;
    pass!: Pass;
    profileUi!: ProfileUi;
    shopUi!: ShopUi;
    marketUi!: MarketUi;
    ownersUi!: OwnersUi;
    auctionUi!: AuctionUi;
    premiumUi!: PremiumUi;
    tradeUi!: TradeUi;
    socialUi!: SocialUi;

    pingTest = new PingTest();
    audioManager = new AudioManager();
    ambience = new Ambiance();

    siteInfo!: SiteInfo;
    teamMenu!: TeamMenu;
    privateLobbyMenu!: PrivateLobbyMenu;
    gameInfo!: GameInfo;
    spectatorMenu!: SpectatorMenu;

    pixi: PIXI.Application<PIXI.ICanvas> | null = null;
    /** Whether the render loop is currently driven by the uncapped setTimeout(0) loop
     *  (see setRenderLoopMode) rather than PIXI's default requestAnimationFrame ticker. */
    uncappedRenderLoopActive = false;
    resourceManager: ResourceManager | null = null;
    input: InputHandler | null = null;
    inputBinds: InputBinds | null = null;
    inputBindUi: InputBindUi | null = null;
    game: Game | null = null;
    loadoutDisplay: LoadoutDisplay | null = null;
    domContentLoaded = false;
    configLoaded = false;
    initialized = false;
    active = false;
    sessionId = helpers.random64();
    contextListener = function (e: MouseEvent) {
        e.preventDefault();
    };

    errorMessage = "";
    /** True when this client was opened as a dedicated replay viewer (?replay=…) — locks out all game joining. */
    replaySession = false;
    quickPlayPendingModeIdx = -1;
    findGameAttempts = 0;
    findGameTime = 0;
    pauseTime = 0;
    wasPlayingVideo = false;
    checkedPingTest = false;
    hasFocus = true;
    newsDisplayed = false;

    updateLogoBasedOnLanguage(lang: string) {
        const header = $("#start-row-header");
        if (!header.length) return;
        header.toggleClass("lang-ru", lang === "ru");
    }

    constructor() {
        this.account = new Account(this.config);
        this.loadoutMenu = new LoadoutMenu(this.account, this.localization);
        this.loadoutMenu.crateUi.audioManager = this.audioManager;
        this.pass = new Pass(this.account, this.loadoutMenu, this.localization);
        this.profileUi = new ProfileUi(
            this.account,
            this.localization,
            this.loadoutMenu,
            this.errorModal,
        );
        this.marketUi = new MarketUi(this.account, this.localization);
        this.shopUi = new ShopUi(this.account, this.localization);
        this.shopUi.marketUi = this.marketUi;
        $("#golden-fries-shop-btn").on("click", () => this.shopUi.open());
        // "Owners" (who owns a cosmetic) lives in the Social panel; clicking an owner opens
        // their storefront on the shop's Market tab.
        this.ownersUi = new OwnersUi(this.account, this.localization);
        this.shopUi.ownersUi = this.ownersUi;
        this.ownersUi.onOpenStorefront = (slug) => {
            this.socialUi.modal.hide();
            this.shopUi.openAt("market", "browse");
            this.marketUi.openStorefront(slug);
        };
        // The Auction house tab (bid on / put up items).
        this.auctionUi = new AuctionUi(this.account, this.localization);
        this.shopUi.auctionUi = this.auctionUi;
        // The Premium tab (buy/extend account Premium with Golden Fries).
        this.premiumUi = new PremiumUi(this.account, this.localization);
        this.shopUi.premiumUi = this.premiumUi;
        // The Social panel (gift skins / Golden Fries), opened from the top-right button.
        this.socialUi = new SocialUi(this.account, this.localization);
        this.socialUi.ownersUi = this.ownersUi;
        this.shopUi.socialUi = this.socialUi;
        // Buy orders ("Make offer"), the Sell tab, Recently sold and trade notifications.
        this.tradeUi = new TradeUi(this.account, this.localization, this.marketUi, this.auctionUi);
        this.shopUi.tradeUi = this.tradeUi;
        this.tradeUi.isInGame = () => !!this.game?.connected;
        this.tradeUi.onPending = () => this.shopUi.renderTradesBadge();
        this.tradeUi.onOpenShop = (where) => {
            if (where === "market") this.shopUi.openAt("market");
            else if (where === "auctions") this.shopUi.openAt("market", "auctions");
            else if (where === "requests" || where === "orders") this.shopUi.openAt("trades", where);
            else this.shopUi.openAt("trades");
        };
        this.marketUi.onSellCta = () => this.shopUi.selectTab("sell");
        // Social: invite friends to the team / private lobby you're in, join theirs.
        this.socialUi.toast = (html, onClick) => this.tradeUi.toast(html, onClick);
        this.socialUi.getInviteTarget = () => {
            const code = (url: string) => url.replace(/^#/, "");
            if (this.privateLobbyMenu.active && this.privateLobbyMenu.roomData.roomUrl && !this.privateLobbyMenu.publicSpectator) {
                return { kind: "lobby", code: code(this.privateLobbyMenu.roomData.roomUrl) };
            }
            if (this.teamMenu.active && this.teamMenu.roomData.roomUrl) {
                return { kind: "team", code: code(this.teamMenu.roomData.roomUrl) };
            }
            return null;
        };
        this.socialUi.onJoinInvite = (invite) => {
            if (!this.active) return; // mid-game: the toast only shows in the menu anyway
            this.tryJoinTeam(false, invite.code);
        };
        this.profileUi.socialUi = this.socialUi;
        // Let the Social panel spectate a friend's current game.
        this.socialUi.onSpectate = (region, gameId) =>
            this.spectateFriendGame(region, gameId);
        // Let the loadout menu open the sell dialog, the Owners view (rarity click), and
        // the Social gift flow for an owned item.
        this.loadoutMenu.marketUi = this.marketUi;
        this.loadoutMenu.shopUi = this.shopUi;
        this.loadoutMenu.socialUi = this.socialUi;
        this.loadoutMenu.auctionUi = this.auctionUi;
        this.siteInfo = new SiteInfo(this.config, this.localization);
        this.siteInfo.onModesUpdated = () => {
            const modes = this.siteInfo.getModesForSelectedRegion();
            const names = modes.filter((m) => m.enabled).map((m) => m.mapName);
            this.pass.buildXpInfo(names);
            this.updateBoostBadges();
        };
        setInterval(() => {
            if (this.siteInfo.loaded) this.updateBoostBadges();
        }, 1000);
        this.gameInfo = new GameInfo(this.config);

        this.teamMenu = new TeamMenu(
            this.config,
            this.pingTest,
            this.siteInfo,
            this.localization,
            this.audioManager,
            this.onTeamMenuJoinGame.bind(this),
            this.onTeamMenuLeave.bind(this),
            this.onTeamPrivateLobbyRedirect.bind(this),
        );

        this.privateLobbyMenu = new PrivateLobbyMenu(
            this.config,
            this.pingTest,
            this.siteInfo,
            this.localization,
            this.audioManager,
            this.onTeamMenuJoinGame.bind(this),
            this.onPrivateLobbyMenuLeave.bind(this),
            this.forceQuitGame.bind(this),
            this.onPrivateLobbySpectateGame.bind(this),
        );

        const onLoadComplete = () => {
            this.config.load(() => {
                this.configLoaded = true;
                this.tryLoad();
            });
        };
        this.loadBrowserDeps(onLoadComplete);
        // Fix: initialize spectatorMenu to avoid undefined error
        this.spectatorMenu = new SpectatorMenu(
            this.config,
            this.pingTest,
            this.siteInfo,
            this.gameInfo,
            this.localization,
            this.account,
            this.joinGameAsSpectator.bind(this),
            (publicId) => {
                this.teamMenu.leave();
                this.privateLobbyMenu.connect(false, "", undefined, undefined, true, publicId);
            },
        );
    }

    async loadBrowserDeps(onLoadCompleteCb: () => void) {
        await SDK.init(this);
        onLoadCompleteCb();
    }

    tryLoad() {
        if (this.domContentLoaded && this.configLoaded && !this.initialized) {
            this.initialized = true;
            // this should be this.config.config.teamAutofill = true???
            // this.config.teamAutoFill = true;
            if (device.mobile) {
                Menu.applyMobileBrowserStyling(device.tablet);
            }
            if (SDK.isSpellSync) {
                this.localization.setLocale(window.spellSync.language);
                this.updateLogoBasedOnLanguage(window.spellSync.language);
            } else {
                const language =
                    this.config.get("language") || this.localization.detectLocale();
                this.config.set("language", language);
                this.localization.setLocale(language);
                this.updateLogoBasedOnLanguage(language);
            }
            this.localization.populateLanguageSelect();
            this.startPingTest();
            this.siteInfo.load();
            startCosmeticStats();
            this.initRegionSelection();
            this.localization.localizeIndex();

            if (this.config.get("rulesAcceptedVersion") !== GameConfig.protocolVersion) {
                this.rulesModal.show(true);
            }
            $("#btn-rules-accept").on("click", () => {
                this.config.set("rulesAcceptedVersion", GameConfig.protocolVersion);
                this.config.store();
                this.rulesModal.hide();
            });
            $("#btn-rules-leave").on("click", () => {
                window.location.href = "https://www.google.com";
            });

            this.account.init();

            this.nameInput.attr("maxLength", net.Constants.PlayerNameMaxLen);

            this.playMode0Btn.on("click", () => {
                SDK.requestMidGameAd(() => {
                    this.tryQuickStartGame(this.modeIdxOf(this.playMode0Btn, 0));
                });
            });
            this.playMode1Btn.on("click", () => {
                SDK.requestMidGameAd(() => {
                    this.tryQuickStartGame(this.modeIdxOf(this.playMode1Btn, 1));
                });
            });
            this.playMode2Btn.on("click", () => {
                SDK.requestMidGameAd(() => {
                    this.tryQuickStartGame(this.modeIdxOf(this.playMode2Btn, 2));
                });
            });
            this.playMode3Btn.on("click", () => {
                SDK.requestMidGameAd(() => {
                    this.tryQuickStartGame(this.modeIdxOf(this.playMode3Btn, 3));
                });
            });
            this.spectatorModeBtn.on("click", () => {
                this.spectatorMenu.loadSpectatorMenu();
            });
            // the main menu's battle royale / multiplayer (arena modes) view; the button
            // names the other one
            const applyView = () => {
                const arena = this.config.get("clientView") === "arena";
                $(document.body).toggleClass("client-view-arena", arena);
                $("#btn-client-view").text(arena ? "Battle Royale" : "Multiplayer");
                // the right column: multiplayer opens on the arena progress, BR on the pass
                this.showArenaProgress(arena);
                this.siteInfo.updatePageFromInfo();
                this.refreshUi();
            };
            $("#btn-client-view").on("click", (e) => {
                // (it sits in the account box, whose click opens the account menu)
                e.stopPropagation();
                this.config.set("clientView", this.config.get("clientView") === "arena" ? "br" : "arena");
                applyView();
                // in the multiplayer client: a short tour of what's new there (the
                // first time all of it; a mode switched on later: only its pages)
                if (this.config.get("clientView") === "arena") this.openArenaTutorial(true);
            });
            $("#btn-arena-tutorial").on("click", () => this.openArenaTutorial(false));
            applyView();
            $("#btn-arena-loadouts").on("click", () => {
                this.arenaMenu ??= new ArenaMenu(this.account);
                this.arenaMenu.open();
            });
            // December: the advent calendar (ui/adventCalendar.ts)
            this.adventCalendar = new AdventCalendarUi(this.account, $("#btn-advent-calendar"));

            this.serverSelect.on("change", () => {
                const group = this.serverSelect.find(":selected").val() as string;
                this.config.set("regionGroup", group);
                this.resolveRegionSelection();
            });
            // Category tabs are rebuilt dynamically by SiteInfo, so delegate the click.
            $("#category-tabs").on("click", ".btn-cat-tab", (e) => {
                const category = $(e.currentTarget).data("category") as string;
                this.config.set("playlist", category);
                this.resolveRegionSelection();
            });
            this.nameInput.on("blur", (_t) => {
                this.setConfigFromDOM();
            });
            this.muteBtns.on("click", (_t) => {
                this.config.set("muteAudio", !this.config.get("muteAudio"));
            });
            this.muteBtns.on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.masterSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.soundSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.musicSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.gameMusicSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            this.masterSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setMasterVolume(r);
                this.config.set("masterVolume", r);
            });
            this.soundSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setSoundVolume(r);
                this.config.set("soundVolume", r);
            });
            this.musicSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setMusicVolume(r);
                this.config.set("musicVolume", r);
            });
            this.gameMusicSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setGameMusicVolume(r);
                this.config.set("gameMusicVolume", r);
            });
            $(".modal-settings-item")
                .children("input")
                .each((_t, r) => {
                    const a = $(r);
                    a.prop("checked", this.config.get(a.prop("id")));
                });
            $(".modal-settings-item > input:checkbox").on("change", (t) => {
                const r = $(t.target);
                this.config.set(r.prop("id"), r.is(":checked"));
            });
            $(".btn-fullscreen-toggle").on("click", () => {
                helpers.toggleFullScreen();
            });
            this.languageSelect.on("change", (t) => {
                const r = t.target.value;
                if (r) {
                    this.config.set("language", r as ConfigType["language"]);
                    if (SDK.isSpellSync && window.spellSync) {
                        window.spellSync.changeLanguage(r);
                    }
                    this.updateLogoBasedOnLanguage(r);
                }
            });
            $("#btn-create-team").on("click", () => {
                this.tryJoinTeam(true);
            });
            $("#btn-team-mobile-link-join").on("click", () => {
                let t = $<HTMLInputElement>("#team-link-input").val()?.trim()!;
                const r = t.indexOf("#");
                if (r >= 0) {
                    t = t.slice(r + 1);
                }
                if (t.length > 0) {
                    $("#team-mobile-link").css("display", "none");
                    this.tryJoinTeam(false, t);
                } else {
                    $("#team-mobile-link-desc").css("display", "none");
                    $("#team-mobile-link-warning").css("display", "none").fadeIn(100);
                }
            });
            $("#btn-team-leave").on("click", () => {
                if (window.history) {
                    window.history.replaceState("", "", "/");
                }
                $("#news-block").css("display", "block");
                this.game?.free();
                this.teamMenu.leave();
            });
            $("#btn-create-private-lobby").on("click", () => {
                this.tryJoinPrivateLobby(true);
            });
            $("#btn-private-lobby-mobile-link-join").on("click", () => {
                let t = $<HTMLInputElement>("#private-lobby-link-input").val()?.trim()!;
                const r = t.indexOf("#");
                if (r >= 0) {
                    t = t.slice(r + 1);
                }
                if (t.length > 0) {
                    $("#private-lobby-mobile-link").css("display", "none");
                    this.tryJoinPrivateLobby(false, t);
                } else {
                    $("#private-lobby-mobile-link-desc").css("display", "none");
                    $("#private-lobby-mobile-link-warning")
                        .css("display", "none")
                        .fadeIn(100);
                }
            });
            $("#btn-private-lobby-leave").on("click", () => {
                if (window.history) {
                    window.history.replaceState("", "", "/");
                }
                $("#news-block").css("display", "block");
                this.game?.free();
                this.privateLobbyMenu.leave();
            });
            // the right column: the battle pass <-> the arena progress (the news aren't
            // reachable from here anymore)
            $(".right-column-toggle").on("click", () => this.showArenaProgress(!this.arenaProgressShown));
            this.setDOMFromConfig();
            this.setAppActive(true);
            const domCanvas = document.querySelector<HTMLCanvasElement>("#cvs")!;

            const rendererRes = window.devicePixelRatio > 1 ? 2 : 1;

            if (device.os == "ios") {
                PIXI.settings.PRECISION_FRAGMENT = PIXI.PRECISION.HIGH;
            }

            const createPixiApplication = (forceCanvas: boolean) => {
                return new PIXI.Application({
                    width: window.innerWidth,
                    height: window.innerHeight,
                    view: domCanvas,
                    antialias: false,
                    resolution: rendererRes,
                    hello: true,
                    forceCanvas,
                });
            };
            let pixi = null;
            try {
                pixi = createPixiApplication(false);
            } catch (_e) {
                pixi = createPixiApplication(true);
            }
            this.pixi = pixi;
            this.pixi.renderer.events.destroy();
            this.pixi.ticker.add(this.update, this);
            this.setRenderLoopMode(this.config.get("uncapFps") ?? false);
            this.pixi.renderer.background.color = 7378501;
            this.resourceManager = new ResourceManager(
                this.pixi.renderer,
                this.audioManager,
                this.config,
            );
            // the game's atlases (~11 MB) and sounds (~375 files) aren't needed by the
            // menu - fetching them right away competed with the site info / account
            // requests on a first visit. They start shortly after, or right away when
            // the loadout preview needs them; a game loads its own map's on join.
            setTimeout(() => this.loadMenuAssets(), MENU_ASSETS_DELAY_MS);
            this.input = new InputHandler(document.getElementById("game-touch-area")!);
            this.inputBinds = new InputBinds(this.input, this.config);
            this.inputBindUi = new InputBindUi(
                this.input,
                this.inputBinds,
                this.localization,
            );
            const onJoin = () => {
                this.loadMenuAssets();
                this.loadoutDisplay!.free();
                this.game!.init();
                this.onResize();
                this.findGameAttempts = 0;
                this.ambience.onGameStart();
            };
            const onQuit = (errMsg?: string) => {
                // Replay viewer: leaving tears down the replay and closes the tab (it
                // was opened by the dashboard via window.open) instead of dropping the
                // user into a joinable menu.
                if (this.replaySession) {
                    this.game!.free();
                    window.close();
                    return;
                }
                if (this.game!.m_updatePass) {
                    this.pass.scheduleUpdatePass(this.game!.m_updatePassDelay);
                }
                const wonGame = this.game!.m_wonGame;
                this.game!.free();
                this.errorMessage = this.localization.translate(errMsg || "");
                this.teamMenu.onGameComplete();
                this.privateLobbyMenu.onGameComplete(wonGame);
                this.ambience.onGameComplete(this.audioManager);
                this.ambience.setMap(this.siteInfo?.info?.clientTheme || "main", this.audioManager);
                this.setAppActive(true);
                this.setPlayLockout(false);
                if (errMsg == "index-invalid-protocol") {
                    this.showInvalidProtocolModal();
                }
                if (errMsg == "rate_limited") {
                    this.onJoinGameError(errMsg);
                }
                if (errMsg == "kicked_by_admin") {
                    this.onJoinGameError(errMsg);
                }
                if (errMsg == "kicked_afk") {
                    this.onJoinGameError(errMsg);
                }
                if (errMsg == "player_not_verified") {
                    this.onJoinGameError(errMsg);
                }
                if (errMsg) {
                    this.showErrorModal(errMsg);
                    console.error("Quitting", errMsg);
                }
                SDK.gamePlayStop();
            };
            this.game = new Game(
                this.pixi,
                this.audioManager,
                this.localization,
                this.config,
                this.hudLayoutManager,
                this.input,
                this.inputBinds,
                this.inputBindUi,
                this.ambience,
                this.resourceManager,
                onJoin,
                onQuit,
            );
            this.loadoutDisplay = new LoadoutDisplay(
                this.pixi,
                this.audioManager,
                this.config,
                this.inputBinds,
                this.account,
            );
            this.loadoutMenu.loadoutDisplay = this.loadoutDisplay;
            this.onResize();
            this.tryJoinTeam(false);
            Menu.setupModals(this.inputBinds, this.inputBindUi, this.hudLayoutManager);
            this.onConfigModified();
            this.config.addModifiedListener(this.onConfigModified.bind(this));
            loadStaticDomImages();

            // Auto-spectate a specific game if triggered from the moderation dashboard
            const spectateParam = new URLSearchParams(window.location.search).get(
                "spectate",
            );
            if (spectateParam) {
                history.replaceState(null, "", window.location.pathname);
                this.joinGameAsSpectator(JSON.parse(spectateParam));
            }

            // Play back a recorded replay if opened from the moderation dashboard.
            const replayParams = new URLSearchParams(window.location.search);
            const replayParam = replayParams.get("replay");
            if (replayParam) {
                const pov = Number(replayParams.get("pov"));
                history.replaceState(null, "", window.location.pathname);
                this.startReplay(replayParam, Number.isFinite(pov) ? pov : undefined);
            }

            // Open a seller's market storefront, e.g. from the stats-page loadout viewer.
            const storefrontParam = new URLSearchParams(window.location.search).get(
                "storefront",
            );
            if (storefrontParam) {
                history.replaceState(null, "", window.location.pathname);
                this.shopUi.openAt("market", "browse");
                this.marketUi.openStorefront(storefrontParam);
            }

            // A clan invite link (?clan=CODE): show it on the Social panel's Clans tab once
            // logged in (a logged-out visitor sees the "log in" prompt there first).
            const clanParam = new URLSearchParams(window.location.search).get("clan");
            if (clanParam) {
                history.replaceState(null, "", window.location.pathname);
                const openClan = () => this.socialUi.openClanLink(clanParam);
                if (this.account.loggedIn) {
                    openClan();
                } else {
                    const onLogin = () => {
                        this.account.removeEventListener("login", onLogin);
                        openClan();
                    };
                    this.account.addEventListener("login", onLogin);
                    if (!this.account.loggingIn) openClan();
                }
            }

            SDK.gameLoadComplete();
        }
    }

    onUnload() {
        this.teamMenu.leave();
        this.privateLobbyMenu.leave();
    }

    onResize() {
        device.onResize();
        Menu.onResize();
        this.loadoutMenu.onResize();
        this.pixi?.renderer.resize(device.screenWidth, device.screenHeight);
        if (this.game?.initialized) {
            this.game.resize();
        }
        if (this.loadoutDisplay?.initialized) {
            this.loadoutDisplay.resize();
        }
        this.refreshUi();
    }

    updateBoostBadges() {
        const loggedIn = this.account.loggedIn;
        const passType = GameConfig.serverSettings.currentPass;
        const events = (GameConfig.serverSettings.xpBoostEvents as any)?.[passType];
        const now = Date.now();
        // map name -> boost; first matching event wins, same as the server
        const activeBoosts: Record<string, number> = {};
        if (events) {
            for (const ev of Object.values(events) as any[]) {
                if (
                    now >= new Date(ev.start).getTime() &&
                    now <= new Date(ev.end).getTime()
                ) {
                    for (const m of ev.maps) activeBoosts[m] ??= ev.boost;
                }
            }
        }
        $(".xp-boost-badge").remove();
        if (!loggedIn || Object.keys(activeBoosts).length === 0) return;

        const modes = this.siteInfo.getModesForSelectedRegion();
        for (let i = 0; i < 4; i++) {
            const mode = modes[i];
            if (!mode?.enabled || !(mode.mapName in activeBoosts)) continue;
            const activeBoost = activeBoosts[mode.mapName];
            const btnEl = document.getElementById(`btn-start-mode-${i}`);
            if (!btnEl || !$(btnEl).is(":visible")) continue;
            const r = btnEl.getBoundingClientRect();
            $("body").append(
                `<span class="xp-boost-badge" style="top:${r.top - 3}px;left:${r.right - 20}px;transform:translateX(-100%)">&#128293; ${activeBoost}&#xD7;</span>`,
            );
        }
    }

    startPingTest() {
        const regions = this.config.get("regionSelected")
            ? [this.config.get("region")!]
            : this.pingTest.getRegionList();
        this.pingTest.start(regions);
    }

    /**
     * Resolves the current `regionGroup` + `playlist` selection into the concrete
     * `config.region` key (the value the whole find_game / ping pipeline runs on),
     * fixing up the playlist if it isn't available in the selected group.
     */
    resolveRegionSelection() {
        const group = this.config.get("regionGroup")!;
        const cats = this.siteInfo.getCategoriesForView(group);
        let playlist = this.config.get("playlist")!;
        if (!cats.some((c) => c.category === playlist)) {
            playlist = cats[0]?.category ?? "default";
            this.config.set("playlist", playlist);
        }
        this.config.set("region", this.siteInfo.resolveRegion(group, playlist));
    }

    /** Picks a valid group/playlist from persisted config on startup, then resolves it. */
    initRegionSelection() {
        const groups = this.siteInfo.getGroups();
        if (!groups.length) return;

        let group = this.config.get("regionGroup")!;
        if (!groups.some((g) => g.group === group)) {
            // Derive from the persisted region key, else fall back to the first group.
            group = this.siteInfo.regionMeta(this.config.get("region")!).group;
            if (!groups.some((g) => g.group === group)) group = groups[0].group;
            this.config.set("regionGroup", group);
        }

        const cats = this.siteInfo.getCategoriesForGroup(group);
        if (!cats.some((c) => c.category === this.config.get("playlist"))) {
            this.config.set("playlist", cats[0]?.category ?? "default");
        }

        // Only lock in a concrete region for returning users. First-time users keep
        // regionSelected=false so the existing ping-based "best region" auto-select runs;
        // we just render the menu with a sensible default in the meantime.
        if (this.config.get("regionSelected")) {
            this.resolveRegionSelection();
        } else {
            this.siteInfo.renderRegionSelection();
        }
    }

    setAppActive(active: boolean) {
        this.active = active;
        this.quickPlayPendingModeIdx = -1;
        this.refreshUi();

        // Certain systems, like the account, can throw errors
        // while the user is already in a game.
        // Seeing these errors when returning to the menu would be
        // confusing, so we'll hide the modal instead.
        if (active) {
            this.errorModal.hide();
        }
    }

    setPlayLockout(lock: boolean) {
        const delay = lock ? 0 : 1000;
        this.playButtons
            .stop()
            .delay(delay)
            .animate(
                {
                    opacity: lock ? 0.5 : 1,
                },
                250,
            );
        this.playLoading
            .stop()
            .delay(delay)
            .animate(
                {
                    opacity: lock ? 1 : 0,
                },
                {
                    duration: 250,
                    start: () => {
                        this.playLoading.css({
                            "pointer-events": lock ? "initial" : "none",
                        });
                        if (lock) this.playLoadingSpinners.css("animation-play-state", "running");
                    },
                    // stop spinning once faded out: an invisible running animation
                    // still makes the browser render every frame
                    complete: () => {
                        if (!lock) this.playLoadingSpinners.css("animation-play-state", "paused");
                    },
                },
            );
    }

    onTeamMenuJoinGame(data: FindGameMatchData) {
        this.waitOnAccount(() => {
            this.joinGame(data);
        });
    }

    onPrivateLobbySpectateGame(data: FindGameMatchData) {
        // gameId from the private lobby is a UUID string; MatchData expects number,
        // but the /spectate endpoint accepts both as a URL param.
        this.joinGameAsSpectator(data as unknown as MatchData);
    }

    onTeamMenuLeave(errTxt = "") {
        if (errTxt && errTxt != "" && window.history) {
            window.history.replaceState("", "", "/");
        }
        this.showErrorModal(errTxt);

        this.errorMessage = errTxt;
        this.setDOMFromConfig();
        this.refreshUi();
    }

    onPrivateLobbyMenuLeave(errTxt = "") {
        if (errTxt && errTxt != "" && window.history) {
            window.history.replaceState("", "", "/");
        }
        this.showErrorModal(errTxt);

        this.errorMessage = errTxt;
        this.setDOMFromConfig();
        this.refreshUi();
    }

    /**
     * The lobby leader pulled the whole lobby out of an active match early.
     * Handles all game states: actively playing (closes WS → onQuit), on the
     * stats/death screen, still connecting, and not in a game at all.
     */
    forceQuitGame() {
        if (!this.game) {
            // still report back - the lobby may be holding the next match's join for us
            this.privateLobbyMenu.onGameComplete();
            this.setAppActive(true);
            this.setPlayLockout(false);
            return;
        }
        if (this.game.connected && !this.game.m_gameOver) {
            // Mid-game: set the disconnect reason and close the WS.
            // `game.m_ws.onclose` → `onQuit` → `privateLobbyMenu.onGameComplete`
            // + `setAppActive(true)` — let that path handle cleanup.
            this.game.m_disconnectMsg = "index-private-lobby-game-ended";
            this.game.m_ws?.close();
            return;
        }
        // Stats/death screen, still connecting, or game over:
        // call onQuit directly — it frees the game and returns to the lobby.
        this.game.onQuit();
    }

    /**
     * The team leader requested that the whole group join a private lobby together.
     * Each member independently leaves the team and connects to the lobby with the
     * shared `importGroupId` so the lobby places the group into a single team slot.
     */
    onTeamPrivateLobbyRedirect(lobbyCode: string, importGroupId: string) {
        this.teamMenu.leave();
        this.setConfigFromDOM();
        this.privateLobbyMenu.connect(false, lobbyCode, importGroupId);
        this.refreshUi();
    }

    // Config
    setConfigFromDOM() {
        const playerName = helpers.sanitizeNameInput(this.nameInput.val() as string);
        this.config.set("playerName", playerName);
        const group = this.serverSelect.find(":selected").val() as string;
        if (group) {
            this.config.set("regionGroup", group);
            this.resolveRegionSelection();
        }
    }

    setDOMFromConfig() {
        if (SDK.isAnySDK && !this.config.get("playerName")) {
            SDK.getPlayerName().then((username) => {
                if (!username) return;
                this.config.set("playerName", username);
                this.nameInput.val(username);
            });
        }

        this.nameInput.val(this.config.get("playerName")!);
        this.serverSelect.find("option").each((_i, ele) => {
            const spellSyncLang = SDK.isSpellSync && window.spellSync.language;
            // The main dropdown holds geographic groups; match against regionGroup.
            const configGroup = this.config.get("regionGroup");
            ele.selected = spellSyncLang
                ? ele.value === spellSyncLang
                : ele.value === configGroup;
        });
        this.siteInfo.renderRegionSelection();
        this.languageSelect.val(this.localization.getLocale());
    }

    onConfigModified(key?: string) {
        const muteAudio = this.config.get("muteAudio")!;
        if (muteAudio != this.audioManager.mute) {
            this.muteBtns.removeClass(muteAudio ? "audio-on-icon" : "audio-off-icon");
            this.muteBtns.addClass(muteAudio ? "audio-off-icon" : "audio-on-icon");
            this.audioManager.setMute(muteAudio);
        }

        const masterVolume = this.config.get("masterVolume")!;
        this.masterSliders.val(masterVolume * 100);
        this.audioManager.setMasterVolume(masterVolume);

        const soundVolume = this.config.get("soundVolume")!;
        this.soundSliders.val(soundVolume * 100);
        this.audioManager.setSoundVolume(soundVolume);

        const musicVolume = this.config.get("musicVolume")!;
        this.musicSliders.val(musicVolume * 100);
        this.audioManager.setMusicVolume(musicVolume);

        const gameMusicVolume = this.config.get("gameMusicVolume")!;
        this.gameMusicSliders.val(gameMusicVolume * 100);
        this.audioManager.setGameMusicVolume(gameMusicVolume);

        if (key == "language") {
            const language = this.config.get("language")!;
            this.localization.setLocale(language);
            this.updateLogoBasedOnLanguage(language);
        }

        if (key == "region") {
            this.config.set("regionSelected", true);
            // Keep the geo dropdown + category tabs in sync when the region is changed
            // from outside the main menu (ping auto-select, team menu, ?region= param).
            // These only touch regionGroup/playlist, so they don't re-trigger a region set.
            const meta = this.siteInfo.regionMeta(this.config.get("region")!);
            if (this.siteInfo.getGroups().some((g) => g.group === meta.group)) {
                this.config.set("regionGroup", meta.group);
                if (meta.category !== "default")
                    this.config.set("playlist", meta.category);
            }
            this.startPingTest();
            this.siteInfo.updatePageFromInfo();
        }

        if (key == "highResTex") {
            location.reload();
        }

        if (key == "clientTheme") {
            if (!this.game?.initialized) {
                this.ambience.setMap(this.config.get("clientTheme") || "main", this.audioManager);
            }
        }

        if (key === "debugHUD") {
            this.game?.debugHUD?.onConfigModified();
        }

        if (key === "uncapFps") {
            this.setRenderLoopMode(this.config.get("uncapFps") ?? false);
        }
    }

    refreshUi() {
        this.startMenuWrapper.css("display", this.active ? "flex" : "none");
        this.gameAreaWrapper.css({
            display: this.active ? "none" : "block",
            opacity: this.active ? 0 : 1,
        });
        if (this.active) {
            $("body").removeClass("user-select-none");
            document.removeEventListener("contextmenu", this.contextListener);
        } else {
            $("body").addClass("user-select-none");
            $("#start-main").stop(true);
            document.addEventListener("contextmenu", this.contextListener);
        }

        // Hide the left section if on mobile, oriented portrait, and viewing create team
        $("#ad-block-left").css(
            "display",
            !device.isLandscape && (this.teamMenu.active || this.privateLobbyMenu.active)
                ? "none"
                : "block",
        );

        // Warning
        const hasError = this.active && this.errorMessage != "";
        this.serverWarning.css({
            display: "block",
            opacity: hasError ? 1 : 0,
        });
        this.serverWarning.html(this.errorMessage);

        const updateButton = (ele: JQuery<HTMLElement>, gameModeIdx: number) => {
            // a mode button the region doesn't use (yet) has no l10n key
            const l10n = ele.data("l10n");
            if (this.quickPlayPendingModeIdx !== gameModeIdx && !l10n) return;
            ele.html(
                this.quickPlayPendingModeIdx === gameModeIdx
                    ? '<div class="ui-spinner"></div>'
                    : this.localization.translate(l10n),
            );
        };

        updateButton(this.playMode0Btn, this.modeIdxOf(this.playMode0Btn, 0));
        updateButton(this.playMode1Btn, this.modeIdxOf(this.playMode1Btn, 1));
        updateButton(this.playMode2Btn, this.modeIdxOf(this.playMode2Btn, 2));
        updateButton(this.playMode3Btn, this.modeIdxOf(this.playMode3Btn, 3));
    }

    private menuAssetsRequested = false;

    /** The default map's atlases + sounds (incl. the shared atlas the game HUD is built
     *  from at Game.init). Once only, and never once a game is running - that game
     *  loaded its own map's, and loading "main" over them would unload the running
     *  map's atlases. Called before a game/replay starts too, in case the delayed
     *  load hasn't happened yet. */
    loadMenuAssets() {
        if (this.menuAssetsRequested || !this.resourceManager) return;
        this.menuAssetsRequested = true;
        if (this.game?.initialized) return;
        this.resourceManager.loadMapAssets("main");
    }

    waitOnAccount(cb: () => void) {
        if (this.account.joinRequestsInFlight == 0) {
            cb();
        } else {
            // Wait some maximum amount of time for pending account requests
            const timeout = setTimeout(() => {
                runOnce();
                errorLogManager.storeGeneric("account", "wait_timeout");
            }, 2500);
            const runOnce = () => {
                cb();
                clearTimeout(timeout);
                this.account.removeEventListener("joinRequestsComplete", runOnce);
            };
            this.account.addEventListener("joinRequestsComplete", runOnce);
        }
    }

    tryJoinTeam(create: boolean, url?: string) {
        if (this.replaySession) return; // replay viewer: no team/game joining
        if (this.active && this.quickPlayPendingModeIdx === -1) {
            // Join team if the url contains a team address
            let roomUrl = url || window.location.hash.slice(1);

            const sdkRoom = SDK.getRoomInviteParam();
            if (sdkRoom) {
                roomUrl = sdkRoom;
                create = false;
            }

            // Team and lobby codes/links can end up here (e.g. from the URL
            // hash on page load, or pasted into the team join field) — lobby
            // codes (optionally with a "-<teamId>" suffix) have a shape that
            // team codes can't match, so reroute those to the lobby menu
            // instead of trying (and failing) to join a team with them.
            if (!create && PRIVATE_LOBBY_CODE_REGEX.test(roomUrl)) {
                this.tryJoinPrivateLobby(false, roomUrl);
                return;
            }

            if (create || roomUrl != "") {
                // The main menu and squad menus have separate
                // DOM elements for input, such as player name and
                // selected region. We will stash the menu values
                // into the config so the team menu can read them.
                this.setConfigFromDOM();
                this.teamMenu.connect(create, roomUrl);
                this.refreshUi();
            }
        }
    }

    tryJoinPrivateLobby(create: boolean, url?: string) {
        if (this.active && this.quickPlayPendingModeIdx === -1) {
            // Unlike teams, lobby links don't read the URL hash themselves —
            // tryJoinTeam() inspects it first and forwards lobby-shaped codes
            // here (see PRIVATE_LOBBY_CODE_REGEX), so `url` is always provided
            // when joining via a hash/pasted code.
            const raw = url || "";

            // Team-specific invite codes/links carry the team slot as a
            // "-<teamId>" suffix (e.g. "ABC123-2"), or "-s" for spectator links.
            const match = !create ? raw.match(PRIVATE_LOBBY_CODE_REGEX) : null;
            const roomUrl = match ? match[1] : raw;
            const suffix = match?.[2];
            const isStealth = suffix === "g";
            const isSpectator = suffix === "s" || isStealth;
            const teamId =
                !isSpectator && suffix !== undefined ? Number(suffix) : undefined;

            if (create || roomUrl != "") {
                // Only creating a lobby requires an account; joining one (e.g. via link) doesn't
                if (create && !this.account.loggedIn && import.meta.env.PROD) {
                    this.errorMessage = this.localization.translate(
                        "index-private-lobby-login-required",
                    );
                    this.refreshUi();
                    return;
                }

                this.setConfigFromDOM();
                this.privateLobbyMenu.connect(
                    create,
                    roomUrl,
                    undefined,
                    teamId,
                    isSpectator,
                    undefined,
                    isStealth,
                );
                this.refreshUi();
            }
        }
    }

    /** The right column shows the arena progress (else the battle pass). */
    arenaProgressShown = false;
    arenaProgress?: ArenaProgressPanel;

    showArenaProgress(show: boolean) {
        this.arenaProgressShown = show;
        $("#news-wrapper").css("display", "none");
        $("#pass-wrapper").css("display", show ? "none" : "block");
        $("#arena-progress-wrapper").css("display", show ? "block" : "none");
        if (show) {
            if (!this.arenaProgress) {
                this.arenaProgress = new ArenaProgressPanel(this.account, $("#arena-progress-block"), () => {
                    this.arenaMenu ??= new ArenaMenu(this.account);
                    this.arenaMenu.open();
                });
                // on page load the login is still on its way - load again once it's done
                // (and after a later login)
                this.account.addEventListener("login", () => {
                    if (this.arenaProgressShown) this.arenaProgress?.load();
                });
            }
            this.arenaProgress.load();
        }
    }

    /** A play button's mode (its index in the region's modes - the view picks which show). */
    modeIdxOf(btn: JQuery<HTMLElement>, fallback: number): number {
        const idx = btn.data("modeIdx");
        return typeof idx === "number" ? idx : fallback;
    }

    tryQuickStartGame(gameModeIdx: number) {
        if (this.replaySession) return; // replay viewer: no game joining
        if (this.config.get("rulesAcceptedVersion") !== GameConfig.protocolVersion) {
            this.rulesModal.show(true);
            return;
        }
        if (this.quickPlayPendingModeIdx === -1) {
            // Update UI to display a spinner on the play button
            this.errorMessage = "";
            this.quickPlayPendingModeIdx = gameModeIdx;
            this.setConfigFromDOM();
            this.refreshUi();

            // Wait some amount of time if we've recently attempted to
            // find a game to prevent spamming the server
            let delay = 0;
            if (this.findGameAttempts > 0 && Date.now() - this.findGameTime < 30000) {
                delay = Math.min(this.findGameAttempts * 2.5 * 1000, 7500);
            } else {
                this.findGameAttempts = 0;
            }
            this.findGameTime = Date.now();
            this.findGameAttempts++;

            const version = GameConfig.protocolVersion;
            let region = this.config.get("region")!;
            const paramRegion = helpers.getParameterByName("region");
            if (paramRegion !== undefined && paramRegion.length > 0) {
                region = paramRegion;
            }
            let zones = this.pingTest.getZones(region);
            const paramZone = helpers.getParameterByName("zone");
            if (paramZone !== undefined && paramZone.length > 0) {
                zones = [paramZone];
            }

            const matchArgs: FindGameBody = {
                version,
                region,
                zones,
                playerCount: 1,
                autoFill: true,
                gameModeIdx,
            };

            const tryQuickStartGameImpl = () => {
                this.waitOnAccount(() => {
                    this.findGame(matchArgs, (err, matchData, ban) => {
                        if (err) {
                            this.onJoinGameError(err);
                            return;
                        }
                        if (ban) {
                            this.showIpBanModal(ban);
                            return;
                        }
                        this.joinGame(matchData!);
                    });
                });
            };

            if (delay == 0) {
                // We can improve findGame responsiveness by ~30 ms by skipping
                // the 0ms setTimeout
                tryQuickStartGameImpl();
            } else {
                setTimeout(() => {
                    tryQuickStartGameImpl();
                }, delay);
            }
        }
    }

    findGame(
        matchArgs: FindGameBody,
        cb: (
            err?: FindGameError | null,
            matchData?: FindGameMatchData,
            ban?: FindGameResponse & { banned: true },
        ) => void,
    ) {
        const findGameImpl = (iter: number, maxAttempts: number, token: string) => {
            if (iter >= maxAttempts) {
                cb("full");
                return;
            }
            const retry = () => {
                setTimeout(() => {
                    helpers.verifyTurnstile(
                        this.siteInfo.info.captchaEnabled && !this.account.loggedIn,
                        (token) => {
                            findGameImpl(iter + 1, maxAttempts, token);
                        },
                    );
                }, 500);
            };
            matchArgs.turnstileToken = token;

            $.ajax({
                type: "POST",
                url: api.resolveUrl("/api/find_game"),
                data: JSON.stringify(matchArgs),
                contentType: "application/json; charset=utf-8",
                timeout: 10 * 1000,
                xhrFields: {
                    withCredentials: proxy.anyLoginSupported(),
                },
                success: (data: FindGameResponse) => {
                    if (data.error === "invalid_captcha") {
                        // captch may have failed because the enabled state has changed since site info was loaded
                        // so force it to true
                        this.siteInfo.info.captchaEnabled = true;
                        retry();
                        return;
                    }

                    if (data.error && data.error != "full") {
                        cb(data.error);
                        return;
                    }

                    if (data.banned) {
                        cb(null, undefined, data as FindGameResponse & { banned: true });
                        return;
                    }

                    const matchData = data.res ? data.res[0] : null;
                    if (matchData?.hosts && matchData.addrs) {
                        cb(null, matchData);
                    } else {
                        retry();
                    }
                },
                error: function (_e) {
                    retry();
                },
            });
        };
        helpers.verifyTurnstile(
            this.siteInfo.info.captchaEnabled && !this.account.loggedIn,
            (token) => {
                findGameImpl(0, 2, token);
            },
        );
    }

    joinGame(matchData: FindGameMatchData) {
        if (this.replaySession) return; // replay viewer: no game joining
        if (!this.game) {
            setTimeout(() => {
                this.joinGame(matchData);
            }, 250);
            return;
        }
        this.game.m_gameId = matchData.gameId;
        // Snapshot the equipped instance ids so this game's cosmetic stats land on the
        // exact owned copies the player selected (start-of-game snapshot).
        this.account.reportEquippedInstances();
        const hosts = matchData.hosts || [];
        const urls: string[] = [];
        for (let i = 0; i < hosts.length; i++) {
            urls.push(
                `ws${matchData.useHttps ? "s" : ""}://${hosts[i]}/play?gameId=${
                    matchData.gameId
                }`,
            );
        }
        const joinGameImpl = (urls: string[], matchData: FindGameMatchData) => {
            const url = urls.shift();
            if (!url) {
                this.onJoinGameError("join_game_failed");
                return;
            }
            const onFailure = function () {
                joinGameImpl(urls, matchData);
            };
            this.game!.tryJoinGame(
                url,
                matchData.data,
                this.account.questPriv,
                onFailure,
            );
        };
        joinGameImpl(urls, matchData);
    }

    /** Enters replay mode for a game-scoped token minted by the moderation dashboard. */
    startReplay(token: string, initialPov?: number) {
        this.replaySession = true; // lock the client to replay viewing only
        if (!this.game) {
            setTimeout(() => {
                this.startReplay(token, initialPov);
            }, 250);
            return;
        }
        this.game.m_replayMode = true;
        this.loadMenuAssets();
        const player = new ReplayPlayer(this.game, token, initialPov);
        // replays build the game HUD from the atlases too (see ResourceManager.ready)
        this.resourceManager!.ready.then(() => player.load()).catch((err) => {
            console.error("Failed to start replay:", err);
            alert("Failed to load replay: " + (err?.message ?? err));
        });
    }

    /** Spectates a specific live game (a friend's), resolving its host via the API server.
     *  Uses find_game_by_id (not find_spectator_game) because only that mints a spectator
     *  join token — without one the game closes the socket ("host closed"). */
    spectateFriendGame(region: string, gameId: string) {
        $.ajax({
            type: "POST",
            url: api.resolveUrl("/api/find_game_by_id"),
            data: JSON.stringify({ region, gameId }),
            contentType: "application/json; charset=utf-8",
            timeout: 10 * 1000,
            success: (data: { err?: string; res?: MatchData[] }) => {
                const matchData = data?.res?.[0];
                if (matchData?.hosts?.length) {
                    this.joinGameAsSpectator(matchData);
                } else {
                    console.error(
                        "spectateFriendGame: no spectatable game returned",
                        { region, gameId },
                        data,
                    );
                    this.onJoinGameError("join_game_failed");
                }
            },
            error: (xhr) => {
                console.error(
                    "spectateFriendGame: request failed",
                    xhr?.status,
                    xhr?.responseText,
                );
                this.onJoinGameError("join_game_failed");
            },
        });
    }

    joinGameAsSpectator(matchData: MatchData) {
        if (this.replaySession) return; // replay viewer: no spectator joining
        if (!this.game) {
            setTimeout(() => {
                this.joinGameAsSpectator(matchData);
            }, 250);
            return;
        }
        this.game.m_gameId = matchData.gameId;
        const hosts = matchData.hosts || [];
        const urls: string[] = [];
        const appsid = localStorage.getItem("appsid"); // Retrieve the appsid from local storage
        console.log(`Appsid retrieved from localStorage: ${appsid}`); // Log the appsid to check its value
        for (let i = 0; i < hosts.length; i++) {
            let url = `ws${matchData.useHttps ? "s" : ""}://${hosts[i]}/spectate?gameId=${matchData.gameId}`;
            if (appsid !== null) {
                url += `&appsid=${appsid}`; // Include the appsid in the URL if it is not null
            }
            urls.push(url);
        }
        console.log(`WebSocket URLs: ${urls}`); // Log the constructed URLs
        const joinGameImpl = (urls: string[], matchData: MatchData) => {
            const url = urls.shift();
            if (!url) {
                this.onJoinGameError("join_game_failed");
                return;
            }
            const onFailure = function () {
                joinGameImpl(urls, matchData);
            };
            this.game!.tryJoinGameAsSpectator(
                url,
                matchData.data,
                this.account.questPriv,
                onFailure,
            );
        };
        joinGameImpl(urls, matchData);
    }

    onJoinGameError(err: FindGameError) {
        const errMap: Partial<Record<FindGameError, string>> = {
            full: this.localization.translate("index-failed-finding-game"),
            invalid_protocol: this.localization.translate("index-invalid-protocol"),
            invalid_captcha: this.localization.translate("index-invalid-captcha"),
            join_game_failed: this.localization.translate("index-failed-joining-game"),
            rate_limited: this.localization.translate("index-rate-limited"),
            kicked_by_admin: this.localization.translate("index-kicked-by-admin"),
            kicked_afk: this.localization.translate("index-kicked-afk"),
            player_not_verified: this.localization.translate("index-player-not-verified"),
        };
        if (err == "invalid_protocol") {
            this.showInvalidProtocolModal();
        }
        if (err == "player_not_verified") {
            this.showNotVerifiedModal();
        }

        // Forcefully set captcha to enabled if we fail the captcha
        // This can happen if it was disabled when the page loaded which would meant it was sending an empty token
        // And we only fetch the state when the page loads...
        if (err === "invalid_captcha") {
            this.siteInfo.info.captchaEnabled = true;
        }
        this.showErrorModal(err);

        this.errorMessage = errMap[err] || errMap.full!;
        this.quickPlayPendingModeIdx = -1;
        this.teamMenu.leave("join_game_failed");
        this.privateLobbyMenu.leave("join_game_failed");
        this.refreshUi();
    }

    showInvalidProtocolModal() {
        this.refreshModal.show(true);
    }

    showNotVerifiedModal() {
        this.notVerifiedModal.show(true);
    }

    showIpBanModal(ban: FindGameResponse & { banned: true }) {
        $("#modal-ip-banned-reason").text(`Reason: ${ban.reason}`);

        let expiration = "Duration: indefinite";
        if (!ban.permanent) {
            const timeLeft = new Date(ban.expiresIn).getTime() - Date.now();
            const remaining = util.msToShortDuration(timeLeft);
            expiration = `Expires in: ${remaining || "less than a minute"}`;
        }

        $("#modal-ip-banned-expiration").text(expiration);

        this.ipBanModal.show(true);

        this.quickPlayPendingModeIdx = -1;
        this.teamMenu.leave("banned");
        this.privateLobbyMenu.leave("banned");
        this.refreshUi();
    }

    showErrorModal(err: string) {
        const typeText: Record<string, string> = {
            // TODO: translate those?
            behind_proxy: this.localization.translate("index-behind-proxy"),
            ip_banned: this.localization.translate("index-ip-banned"),
        };

        const text = typeText[err];

        if (text) {
            this.errorModal.selector.find(".modal-body-text").html(text);
            this.errorModal.show();
        }
    }

    /**
     * Swaps the render loop between PIXI's default `requestAnimationFrame` ticker
     * (vsync-tied - the browser calls it at most once per display refresh) and a
     * manual, non-vsync loop driven by recursive `setTimeout(fn, 0)`, to let the
     * "uncap FPS" setting genuinely exceed the monitor's refresh rate rather than just
     * adding a counter that reads a capped number. Tradeoffs, by design, not bugs:
     * screen tearing (no vsync = frames can be presented mid-scanout), higher CPU/GPU
     * load (rendering far more frames than the display can show), and the underlying
     * game simulation doesn't actually run any faster - only the client-side render
     * cadence does (network tick rate / server state updates are unaffected, and the
     * dt clamp above already exists purely for simulation stability, so it doesn't
     * need to change for either mode).
     */
    setRenderLoopMode(uncapped: boolean) {
        if (uncapped === this.uncappedRenderLoopActive || !this.pixi) return;
        this.uncappedRenderLoopActive = uncapped;

        if (uncapped) {
            this.pixi.ticker.stop();
            const loop = () => {
                if (!this.uncappedRenderLoopActive || !this.pixi) return;
                this.pixi.ticker.update(performance.now());
                setTimeout(loop, 0);
            };
            // Deferred even for the first iteration (not just subsequent ones) - this
            // is called from tryLoad() before it's done assigning fields (resourceManager
            // in particular, right after this call), and a synchronous first tick here
            // would fire Application.update() early and crash on those still being null.
            // PIXI's own ticker never has this problem since it schedules its first
            // tick via requestAnimationFrame, not synchronously.
            setTimeout(loop, 0);
        } else {
            this.pixi.ticker.start();
        }
    }

    update() {
        const dt = math.clamp(this.pixi!.ticker.elapsedMS / 1000, 0.001, 1 / 8);
        this.pingTest.update(dt);
        if (!this.checkedPingTest && this.pingTest.isComplete()) {
            if (!this.config.get("regionSelected")) {
                const region = this.pingTest.getRegion();

                if (region) {
                    // Pick the best-ping geographic group but keep the player's playlist,
                    // so auto-select lands on e.g. "eu" + normal rather than "eu-scrims".
                    this.config.set(
                        "regionGroup",
                        this.siteInfo.regionMeta(region).group,
                    );
                    this.resolveRegionSelection();
                    this.setDOMFromConfig();
                }
            }
            this.checkedPingTest = true;
        }
        this.resourceManager!.update(dt);
        this.audioManager.update(dt);
        this.ambience.update(dt, this.audioManager, !this.active);

        // Game update
        if (this.game?.initialized && this.game.m_playing) {
            if (this.active) {
                this.setAppActive(false);
                this.setPlayLockout(true);
            }
            this.game.update(dt);
        }

        // LoadoutDisplay update
        if (this.active && this.loadoutDisplay && this.game && !this.game.initialized) {
            if (this.loadoutMenu.active) {
                this.loadMenuAssets();
                // its sprites come from the atlases - wait for their frame data
                if (!this.loadoutDisplay.initialized && this.resourceManager?.atlasDefsReady) {
                    this.loadoutDisplay.init();
                }
                if (this.loadoutDisplay.initialized) {
                    this.loadoutDisplay.show();
                    // no idle animation (and its punch sounds) behind the crate opening
                    this.loadoutDisplay.update(
                        dt,
                        this.hasFocus && !this.loadoutMenu.crateUi.overlayOpen,
                    );
                }
            } else {
                this.loadoutDisplay.hide();
            }
        }
        if (!this.active && this.loadoutMenu.active) {
            this.loadoutMenu.hide();
        }
        if (this.active) {
            this.pass.update(dt);
        }
        if (this.spectatorMenu.spectatorMenuOpen) {
            this.spectatorMenu.update(dt);
        }
        this.input!.flush();

        // In the menu the canvas is blank (the background is CSS) - no need to redraw
        // it at the monitor's full rate. Full rate again for a game, the loadout
        // preview, the spectator menu and replays.
        const menuIdle =
            this.active &&
            !this.game?.initialized &&
            !this.loadoutMenu.active &&
            !this.spectatorMenu.spectatorMenuOpen &&
            !this.replaySession;
        const maxFps = menuIdle ? 30 : 0;
        if (this.pixi!.ticker.maxFPS !== maxFps) this.pixi!.ticker.maxFPS = maxFps;
    }
}

const App = new Application();

function onPageLoad() {
    App.domContentLoaded = true;
    App.tryLoad();
}

document.addEventListener("DOMContentLoaded", onPageLoad);
window.addEventListener("load", onPageLoad);
window.addEventListener("unload", (_e) => {
    App.onUnload();
});
if (window.location.hash == "#_=_") {
    window.location.hash = "";
    history.pushState("", document.title, window.location.pathname);
}
window.addEventListener("resize", () => {
    App.onResize();
});
window.addEventListener("orientationchange", () => {
    App.onResize();
});
window.addEventListener("hashchange", () => {
    App.tryJoinTeam(false);
});
window.addEventListener("beforeunload", (e) => {
    if (App.game?.warnPageReload()) {
        // In new browsers, dialogText is overridden by a generic string
        const dialogText = "Do you want to reload the game?";
        e.returnValue = dialogText;
        return dialogText;
    }
});
window.addEventListener("focus", () => {
    App.hasFocus = true;
});
window.addEventListener("blur", () => {
    App.hasFocus = false;
});

const reportedErrors: string[] = [];
window.onerror = function (msg, url, lineNo, columnNo, error) {
    msg = msg || "undefined_error_msg";
    const stacktrace = error ? error.stack : "";

    // don't report useless errors lol
    if (!url && !lineNo && !columnNo) return;

    const errObj = {
        msg,
        id: App.sessionId,
        url,
        line: lineNo,
        column: columnNo,
        stacktrace,
        browser: navigator.userAgent,
        protocol: GameConfig.protocolVersion,
        clientGitVersion: GIT_VERSION,
        serverGitVersion: App.siteInfo.info.gitRevision,
    };
    const errStr = JSON.stringify(errObj);

    // Don't report the same error multiple times
    if (!reportedErrors.includes(errStr)) {
        reportedErrors.push(errStr);
        errorLogManager.logWindowOnError(errObj);
    }
};

navigator.serviceWorker?.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
        registration.unregister();
    }
});
