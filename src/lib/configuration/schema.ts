/**
 * The project configuration of one bid: what the person (or the tender) says about this project.
 *
 * Every section can be set, left unknown or skipped. Multi-select sections take catalogue codes and
 * custom entries. A value can come from the person, from the tender documents (with the file and
 * page), or be a detected value the person confirmed. Nothing here is required; the configuration
 * can change at any time, and each save is kept as a version.
 */
import { z } from 'zod';
import { CONFIG_DIMENSIONS, DOCUMENT_LANGUAGES, codesOf, type ConfigDimension } from './catalogue';

export const FIELD_STATES = ['unknown', 'set', 'skipped'] as const;
export const FIELD_ORIGINS = ['user', 'detected', 'confirmed'] as const;

const EvidenceSchema = z.object({
  fileName: z.string().max(260),
  page: z.number().int().min(0).max(100000),
  excerpt: z.string().max(600),
});

const CustomEntry = z.string().trim().min(2).max(80);

export const ChoiceFieldSchema = z.object({
  state: z.enum(FIELD_STATES).default('unknown'),
  values: z.array(z.string().max(60)).max(40).default([]),
  custom: z.array(CustomEntry).max(10).default([]),
  origin: z.enum(FIELD_ORIGINS).default('user'),
  evidence: z.array(EvidenceSchema).max(5).optional(),
});
export type ChoiceField = z.infer<typeof ChoiceFieldSchema>;

const LanguageCode = z.enum(['en', 'ar', 'bilingual']);
export const LanguageFieldSchema = z.object({
  state: z.enum(FIELD_STATES).default('unknown'),
  value: LanguageCode.nullable().default(null),
  origin: z.enum(FIELD_ORIGINS).default('user'),
});
export type LanguageField = z.infer<typeof LanguageFieldSchema>;

export const LANGUAGE_SETTINGS = ['agentDiscussion', 'technicalOutput', 'commercialOutput', 'reports'] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];

export const ProjectConfigurationSchema = z.object({
  jurisdictions: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  industries: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  clientCategories: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  contractTypes: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  pricingModels: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  procurementMethods: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  deliveryModels: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  paymentStructures: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  proposalRequirements: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  detailLevel: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  strategies: ChoiceFieldSchema.default({ state: 'unknown', values: [], custom: [], origin: 'user' }),
  duration: z
    .object({
      state: z.enum(FIELD_STATES).default('unknown'),
      months: z.number().int().min(1).max(600).nullable().default(null),
      renewal: z.string().trim().max(300).default(''),
      origin: z.enum(FIELD_ORIGINS).default('user'),
      evidence: z.array(EvidenceSchema).max(5).optional(),
    })
    .default({ state: 'unknown', months: null, renewal: '', origin: 'user' }),
  languages: z
    .object({
      agentDiscussion: LanguageFieldSchema.default({ state: 'unknown', value: null, origin: 'user' }),
      technicalOutput: LanguageFieldSchema.default({ state: 'unknown', value: null, origin: 'user' }),
      commercialOutput: LanguageFieldSchema.default({ state: 'unknown', value: null, origin: 'user' }),
      reports: LanguageFieldSchema.default({ state: 'unknown', value: null, origin: 'user' }),
    })
    .default({
      agentDiscussion: { state: 'unknown', value: null, origin: 'user' },
      technicalOutput: { state: 'unknown', value: null, origin: 'user' },
      commercialOutput: { state: 'unknown', value: null, origin: 'user' },
      reports: { state: 'unknown', value: null, origin: 'user' },
    }),
  instructions: z.string().max(8000).default(''),
});
export type ProjectConfiguration = z.infer<typeof ProjectConfigurationSchema>;

export const CHOICE_DIMENSIONS = Object.keys(CONFIG_DIMENSIONS) as ConfigDimension[];

/** Sections that take one value only. Everything else is multi-select. */
export const SINGLE_VALUE: ReadonlySet<ConfigDimension> = new Set(['detailLevel']);

export function emptyConfiguration(): ProjectConfiguration {
  return ProjectConfigurationSchema.parse({});
}

export interface ConfigurationIssue {
  path: string;
  code: 'unknown_code' | 'too_many_values' | 'set_without_value';
  value?: string;
}

/**
 * Checks what Zod cannot: every code belongs to its own catalogue (a pricing model is refused as a
 * contract type), a single-value section has at most one value, and a section marked "set" holds
 * something.
 */
export function validateConfiguration(config: ProjectConfiguration): ConfigurationIssue[] {
  const issues: ConfigurationIssue[] = [];
  for (const dim of CHOICE_DIMENSIONS) {
    const field = config[dim];
    const allowed = codesOf(CONFIG_DIMENSIONS[dim]);
    for (const v of field.values) {
      if (!allowed.has(v)) issues.push({ path: dim, code: 'unknown_code', value: v });
    }
    if (SINGLE_VALUE.has(dim) && field.values.length + field.custom.length > 1) issues.push({ path: dim, code: 'too_many_values' });
    if (field.state === 'set' && field.values.length + field.custom.length === 0) issues.push({ path: dim, code: 'set_without_value' });
  }
  if (config.duration.state === 'set' && config.duration.months === null && !config.duration.renewal) {
    issues.push({ path: 'duration', code: 'set_without_value' });
  }
  const langCodes = codesOf(DOCUMENT_LANGUAGES);
  for (const key of LANGUAGE_SETTINGS) {
    const f = config.languages[key];
    if (f.state === 'set' && (!f.value || !langCodes.has(f.value))) issues.push({ path: `languages.${key}`, code: 'set_without_value' });
  }
  return issues;
}

/**
 * Normalises a saved configuration: a section with values is "set" unless the person skipped it,
 * and values are de-duplicated in their order.
 */
export function normaliseConfiguration(config: ProjectConfiguration): ProjectConfiguration {
  const out = structuredClone(config);
  for (const dim of CHOICE_DIMENSIONS) {
    const f = out[dim];
    f.values = [...new Set(f.values)];
    f.custom = [...new Set(f.custom.map((c) => c.trim()))];
    if (f.state === 'unknown' && f.values.length + f.custom.length > 0) f.state = 'set';
    if (f.state === 'skipped') {
      f.values = [];
      f.custom = [];
    }
  }
  for (const key of LANGUAGE_SETTINGS) {
    const f = out.languages[key];
    if (f.state === 'unknown' && f.value) f.state = 'set';
    if (f.state === 'skipped') f.value = null;
  }
  if (out.duration.state === 'unknown' && (out.duration.months !== null || out.duration.renewal)) out.duration.state = 'set';
  return out;
}

/** Sections whose value changed between two versions, for the change history. */
export function changedSections(before: ProjectConfiguration | null, after: ProjectConfiguration): string[] {
  const keys = [...CHOICE_DIMENSIONS, 'duration', 'instructions'] as const;
  const changed: string[] = [];
  for (const k of keys) {
    if (JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k])) changed.push(k);
  }
  for (const k of LANGUAGE_SETTINGS) {
    if (JSON.stringify(before?.languages[k] ?? null) !== JSON.stringify(after.languages[k])) changed.push(`languages.${k}`);
  }
  return changed;
}

/** The language a document is written in, when the configuration sets one. */
export function outputLanguageOf(config: ProjectConfiguration | null, documentType: 'technical' | 'commercial'): 'en' | 'ar' | 'bilingual' | null {
  if (!config) return null;
  const f = documentType === 'commercial' ? config.languages.commercialOutput : config.languages.technicalOutput;
  return f.state === 'set' ? f.value : null;
}
