const test = require('node:test');
const assert = require('node:assert/strict');
const {
  REWARD_DISCORD_GUILD_ID,
  discordUserIdFrom,
  isDiscordGuildMember,
} = require('./discord-guild');

test('extracts Discord ids and rejects non-Discord accounts', () => {
  assert.equal(REWARD_DISCORD_GUILD_ID, '1461759409376985364');
  assert.equal(discordUserIdFrom('discord:123456789012345678'), '123456789012345678');
  assert.equal(discordUserIdFrom('123456789012345678'), '123456789012345678');
  assert.equal(discordUserIdFrom('twitch:123456789012345678'), null);
  assert.equal(discordUserIdFrom('google:abc'), null);
  assert.equal(discordUserIdFrom(''), null);
});

test('checks membership in the required guild via the bot endpoint', async () => {
  let requestedUrl = '';
  let requestedHeaders = null;
  const member = await isDiscordGuildMember('discord:123456789012345678', {
    botToken: 'token',
    httpClient: {
      async get(url, config) {
        requestedUrl = url;
        requestedHeaders = config.headers;
        return { data: { roles: [] } };
      },
    },
  });
  assert.equal(member, true);
  assert.equal(
    requestedUrl,
    `https://discord.com/api/v10/guilds/${REWARD_DISCORD_GUILD_ID}/members/123456789012345678`,
  );
  assert.equal(requestedHeaders.Authorization, 'Bot token');
});

test('returns false when Discord reports the user is not a member', async () => {
  const member = await isDiscordGuildMember('discord:123456789012345678', {
    botToken: 'token',
    httpClient: {
      async get() {
        const error = new Error('Unknown Member');
        error.response = { status: 404 };
        throw error;
      },
    },
  });
  assert.equal(member, false);
});

test('returns false without calling Discord for non-Discord accounts', async () => {
  let called = false;
  const member = await isDiscordGuildMember('twitch:123456789012345678', {
    botToken: 'token',
    httpClient: {
      async get() {
        called = true;
        return { data: {} };
      },
    },
  });
  assert.equal(member, false);
  assert.equal(called, false);
});
