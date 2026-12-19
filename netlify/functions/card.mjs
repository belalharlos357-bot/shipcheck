import handler from '../../api/card.js';
import { wrapHandler } from './_adapter.mjs';

export default wrapHandler(handler);
