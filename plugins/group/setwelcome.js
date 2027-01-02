"use strict";

const gk = require("../../libs/groupkit");
const kit = require("../../libs/pluginkit");
const db = require("../../libs/groupdb");
const media = require("../../libs/welcomemedia");

module.exports = gk.define({
  commands: ["setwelcome", "setwelcomeimg"],
  description: "Establecer un mensaje de bienvenida personalizado.",
  admin: true,
  run: async ({ sock, msg, g, args, text, usedPrefix, command }) => {
    const chat = db.chat(g.chatId);
    if (command.toLowerCase() === "setwelcomeimg") {
      if (args[0]?.toLowerCase() === "clear") {
        media.remove(g.chatId);
        return kit.reply(sock, msg, "✐ Imagen de bienvenida eliminada.");
      }
      const found = kit.getMedia(kit.getSource(msg));
      if (!found || !["image", "video"].includes(found.type)) {
        return kit.reply(sock, msg, `✎ Envía o responde a una imagen o video con *${usedPrefix + command}*`);
      }
      media.save(g.chatId, found.type, await kit.downloadMedia(found));
      return kit.reply(sock, msg, "ꕥ Imagen de bienvenida guardada.");
    }
    if (!args.length) {
      return kit.reply(
        sock,
        msg,
        `ꕤ Set Welcome\n\n*❒ Variables disponibles:*\n✤ @user\n> → Mención del usuario que ingresa\n\n✤ @group\n> → Nombre del grupo\n\n✤ @desc\n> → Descripción del grupo\n\n✤ @members\n> → Número de miembros actuales\n\n✤ @time\n> → Fecha y hora\n\n✿ Si ya tienes un mensaje configurado y quieres borrarlo usa: *${usedPrefix + command} clear*`
      );
    }
    if (args[0].toLowerCase() === "clear") {
      if (!chat.sWelcome) return kit.reply(sock, msg, "✎ No tienes ningún mensaje de bienvenida definido.");
      db.set(g.chatId, "sWelcome", "");
      return kit.reply(sock, msg, "✐ Mensaje de bienvenida eliminado.");
    }
    db.set(g.chatId, "sWelcome", text);
    return kit.reply(sock, msg, "ꕥ Has establecido el mensaje de bienvenida correctamente.");
  }
});
