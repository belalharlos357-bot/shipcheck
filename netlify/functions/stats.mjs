import handler from '../../api/stats.js';
import { wrapHandler } from './_adapter.mjs';

export default wrapHandler(handler);
