"use strict";

const kit = require("../../libs/pluginkit");
const sk = require("../../libs/stickerkit");
const ak = require("../../libs/audiostickerkit");

const MAX_NAME = 64;

function pickVideo(msg) {
  const own = kit.getMedia(kit.unwrap(msg.message));
  if (own?.type === "video") return { media: own, key: msg.key, message: kit.unwrap(msg.message) };
  const quoted = kit.getQuoted(msg);
  const media = kit.getMedia(quoted?.message);
  if (media?.type === "video") return { media };
  return null;
}

const handler = async (msg, ctx = {}) => {
  const sock = ctx.conn;
  const chatId = msg.key.remoteJid;
  const usedPrefix = ctx.usedPrefix || global.prefix || ".";
  const command = ctx.command || "stickeraudio";

  try {
    const picked = pickVideo(msg);
    if (!picked) {
      return kit.reply(
        sock,
        msg,
        `《✧》 Envía un video con el comando o responde a uno.\n> Recibirás un sticker animado con su audio (hasta ${ak.AUDIO_MAX_SECONDS} s)\n> Ejemplo: *${usedPrefix + command} Paquete | Autor*`
      );
    }

    const { media } = picked;
    if (Number(media.node.fileLength) > ak.MAX_INPUT) {
      return kit.reply(sock, msg, `《✧》 El video pesa demasiado, el máximo es ${ak.MAX_INPUT / 1024 / 1024} MB.`);
    }

    const meta = sk.resolveMeta(sock, msg, ctx);
    const text = (ctx.args || []).join(" ").trim();
    const parts = text.split(/[•|]/).map((part) => part.trim());
    const pack = (parts[0] || "").slice(0, MAX_NAME) || meta.packname;
    const author = parts.length > 1 ? parts[1].slice(0, MAX_NAME) : text ? (meta.custom ? meta.author : "") : meta.author;

    await kit.react(sock, msg, "🕒");

    const buffer = await ak.withTimeout(kit.downloadMedia(media), ak.DOWNLOAD_TIMEOUT, "la descarga tardó demasiado");
    if (!buffer?.length) throw new Error("no pude descargar el archivo");

    const voice = await ak.extractVoice(buffer, ak.AUDIO_MAX_SECONDS);
    const webp = await ak.encodeFluidSticker(buffer, ak.AUDIO_MAX_SECONDS);
    const finalWebp = await sk.addExif(webp, pack, author, [""]);

    await ak.sendAudioSticker(sock, chatId, finalWebp, voice, true);
    await kit.react(sock, msg, "✔️");
  } catch (e) {
    await kit.react(sock, msg, "✖️");
    if (e?.message === ak.NO_AUDIO) {
      return kit.reply(sock, msg, `《✧》 Ese video no tiene audio.\n> Para un sticker normal usa *${usedPrefix}sticker*`);
    }
    return kit.reply(sock, msg, kit.errorText(usedPrefix, command, e));
  }
};

handler.command = ["stickeraudio", "sa", "saudio", "stickerconaudio"];
handler.description = "Crear un sticker animado fluido con el audio del video.";
handler.category = "Stickers";
module.exports = handler;
