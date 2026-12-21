import { z } from 'zod';
import { API_KEY_PATTERN, KEY_NAME_PATTERN, MODEL_NAME_PATTERN } from './providers';

/** Request field checks shared by the AI key routes. */
export const KeyNameSchema = z.string().trim().regex(KEY_NAME_PATTERN, 'Use 1 to 60 characters, without < or >');
export const KeyModelSchema = z.string().trim().regex(MODEL_NAME_PATTERN, 'Use letters, digits and . _ - : / only');
export const ApiKeySchema = z.string().trim().regex(API_KEY_PATTERN, 'The key should be 16 to 400 characters with no spaces');
