import { clip } from './catalog-lookup.js';

const stringRecord = (name, description) => ({ type: 3, name, description, required: true, autocomplete: true, max_length: 100 });
const privateOption = () => ({ type: 5, name: 'private', description: 'Show the result only to you (optional)', required: false });
export function commandDefinitions(mode = 'guild-pilot') {
    if (!['guild-pilot', 'guild', 'dual'].includes(mode)) throw new Error('Unknown Discord install mode.');
    const main = { type: 1, name: 'baku', description: 'Look up exact Bakugan card printings and toy variants', options: [
        { type: 1, name: 'card', description: 'Find an exact card printing', options: [stringRecord('record', 'Search by card name, set, faction or exact ID'), privateOption()] },
        { type: 1, name: 'toy', description: 'Find an exact physical toy variant', options: [stringRecord('record', 'Search by toy name, faction, treatment or exact ID'), privateOption()] },
        { type: 1, name: 'compare', description: 'Compare two exact public catalog records', options: [stringRecord('left', 'Select first card or toy'), stringRecord('right', 'Select second card or toy'), privateOption()] },
        { type: 1, name: 'help', description: 'Show the available Bakugan tools', options: [privateOption()] }
    ] };
    // Guild-specific commands do not accept global contexts fields.
    if (mode !== 'guild-pilot') Object.assign(main, { integration_types: mode === 'dual' ? [0, 1] : [0], contexts: mode === 'dual' ? [0, 1, 2] : [0] });
    return [main];
}

const markdown = value => String(value).replace(/[\\*_~`|<>\[\]()#]/gu, '\\$&').replaceAll('@', '＠');
const noMentions = () => ({ parse: [], users: [], roles: [], replied_user: false });
export const autocompleteResponse = choices => ({ type: 8, data: { choices } });
export function messageResponse(content, { privateReply = false, embeds, components } = {}) {
    return { type: 4, data: { content, allowed_mentions: noMentions(), ...(privateReply ? { flags: 64 } : {}), ...(embeds ? { embeds } : {}), ...(components ? { components } : {}) } };
}
const failure = content => messageResponse(content, { privateReply: true });

function parsed(data) {
    if (data?.name !== 'baku' || !Array.isArray(data.options) || data.options.length !== 1) return null;
    const sub = data.options[0];
    if (sub?.type !== 1 || !['card', 'toy', 'compare', 'help'].includes(sub.name)) return null;
    const options = sub.options ?? [];
    if (!Array.isArray(options) || options.length > 3 || new Set(options.map(opt => opt?.name)).size !== options.length) return null;
    const allowed = sub.name === 'compare' ? ['left', 'right', 'private'] : sub.name === 'help' ? ['private'] : ['record', 'private'];
    if (options.some(opt => !opt || !allowed.includes(opt.name) || (opt.name === 'private' ? opt.type !== 5 || typeof opt.value !== 'boolean' : opt.type !== 3 || typeof opt.value !== 'string' || opt.value.length > 100))) return null;
    return { name: sub.name, options, byName: new Map(options.map(opt => [opt.name, opt.value])) };
}

function recordUrl(record, origin) { return `${origin}${record.path}`; }
function recordEmbed(record, origin) {
    return { title: clip(record.title, 256), url: recordUrl(record, origin), description: clip(markdown(record.description), 1000), color: record.kind === 'card' ? 0x70ddff : 0xffca55,
        thumbnail: { url: record.image || `${origin}/content/bakugan-social/${record.kind === 'card' ? 'cards' : 'toys'}.png` },
        footer: { text: `${record.kind === 'card' ? 'Card printing' : 'Toy variant'} · ${record.id} · Public catalog; not a legality ruling.` } };
}
function recordMessage(records, origin, privateReply, canEmbed) {
    const urls = records.map(record => recordUrl(record, origin));
    if (!canEmbed) return messageResponse(records.map((record, i) => `${clip(markdown(record.title), 180)} (${record.id})\n${clip(markdown(record.description), 480)}\n${urls[i]}`).join('\n\n'), { privateReply });
    const components = [{ type: 1, components: records.map((record, i) => ({ type: 2, style: 5, label: records.length === 1 ? 'Open exact record' : `Open record ${i + 1}`, url: urls[i] })) }];
    return messageResponse(records.length === 1 ? 'Exact Bakugan catalog record' : 'Compare exact Bakugan catalog records', { privateReply, embeds: records.map(record => recordEmbed(record, origin)), components });
}

export function handleInteraction(interaction, lookup, { origin, forcePrivate = false, canEmbed = true }) {
    if (interaction.type === 1) return { type: 1 };
    const command = parsed(interaction.data);
    if (interaction.type === 4) {
        const focused = command?.options.filter(opt => opt.focused === true);
        if (!command || focused?.length !== 1 || focused[0].name === 'private' || command.name === 'help') return autocompleteResponse([]);
        return autocompleteResponse(lookup.choices(command.name === 'compare' ? null : command.name, focused[0].value));
    }
    if (interaction.type !== 2 || !command) return failure('This command is unavailable. Try /baku help.');
    const privateReply = forcePrivate || command.byName.get('private') === true;
    if (command.name === 'help') return messageResponse(`**Bakugan Hub**\nUse /baku card, /baku toy or /baku compare to select an exact public catalog record. No site account is required.\n${origin}/bakugan/`, { privateReply });
    const names = command.name === 'compare' ? ['left', 'right'] : ['record'];
    const selected = names.map(name => lookup.exact(command.byName.get(name), command.name === 'compare' ? null : command.name));
    if (selected.some(record => !record)) return failure('Choose an exact record from the autocomplete suggestions, or enter its catalog ID (wiki-… or toy-…). Names alone can describe multiple records.');
    if (selected.length === 2 && selected[0].id === selected[1].id) return failure('Select two different records for comparison.');
    return recordMessage(selected, origin, privateReply, canEmbed);
}
