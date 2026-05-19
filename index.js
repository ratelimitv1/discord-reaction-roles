const { Client, GatewayIntentBits, SlashCommandBuilder, REST, Routes, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const fs = require('fs');

const CONFIG_FILE = './config.json';
const DATA_FILE = './roles.json';

let config = { token: '' };
let roleData = {};

if (fs.existsSync(CONFIG_FILE)) config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
if (fs.existsSync(DATA_FILE)) roleData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));

const saveData = () => fs.writeFileSync(DATA_FILE, JSON.stringify(roleData, null, 2));

const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildMembers],
    partials: ['MESSAGE', 'CHANNEL', 'REACTION']
});

client.once('ready', async () => {
    console.log(`[+] ${client.user.tag} online`);
    const commands = [
        new SlashCommandBuilder().setName('reactionrole').setDescription('Setup reaction role')
            .addStringOption(o => o.setName('message_id').setDescription('Message ID to add reaction to').setRequired(true))
            .addStringOption(o => o.setName('emoji').setDescription('Emoji to react with').setRequired(true))
            .addRoleOption(o => o.setName('role').setDescription('Role to assign').setRequired(true))
            .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
        new SlashCommandBuilder().setName('rr-panel').setDescription('Create a reaction role panel')
            .addStringOption(o => o.setName('title').setDescription('Panel title').setRequired(true))
            .addStringOption(o => o.setName('roles').setDescription('emoji:@role pairs separated by | (e.g. emoji1:roleid|emoji2:roleid)').setRequired(true))
            .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
        new SlashCommandBuilder().setName('rr-list').setDescription('List reaction roles in this server')
            .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    ];
    const rest = new REST({ version: '10' }).setToken(config.token);
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands.map(c => c.toJSON()) }).catch(() => {});
});

client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'reactionrole') {
        const msgId = interaction.options.getString('message_id');
        const emoji = interaction.options.getString('emoji');
        const role = interaction.options.getRole('role');

        try {
            const msg = await interaction.channel.messages.fetch(msgId);
            await msg.react(emoji);

            const key = `${interaction.channel.id}_${msgId}`;
            if (!roleData[key]) roleData[key] = {};
            roleData[key][emoji] = role.id;
            saveData();

            await interaction.reply({ content: `Reaction role set: ${emoji} -> ${role.name}`, ephemeral: true });
        } catch (e) {
            await interaction.reply({ content: `Error: ${e.message}`, ephemeral: true });
        }
    }

    else if (interaction.commandName === 'rr-panel') {
        const title = interaction.options.getString('title');
        const rolesStr = interaction.options.getString('roles');
        const pairs = rolesStr.split('|').map(p => p.trim());

        let description = '';
        const mappings = {};

        for (const pair of pairs) {
            const [emoji, roleId] = pair.split(':');
            if (!emoji || !roleId) continue;
            const role = interaction.guild.roles.cache.get(roleId.trim());
            if (role) {
                description += `${emoji.trim()} - ${role.name}\n`;
                mappings[emoji.trim()] = role.id;
            }
        }

        if (!description) {
            return interaction.reply({ content: 'No valid role mappings found.', ephemeral: true });
        }

        const embed = new EmbedBuilder()
            .setTitle(title)
            .setDescription(description + '\nReact to get your role!')
            .setColor(0x5865F2);

        const msg = await interaction.channel.send({ embeds: [embed] });

        // Add reactions
        for (const emoji of Object.keys(mappings)) {
            try { await msg.react(emoji); } catch (e) {}
        }

        const key = `${interaction.channel.id}_${msg.id}`;
        roleData[key] = mappings;
        saveData();

        await interaction.reply({ content: 'Reaction role panel created!', ephemeral: true });
    }

    else if (interaction.commandName === 'rr-list') {
        const entries = Object.entries(roleData);
        if (entries.length === 0) {
            return interaction.reply({ content: 'No reaction roles configured.', ephemeral: true });
        }

        let desc = '';
        for (const [key, mappings] of entries) {
            const [channelId, msgId] = key.split('_');
            desc += `**Message:** ${msgId} in <#${channelId}>\n`;
            for (const [emoji, roleId] of Object.entries(mappings)) {
                desc += `  ${emoji} -> <@&${roleId}>\n`;
            }
            desc += '\n';
        }

        const embed = new EmbedBuilder().setTitle('Reaction Roles').setDescription(desc.slice(0, 4000)).setColor(0x5865F2);
        await interaction.reply({ embeds: [embed], ephemeral: true });
    }
});

// Handle reaction add
client.on('messageReactionAdd', async (reaction, user) => {
    if (user.bot) return;
    if (reaction.partial) { try { await reaction.fetch(); } catch { return; } }

    const key = `${reaction.message.channel.id}_${reaction.message.id}`;
    const mappings = roleData[key];
    if (!mappings) return;

    const emoji = reaction.emoji.name || reaction.emoji.toString();
    const roleId = mappings[emoji];
    if (!roleId) return;

    try {
        const guild = reaction.message.guild;
        const member = await guild.members.fetch(user.id);
        const role = guild.roles.cache.get(roleId);
        if (role) await member.roles.add(role);
    } catch (e) {}
});

// Handle reaction remove
client.on('messageReactionRemove', async (reaction, user) => {
    if (user.bot) return;
    if (reaction.partial) { try { await reaction.fetch(); } catch { return; } }

    const key = `${reaction.message.channel.id}_${reaction.message.id}`;
    const mappings = roleData[key];
    if (!mappings) return;

    const emoji = reaction.emoji.name || reaction.emoji.toString();
    const roleId = mappings[emoji];
    if (!roleId) return;

    try {
        const guild = reaction.message.guild;
        const member = await guild.members.fetch(user.id);
        const role = guild.roles.cache.get(roleId);
        if (role) await member.roles.remove(role);
    } catch (e) {}
});

if (!config.token) {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    rl.question('Enter bot token: ', (t) => { config.token = t.trim(); fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2)); rl.close(); client.login(config.token); });
} else { client.login(config.token); }
