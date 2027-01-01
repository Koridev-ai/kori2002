"use strict";

const gacha = require("../../libs/gachakit");
const kit = require("../../libs/pluginkit");
const lid = require("../../libs/lid");
const modstore = require("../../libs/modstore");

const LIST = ["mods", "listmods", "modlist"];
const REMOVE = ["delmod", "removemod", "unmod"];

async function targetIds(sock, msg, args) {
  const ids = new Set();
  let jid = kit.getMentions(msg)[0] || kit.getQuoted(msg)?.sender || "";

  if (!jid) {
    const typed = args.join("").replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(typed)) return [];
    ids.add(typed);
    jid = lid.toPn(typed);
    if (typeof sock.onWhatsApp === "function") {
      const result = await sock.onWhatsApp(jid).catch(() => null);
      const entry = Array.isArray(result) ? result.find((item) => item?.exists !== false && item?.jid) : null;
      if (entry) jid = entry.jid;
    }
  }

  ids.add(lid.user(jid));

  if (lid.isLid(jid)) {
    const pn = await lid.getPN(sock, jid, msg).catch(() => null);
    if (pn) ids.add(lid.user(pn));
  } else {
    const mapped = await lid.getLID(sock, jid).catch(() => null);
    if (mapped) ids.add(lid.user(mapped));
  }

  return [...ids].filter(Boolean);
}

function jidFor(ids) {
  const number = ids.find((id) => id.length < 14);
  return number ? lid.toPn(number) : lid.toLid(ids[0]);
}

const handler = gacha.define({
  commands: ["addmod", ...REMOVE, ...LIST],
  description: "Agregar, quitar o listar los mods que pueden generar personajes.",
  owner: true,
  run: async ({ sock, msg, chatId, args, usedPrefix, command }) => {
    const send = (text, mentions = []) => sock.sendMessage(chatId, { text, mentions }, { quoted: msg });

    if (LIST.includes(command)) {
      const mods = modstore.list();
      if (!mods.length) return send("✿ No hay mods registrados.");
      const jids = mods.map((mod) => jidFor(mod.ids));
      const lines = mods.map((mod, i) => `» @${lid.user(jids[i])}${mod.fixed ? " _(config.js)_" : ""}`);
      return send(`*< MODS />*\n${lines.join("\n")}`, jids);
    }

    const ids = await targetIds(sock, msg, args);
    if (!ids.length) {
      return send(`✐ Menciona, responde o escribe el número con código de país.\n> Ejemplo: *${usedPrefix}${command} 526631234567*`);
    }

    const jid = jidFor(ids);
    const tag = `@${lid.user(jid)}`;

    if (REMOVE.includes(command)) {
      const { removed, fixed } = modstore.remove(ids);
      if (fixed) return send(`⚠️ *${tag}* está fijo en *config.js*, quítalo de \`global.mods\` y reinicia el bot.`, [jid]);
      return send(removed ? `✿ *${tag}* ya no es mod.` : `ꕥ *${tag}* no es mod.`, [jid]);
    }

    if (ids.some((id) => global.isOwner(id))) return send(`ꕥ *${tag}* ya es owner.`, [jid]);
    const added = modstore.add(ids);
    return send(
      added
        ? `✿ *${tag}* ahora es mod.\n> Puede usar *${usedPrefix}genrandom*, *${usedPrefix}genchar*, *${usedPrefix}genstatus* y *${usedPrefix}gencancel*.`
        : `ꕥ *${tag}* ya era mod.`,
      [jid]
    );
  }
});

handler.category = "Owner";
module.exports = handler;
