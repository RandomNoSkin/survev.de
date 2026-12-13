import { eq } from "drizzle-orm";
import { Game } from "../game/game";
import { Player } from "../game/objects/player";

import * as net from "../../../shared/net/net";
import { chatLogger } from "./betterLogger";
import { apiPrivateRouter, checkForBadWords } from "./serverHelpers";
import { Config } from "../config";
import { hashIp, getActiveChatBan } from "../api/routes/private/ModerationRouter";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { db } from "../api/db";
import { chatLogsTable, usersTable } from "../api/db/schema";
import { parseBotDifficulty } from "../game/bot/botDefs.ts";
import { isOwnerAccount } from "./ownerCheck";

export const KillFeedChannel = -1; // sentinel channel value for kill events in chatLogsTable
export const DownFeedChannel = -2; // sentinel channel value for knock/down events in chatLogsTable

/** Persists a kill event to chatLogsTable so the moderation dashboard can load game history. */
export function logKillToDB(
    gameId: string,
    killerName: string,
    killerUserId: string,
    killerIp: string,
    victimName: string,
    weapon: string,
) {
    if (!Config.database.enabled) return;
    db.insert(chatLogsTable).values({
        gameId,
        username: killerName,
        userId: killerUserId,
        encodedIp: hashIp(killerIp),
        channel: KillFeedChannel,
        message: `${victimName}|${weapon}`,
    }).catch(() => { /* non-critical */ });
}

/** Persists a knock/down event to chatLogsTable so the moderation dashboard can load game history. */
export function logDownToDB(
    gameId: string,
    attackerName: string,
    attackerUserId: string,
    attackerIp: string,
    victimName: string,
    weapon: string,
) {
    if (!Config.database.enabled) return;
    db.insert(chatLogsTable).values({
        gameId,
        username: attackerName,
        userId: attackerUserId,
        encodedIp: hashIp(attackerIp),
        channel: DownFeedChannel,
        message: `${victimName}|${weapon}`,
    }).catch(() => { /* non-critical */ });
}



export class Chat{

    player: Player;
    game: Game;
    isAdmin: boolean;
    chatBanned: boolean = false;
    banExpiresAt: number = 0;

    constructor(player: Player, game: Game, isAdmin: boolean){
        this.player = player;
        this.game = game;
        this.isAdmin = isAdmin;
        if(Config.database.enabled){
            this.checkChatBan(this.player.ip).then((banData) => {
                if(banData && banData.banned){
                    this.chatBanned = true;
                    this.banExpiresAt = new Date(banData.banData.expiresIn).getTime();
                }    
            });   
        }
    }

    async checkChatBan(ip: string) {
            try {
                const apiRes = await apiPrivateRouter.check_chat_ip.$post({
                    json: {
                        ip,
                    },
                });
    
                if (apiRes.ok) {
                    const body = await apiRes.json();
                    return body;
                }
            } catch (err) {
                console.error(`Failed request API fetch_ip: `, err);
            }
    
            return undefined;
        }

    handleChatMessage(msg: net.KillFeedMsg){
        if(this.chatBanned){
            const msg1 = new net.KillFeedMsg();
            msg1.string = "chat-banned";
            msg1.player = "ADMIN";
            msg1.type = net.KillFeedMsgType.BannedMsg;
            msg1.cmd = this.banExpiresAt > 0 ? new Date(this.banExpiresAt).toISOString() : "0";
            this.player.sendMsg(net.MsgType.KillFeed, msg1);
            return;
        }
            // same cap as the chat input (maxlength) - a modified client could send more
            if(!this.isAdmin && msg.string.length > 100) msg.string = msg.string.slice(0, 100);
         const chatType = msg.chatType;
            const originalMsg = msg.string;
            //this only allows for philipp or if run locally
            //if(this.userId === "l0x54arv2o8qldq" || Config.debug.allowEditMsg){
            if(this.game.map.mapDef.gameMode.enableChat){
                const msg1 = new net.KillFeedMsg();
                if((this.isAdmin || Config.debug.allowEditMsg) && originalMsg.startsWith("/")){
                    //ADMIN CMD
                    this.handleAdminCmds(originalMsg);

                    return;
                }
                if(!this.isAdmin && this.player.chatCooldown >0){
                    msg1.string = "chat-cooldown";
                    msg1.player = "ADMIN";
                    msg1.type = net.KillFeedMsgType.AdminMsg;
                    this.player.sendMsg(net.MsgType.KillFeed, msg1);
                    this.logChat(originalMsg, true, false, msg1.string);
                    return;
                }
                if(!this.isAdmin && checkForBadWords(msg.string)){
                    msg1.string = "chat-bad-word";
                    msg1.player = "ADMIN";
                    msg1.type = net.KillFeedMsgType.AdminMsg;
                    this.player.sendMsg(net.MsgType.KillFeed, msg1);
                    this.logChat(originalMsg, true, false, msg1.string);
                    return;
                }
                msg1.roleTag = this.player.roleTag;
                msg1.clanTag = this.player.clanTag;
                msg1.clanColor = this.player.clanColor;
                if(this.isAdmin && /^#[0-9a-fA-F]{6}$/.test(msg.color)){
                    msg1.color = msg.color;
                }
                if(this.player.spectator){
                    msg1.string = msg.string;
                    msg1.player = this.player.name;
                    msg1.type = net.KillFeedMsgType.ChatMsg;

                    //THIS ARE ONLY PEOPLE JOINED AS SPECS (invisible staff included - chatting is
                    //their choice to show up). Already dead players keep the normal chats.
                    // 0 = ALL: everyone sees it, tagged as a spectator (chatType 3)
                    // anything else = SPEC: only the other spectators (chatType 2)
                    if(chatType === 0){
                        msg1.chatType = 3;
                        this.game.broadcastMsg(net.MsgType.KillFeed, msg1);
                        this.logChat(originalMsg, false, false, undefined, 3);
                    }else{
                        msg1.chatType = 2;
                        for(const p of this.game.playerBarn.players){
                            if(p.spectator) p.sendMsg(net.MsgType.KillFeed, msg1);
                        }
                        this.logChat(originalMsg, false, false, undefined, 2);
                    }
                    this.player.chatCooldown = 3;
                    return;
                }
                msg1.string = msg.string;
                msg1.player += this.player.name;
                msg1.type = net.KillFeedMsgType.ChatMsg;
                // 0 = ALL | 1 = TEAM
                switch(chatType){
                    case(0):{

                        msg1.chatType = 0;
                        this.game.broadcastMsg(net.MsgType.KillFeed, msg1);
                        this.logChat(originalMsg, false, false, undefined, 0);
                        this.player.chatCooldown = 3;
                        break;
                    }
                    case(1):{
                        if(!this.player.group){
                            msg1.string = "chat-no-team";
                            msg1.player = "ADMIN";
                            msg1.type = net.KillFeedMsgType.AdminMsg;
                            this.player.sendMsg(net.MsgType.KillFeed, msg1);
                            this.logChat(originalMsg, true, false, msg1.string);
                            break;
                        }
                        const teamPlayers = this.player.group.players.filter(p => p !== this.player);
                        if(teamPlayers.length === 0){
                            msg1.string = "chat-no-team";
                            msg1.player = "ADMIN";
                            msg1.type = net.KillFeedMsgType.AdminMsg;
                            this.player.sendMsg(net.MsgType.KillFeed, msg1);
                            this.logChat(originalMsg, true, false, msg1.string);
                            break;
                        }else{

                            msg1.chatType = 1;
                            for(const p of teamPlayers){
                                p.sendMsg(net.MsgType.KillFeed, msg1);
                            }

                            this.player.sendMsg(net.MsgType.KillFeed, msg1);
                            this.logChat(originalMsg, false, false, undefined, 1);
                            this.player.chatCooldown = 3;
                            break;
                        }
                        break;
                    }
                }

                
            }else{
                const msg1 = new net.KillFeedMsg();
                msg1.string = "chat-not-allowed";
                msg1.player = "ADMIN";
                msg1.type = net.KillFeedMsgType.AdminMsg;
                this.player.sendMsg(net.MsgType.KillFeed, msg1);
                this.logChat(originalMsg, true, false, msg1.string);
                return;
            }
            
    }

    logChat(originalMsg: string, adminMsg?: boolean, cmd?: boolean, msg?: string, channel = 0){
        if(adminMsg){
            const log = `[CHAT-${this.game.id}] || [${this.player.name}]: ${originalMsg} => [Response]: ${msg}`;
            chatLogger.info(log);
            return;
        }else if(cmd){
            const log = `[CHAT-${this.game.id}] || [${this.player.name}]: ${originalMsg}`;
            chatLogger.warn(log);
            return;
        }

        const log = `[CHAT-${this.game.id}] || [${this.player.name}]: ${originalMsg}`;
        chatLogger.info(log);

        // Persist real messages to DB for the moderation dashboard chat history
        if(Config.database.enabled){
            db.insert(chatLogsTable).values({
                gameId: this.game.id,
                username: this.player.name,
                userId: this.player.userId ?? "",
                encodedIp: hashIp(this.player.ip),
                channel,
                message: originalMsg,
            }).catch(() => { /* non-critical, ignore errors */ });
        }
    }

    adminCommands: Record<string, (args: string[]) => void> = {
        // /skipwaiting [seconds]: a GameMode's warmup (Gun Game, Domination) stops waiting
        // for players - the countdown to the match starts (10 s by default)
        skipwaiting: (args) => {
            const rules = this.game.rules;
            const seconds = Math.max(1, Math.min(120, Math.round(Number(args[0]) || 10)));
            if (!rules?.skipWaiting) {
                this.sendCmdFeedback("This game has no warmup to skip", "#ff4444");
                return;
            }
            if (!rules.skipWaiting(seconds)) {
                this.sendCmdFeedback("The match is already running", "#ff4444");
                return;
            }
            this.sendCmdFeedback(`Waiting skipped - the match starts in ${seconds}s`, "#7fcf5a");
        },
        announce: (args) => {
            const text = args[0];
            const color = args[2];
            const time = Number(args[1]);

        if (!text) {
            const msg = new net.KillFeedMsg;
            msg.type = net.KillFeedMsgType.AdminMsg;
            msg.string = "chat-missing-text";
            msg.player = "Philipp";
            this.player.sendMsg(net.MsgType.KillFeed, msg);
            return;
        }

        this.sendAnnouncementMsg(text, color, time);
        },
        kick: (args) => {
            const player = args[0];
            const reason = "kicked_by_admin";
            this.kickPlayer(player, reason);
        },
        freeze: (_args) => {
            this.game.frozen = true;
            const msg = new net.KillFeedMsg;
            msg.type = net.KillFeedMsgType.CmdMsg;
            msg.player = this.player.name;
            msg.cmd = "announce";
            msg.string = "Game frozen by admin";
            msg.args.push("#ff4444");
            msg.args.push("4000");
            this.game.broadcastMsg(net.MsgType.KillFeed, msg);
        },
        unfreeze: (_args) => {
            this.game.frozen = false;
            const msg = new net.KillFeedMsg;
            msg.type = net.KillFeedMsgType.CmdMsg;
            msg.player = this.player.name;
            msg.cmd = "announce";
            msg.string = "Game unfrozen";
            msg.args.push("#44ff44");
            msg.args.push("3000");
            this.game.broadcastMsg(net.MsgType.KillFeed, msg);
        },
        // /spawnbot [difficulty] [count] [team]  e.g. "/spawnbot hard 2", "/spawnbot normal 3 team"
        // ("team": into your own group, as teammates - team modes only)
        spawnbot: async (args) => {
            if (!Config.debug.allowEditMsg && !(await this.isOwner())) {
                this.sendCmdFeedback("Only the owner can spawn bots", "#ff4444");
                return;
            }
            if (!Config.bots.enabled) {
                this.sendCmdFeedback("Bots are disabled (Config.bots.enabled)", "#ff4444");
                return;
            }

            const difficulty =
                parseBotDifficulty(args[0]) ?? Config.bots.defaultDifficulty;
            const requested = Math.max(1, Math.min(Number(args[1]) || 1, 8));

            const asTeammates = args[2]?.toLowerCase() === "team";
            if (asTeammates && !this.player.group) {
                this.sendCmdFeedback("No team to join - teammate bots need a duo/squad game", "#ff4444");
                return;
            }

            const spawned = this.game.botBarn.spawn(requested, difficulty, asTeammates ? this.player.group : undefined);

            if (!spawned.length) {
                this.sendCmdFeedback(
                    `Could not spawn a bot (limit ${Config.bots.maxBotsPerGame} reached?)`,
                    "#ff4444",
                );
                return;
            }

            this.sendCmdFeedback(
                `Spawned ${spawned.length} ${difficulty} ${asTeammates ? "teammate " : ""}bot${spawned.length > 1 ? "s" : ""}: ${spawned
                    .map((p) => p.name)
                    .join(", ")}`,
                "#7ddba6",
            );
        },
        ban: async (args) => {
            const playerName = args[0];
            const days = Number(args[1]) || 7;
            const reason = args[2] || "banned_by_admin";
            const target = this.game.playerBarn.players.find(p => p.name === playerName);
            if (!target) {
                const msg = new net.KillFeedMsg;
                msg.type = net.KillFeedMsgType.AdminMsg;
                msg.string = "chat-player-not-found";
                msg.player = "ADMIN";
                this.player.sendMsg(net.MsgType.KillFeed, msg);
                return;
            }
            if (Config.database.enabled) {
                try {
                    await apiPrivateRouter.moderation.ban_ip.$post({
                        json: {
                            ips: [target.ip],
                            is_encoded: false,
                            permanent: false,
                            ban_associated_account: true,
                            ip_ban_duration: days,
                            ban_reason: reason,
                            executor_id: this.player.name,
                        },
                    });
                } catch (err) {
                    chatLogger.error(`Failed to ban player ${playerName}:`, err);
                }
            }
            this.kickPlayer(playerName, "banned_by_admin");
        },
        announce_player: (args) => {
            const targetName = args[0];
            const text = args[1];
            const color = args[2] ?? "#ff0000";
            const time = Number(args[3]) || 3000;
            if (!text) {
                const msg = new net.KillFeedMsg;
                msg.type = net.KillFeedMsgType.AdminMsg;
                msg.string = "chat-missing-text";
                msg.player = "ADMIN";
                this.player.sendMsg(net.MsgType.KillFeed, msg);
                return;
            }
            const target = this.game.playerBarn.players.find(p => p.name === targetName);
            if (!target) {
                const msg = new net.KillFeedMsg;
                msg.type = net.KillFeedMsgType.AdminMsg;
                msg.string = "chat-player-not-found";
                msg.player = "ADMIN";
                this.player.sendMsg(net.MsgType.KillFeed, msg);
                return;
            }
            const msg = new net.KillFeedMsg;
            msg.type = net.KillFeedMsgType.CmdMsg;
            msg.player = this.player.name;
            msg.cmd = "announce";
            msg.string = text;
            msg.args.push(color);
            msg.args.push(time.toString());
            target.sendMsg(net.MsgType.KillFeed, msg);
        },
        give: (args) => {
            const itemName = args[0];
            const amount = Number(args[1]) || 1;
            if(GameObjectDefs.typeToDefSafe(itemName)){
                this.game.lootBarn.addLoot(itemName, this.player.pos, this.player.layer, amount, false, 0);
            }
        },
        role: (args) => {
            const role = args[0];
            if (!role) {
                this.sendCmdFeedback("Usage: /role <role>", "#ff4444");
                return;
            }

            if (GameObjectDefs.typeToDefSafe(role)?.type !== "role") {
                this.sendCmdFeedback(`Unknown role: ${role}`, "#ff4444");
                return;
            }

            this.player.promoteToRole(role);
            this.sendCmdFeedback(`Promoted to ${role}`, "#7fcf5a");
        },
        verify: (args) => {
            const reason = "player_not_verified";
            for(const p of this.game.playerBarn.livingPlayers){
                if(!p.userId){
                    this.kickPlayer(p.name, reason);
                }
            }
            const msg = new net.KillFeedMsg;
            msg.type = net.KillFeedMsgType.AdminMsg;
            msg.string = "chat-lobby-verified";
            msg.player = "Philipp";
            this.player.sendMsg(net.MsgType.KillFeed, msg);
            return;
        },
    };

    private async isOwner(): Promise<boolean> {
        return isOwnerAccount(this.player.userId);
    }

    handleAdminCmds(originalMsg: string){

        const parts = originalMsg.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
        const cmd = parts[0]?.replace(/^\//, "");
        const args = parts.slice(1).map((arg: string) => arg.replace(/^"|"$/g, ""));
        const msg = new net.KillFeedMsg;

        if(!cmd){
            msg.type = net.KillFeedMsgType.AdminMsg;
            msg.string = "chat-no-cmd";
            msg.player = "Philipp";
            this.player.sendMsg(net.MsgType.KillFeed, msg);
            this.logChat(originalMsg, false, true);
            return;
        }

        const handler = this.adminCommands[cmd];

        if (!handler) {
            msg.type = net.KillFeedMsgType.AdminMsg;
            msg.string = "chat-unknown-cmd";
            msg.player = "Philipp";
            this.player.sendMsg(net.MsgType.KillFeed, msg);
            console.log(cmd);
            return;
        }

        this.logChat(originalMsg, false, true);

        handler(args);

    }

    /** Free-text command result shown only to the admin who ran the command. The
     *  AdminMsg path expects i18n keys, so command output goes through the announce
     *  CmdMsg instead, which carries literal text. */
    private sendCmdFeedback(content: string, color = "#ffffff", time = 4000){
        const msg = new net.KillFeedMsg;
        msg.type = net.KillFeedMsgType.CmdMsg;
        msg.player = this.player.name;
        msg.cmd = "announce";
        msg.string = content;
        msg.args.push(color);
        msg.args.push(time.toString());
        this.player.sendMsg(net.MsgType.KillFeed, msg);
    }

    sendAnnouncementMsg(content: string, color?: string, time?: number){
        const c = color ?? "#ff0000";
        const t = time ?? 3000;
        const msg = new net.KillFeedMsg;
        msg.type = net.KillFeedMsgType.CmdMsg;
        msg.player = this.player.name;
        msg.cmd = "announce";
        msg.string = content;
        msg.args.push(c);
        msg.args.push(t.toString());
        


        this.game.broadcastMsg(net.MsgType.KillFeed, msg);
    }

    kickPlayer(playerName: string, reason: string){
        const player = this.game.playerBarn.players.filter(p => p.name === playerName)[0];
        if(!player){
            const msg = new net.KillFeedMsg;
            msg.type = net.KillFeedMsgType.AdminMsg;
            msg.string = "chat-player-not-found";
            msg.player = "Philipp";
            this.player.sendMsg(net.MsgType.KillFeed, msg);
            return;
        }
        this.game.closeSocket(player.socketId, reason);
        this.game.checkGameOver();
    }

}