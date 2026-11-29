import { loadBotCatalog } from './build-discord-bot.js';
import { createLookup } from '../../discord-bot/catalog-lookup.js';
import { handleInteraction } from '../../discord-bot/commands.js';

const [name, ...args] = process.argv.slice(2);
if (!['card', 'toy', 'compare', 'help'].includes(name)) throw new Error('Try: npm run discord:demo -- card Dragonoid | toy "Pyrus Dragonoid" | compare wiki-279824 toy-0019 | help');
const lookup = createLookup(await loadBotCatalog());
let type = 2, options = [];
if (name === 'compare') {
    if (args.length !== 2) throw new Error('Compare requires two exact IDs.');
    options = [{ type: 3, name: 'left', value: args[0] }, { type: 3, name: 'right', value: args[1] }];
} else if (name !== 'help') {
    const value = args.join(' ');
    if (!lookup.exact(value, name)) type = 4;
    options = [{ type: 3, name: 'record', value, ...(type === 4 ? { focused: true } : {}) }];
}
console.log(JSON.stringify(handleInteraction({ type, data: { name: 'baku', options: [{ type: 1, name, options }] } }, lookup, { origin: 'https://donutcat.org' }), null, 2));
