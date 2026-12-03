"use strict";

const kit = require("../../libs/pluginkit");
const dl = require("../../libs/dlkit");
const yt = require("../../libs/ytkit");

module.exports = dl.define({
  commands: ["ytsearch", "search", "yts"],
  description: "Buscar videos de YouTube.",
  run: async ({ sock, msg, chatId, text }) => {
    if (!text) return kit.reply(sock, msg, "《✧》 Por favor, Ingrese el título de un vídeo.");
    const all = (await yt.search(text)).slice(0, 10);
    if (!all.length) return kit.reply(sock, msg, "《✧》 No se encontraron resultados.");
    const list = all
      .map((v) => `➩ *Título ›* *${v.title}*\n\n> ⴵ *Duración ›* ${v.timestamp}\n> ❖ *Subido ›* ${v.ago}\n> ✿ *Vistas ›* ${v.views.toLocaleString("es-HN")}\n> ❒ *Url ›* ${v.url}`)
      .join("\n\n╾۪〬─ ┄۫╌ ׄ┄┈۪ ─〬 ׅ┄╌ ۫┈ ─ׄ─۪〬 ┈ ┄۫╌ ─ׄ〬╼\n\n");
    const thumb = all[0].image || all[0].thumbnail;
    if (thumb) {
      try {
        const buffer = await dl.getBuffer(thumb, { timeout: 20000 });
        return sock.sendMessage(chatId, { image: buffer, caption: list }, { quoted: msg });
      } catch {}
    }
    return kit.reply(sock, msg, list);
  }
});
