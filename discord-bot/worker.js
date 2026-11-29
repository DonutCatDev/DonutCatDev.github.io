import records from './catalog.js';
import { createLookup } from './catalog-lookup.js';
import { handleRequest } from './http.js';

const lookup = createLookup(records);
export default { fetch(request, env) { return handleRequest(request, env, lookup); } };
