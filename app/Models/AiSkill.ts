import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

/**
 * A reusable Dia-style AI Skill (`/slug` prompt template) persisted in
 * `Browser.sqlite`; kept by `app/Desktop/ai.ts`.
 */
export default defineModel({
  name: 'AiSkill',
  table: 'ai_skills',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'ai_skills_uid_unique', columns: ['uid'], unique: true },
    { name: 'ai_skills_slug_unique', columns: ['slug'], unique: true },
  ],

  attributes: {
    uid: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
    },
    slug: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
    },
    name: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(120) },
    },
    prompt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(8000) },
    },
    symbol: {
      fillable: true,
      default: 'sparkles',
      validation: { rule: schema.string().max(64) },
    },
  },
})
