import handler from '../../api/audit.js';
import { wrapHandler } from './_adapter.mjs';

export default wrapHandler(handler);
