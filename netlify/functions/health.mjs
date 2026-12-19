import handler from '../../api/health.js';
import { wrapHandler } from './_adapter.mjs';

export default wrapHandler(handler);
