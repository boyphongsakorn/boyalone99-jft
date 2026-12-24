const axios = require('axios');

const REWARD_DISCORD_GUILD_ID = '1461759409376985364';

/** Extracts a Discord user id from our stored user id (Discord login only). */
function discordUserIdFrom(userId) {
  const raw = typeof userId === 'string' ? userId.trim() : '';
  if (!raw) return null;
  if (/^discord:\d+$/.test(raw)) return raw.slice('discord:'.length);
  // Legacy Discord accounts were stored with the raw snowflake id.
  if (/^\d{17,20}$/.test(raw)) return raw;
  return null;
}

/** True when the user is a member of the required Discord guild. */
async function isDiscordGuildMember(userId, options = {}) {
  const discordId = discordUserIdFrom(userId);
  if (!discordId) return false;

  const guildId = options.guildId || REWARD_DISCORD_GUILD_ID;
  const botToken = options.botToken ?? process.env.DISCORD_BOT_TOKEN;
  if (!botToken) {
    const error = new Error('DISCORD_BOT_TOKEN not configured');
    error.code = 'DISCORD_NOT_CONFIGURED';
    throw error;
  }

  const httpClient = options.httpClient || axios;
  try {
    await httpClient.get(`https://discord.com/api/v10/guilds/${guildId}/members/${discordId}`, {
      headers: { Authorization: `Bot ${botToken}` },
      timeout: 8000,
    });
    return true;
  } catch (error) {
    if (error.response?.status === 404 || error.response?.status === 400) return false;
    throw error;
  }
}

module.exports = {
  REWARD_DISCORD_GUILD_ID,
  discordUserIdFrom,
  isDiscordGuildMember,
};
